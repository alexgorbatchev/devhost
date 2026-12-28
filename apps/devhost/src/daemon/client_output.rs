//! Bounded output queue between a hosted stack and its foreground client.
//!
//! A foreground `devhost start` client receives its stack's output over the
//! daemon socket. When the client stops reading, as a terminal suspended with
//! Ctrl-Z does, the connection thread blocks on its socket write while the
//! stack keeps logging. The queue keeps only the newest lines, counts the ones
//! it drops, and reports that count to the client before the next line it
//! delivers. Writers never wait for the client, so a stalled terminal cannot
//! slow its stack, other stacks, or other clients. Only this live stream drops
//! lines: the devtools log and detached stack logs receive every line before
//! it reaches this queue or never pass through it.

use std::{
    collections::VecDeque,
    io::{self, Write},
    os::unix::net::UnixStream,
    sync::{Arc, Condvar, Mutex},
    time::Duration,
};

use base64::{Engine, engine::general_purpose::STANDARD};

use crate::daemon::protocol::{OutputStream, ServerEvent, write_frame};

/// Bytes of output kept for a client that is not reading. About a second of
/// a service logging 1 MB/s, so a terminal that falls briefly behind loses
/// nothing, while a suspended one costs the supervisor at most this much.
pub(super) const MAX_QUEUED_BYTES: usize = 1024 * 1024;

/// Lines kept for a client that is not reading. Each queued line carries its
/// own allocation, so this bounds the overhead of very short lines to about
/// the size of the byte bound.
pub(super) const MAX_QUEUED_LINES: usize = 16 * 1024;

/// How long the forwarding loop waits for output before it checks whether
/// the stack has finished.
const POLL_INTERVAL: Duration = Duration::from_millis(50);

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(super) struct Skipped {
    pub lines: u64,
    pub bytes: u64,
}

struct State {
    chunks: VecDeque<(OutputStream, Vec<u8>)>,
    queued_bytes: usize,
    skipped: Skipped,
    writers: usize,
    detached: bool,
    notice_prefix: String,
}

pub(super) struct ClientOutputQueue {
    state: Mutex<State>,
    changed: Condvar,
}

pub(super) enum Next {
    Event(ServerEvent),
    Idle,
    Closed,
}

impl ClientOutputQueue {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            state: Mutex::new(State {
                chunks: VecDeque::new(),
                queued_bytes: 0,
                skipped: Skipped::default(),
                writers: 0,
                detached: false,
                notice_prefix: String::new(),
            }),
            changed: Condvar::new(),
        })
    }

    /// A handle that writes to the queue. The queue reports `Closed` once
    /// every sender, and every writer made from one, is dropped and its
    /// lines are delivered.
    pub fn sender(self: &Arc<Self>) -> ClientOutputSender {
        self.lock().writers += 1;
        ClientOutputSender {
            queue: self.clone(),
        }
    }

    #[cfg(test)]
    fn queued(&self) -> (usize, usize) {
        let state = self.lock();
        (state.chunks.len(), state.queued_bytes)
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().expect("client output queue")
    }

    pub fn detach(&self) {
        let mut state = self.lock();
        state.detached = true;
        state.chunks = VecDeque::new();
        state.queued_bytes = 0;
        state.skipped = Skipped::default();
    }

    fn push(&self, stream: OutputStream, bytes: Vec<u8>) {
        let mut state = self.lock();
        if state.detached {
            return;
        }
        state.queued_bytes += bytes.len();
        state.chunks.push_back((stream, bytes));
        while state.chunks.len() > MAX_QUEUED_LINES || state.queued_bytes > MAX_QUEUED_BYTES {
            let Some((_, dropped)) = state.chunks.pop_front() else {
                break;
            };
            state.queued_bytes -= dropped.len();
            state.skipped.lines += line_count(&dropped);
            state.skipped.bytes += dropped.len() as u64;
        }
        drop(state);
        self.changed.notify_all();
    }

    fn sender_dropped(&self) {
        self.lock().writers -= 1;
        self.changed.notify_all();
    }

    /// The next event for the client: the skipped-output notice when lines
    /// were dropped since the last delivery, then the oldest queued line.
    /// Waits up to `timeout` for output.
    pub fn next(&self, timeout: Duration) -> Next {
        let mut state = self.lock();
        if state.skipped.lines == 0 && state.chunks.is_empty() && state.writers > 0 {
            state = self
                .changed
                .wait_timeout_while(state, timeout, |state| {
                    state.skipped.lines == 0 && state.chunks.is_empty() && state.writers > 0
                })
                .expect("client output queue")
                .0;
        }
        if state.skipped.lines > 0 {
            let skipped = std::mem::take(&mut state.skipped);
            return Next::Event(output_event(
                OutputStream::Stdout,
                skipped_notice(&state.notice_prefix, skipped).as_bytes(),
            ));
        }
        if let Some((stream, bytes)) = state.chunks.pop_front() {
            state.queued_bytes -= bytes.len();
            return Next::Event(output_event(stream, &bytes));
        }
        if state.writers == 0 {
            Next::Closed
        } else {
            Next::Idle
        }
    }
}

/// Sends queued output to the client until every writer is gone, or until
/// `finished` reports the stack is done and the queue is drained. Returns the
/// error of a write the client did not accept.
pub(super) fn forward(
    queue: &ClientOutputQueue,
    stream: &mut UnixStream,
    finished: impl Fn() -> bool,
) -> io::Result<()> {
    loop {
        match queue.next(POLL_INTERVAL) {
            Next::Event(event) => write_frame(stream, &event)?,
            Next::Closed => return Ok(()),
            Next::Idle if finished() => {
                while let Next::Event(event) = queue.next(Duration::ZERO) {
                    // The stack is done; a client that left misses only output.
                    let _ = write_frame(stream, &event);
                }
                return Ok(());
            }
            Next::Idle => {}
        }
    }
}

fn output_event(stream: OutputStream, bytes: &[u8]) -> ServerEvent {
    ServerEvent::Output {
        stream,
        data: STANDARD.encode(bytes),
    }
}

fn line_count(bytes: &[u8]) -> u64 {
    (bytes.iter().filter(|&&byte| byte == b'\n').count() as u64).max(1)
}

fn skipped_notice(prefix: &str, skipped: Skipped) -> String {
    let lines = if skipped.lines == 1 { "line" } else { "lines" };
    let bytes = if skipped.bytes == 1 { "byte" } else { "bytes" };
    format!(
        "{prefix}Skipped {} {lines} ({} {bytes}) of output while this terminal was not reading.\n",
        skipped.lines, skipped.bytes
    )
}

/// The producing side of a [`ClientOutputQueue`], held by the stack's output.
pub(super) struct ClientOutputSender {
    queue: Arc<ClientOutputQueue>,
}

impl ClientOutputSender {
    /// A writer that queues each flushed line for `stream`.
    pub fn writer(&self, stream: OutputStream) -> ClientOutputWriter {
        ClientOutputWriter {
            sender: self.clone(),
            stream,
            pending: Vec::new(),
        }
    }

    /// Sets the prefix the skipped-output notice is printed with, so it
    /// matches the stack's other lines in the client's terminal.
    pub fn set_notice_prefix(&self, prefix: String) {
        self.queue.lock().notice_prefix = prefix;
    }
}

impl Clone for ClientOutputSender {
    fn clone(&self) -> Self {
        self.queue.sender()
    }
}

impl Drop for ClientOutputSender {
    fn drop(&mut self) {
        self.queue.sender_dropped();
    }
}

/// Collects what the stack's logger writes and queues it as one line on each
/// flush; the logger flushes after every line.
pub(super) struct ClientOutputWriter {
    sender: ClientOutputSender,
    stream: OutputStream,
    pending: Vec<u8>,
}

impl Write for ClientOutputWriter {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.pending.extend_from_slice(buf);
        if self.pending.len() >= MAX_QUEUED_BYTES {
            self.flush()?;
        }
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        if !self.pending.is_empty() {
            self.sender
                .queue
                .push(self.stream, std::mem::take(&mut self.pending));
        }
        Ok(())
    }
}

impl Drop for ClientOutputWriter {
    fn drop(&mut self) {
        let _ = self.flush();
    }
}

#[cfg(test)]
mod tests {
    use std::thread;

    use crate::daemon::protocol::FrameReader;

    use super::*;

    fn decode(event: &ServerEvent) -> (OutputStream, String) {
        let ServerEvent::Output { stream, data } = event else {
            panic!("expected output, got {event:?}");
        };
        (
            *stream,
            String::from_utf8(STANDARD.decode(data).unwrap()).unwrap(),
        )
    }

    fn next_text(queue: &ClientOutputQueue) -> String {
        match queue.next(Duration::ZERO) {
            Next::Event(event) => decode(&event).1,
            Next::Idle => panic!("queue unexpectedly idle"),
            Next::Closed => panic!("queue unexpectedly closed"),
        }
    }

    fn write_line(writer: &mut ClientOutputWriter, line: &str) {
        writer.write_all(line.as_bytes()).unwrap();
        writer.write_all(b"\n").unwrap();
        writer.flush().unwrap();
    }

    #[test]
    fn a_client_that_stops_reading_keeps_the_newest_lines_and_learns_how_many_were_skipped() {
        let queue = ClientOutputQueue::new();
        queue
            .sender()
            .set_notice_prefix("[devhost] WARN ".to_owned());
        let mut writer = queue.sender().writer(OutputStream::Stdout);
        let total = MAX_QUEUED_LINES + 88;
        for index in 0..total {
            write_line(&mut writer, &format!("line {index:05}"));
        }
        assert_eq!(queue.queued(), (MAX_QUEUED_LINES, MAX_QUEUED_LINES * 11));

        assert_eq!(
            next_text(&queue),
            "[devhost] WARN Skipped 88 lines (968 bytes) of output while this terminal was not reading.\n"
        );
        for index in 88..total {
            assert_eq!(next_text(&queue), format!("line {index:05}\n"));
        }
        assert!(matches!(queue.next(Duration::ZERO), Next::Idle));

        write_line(&mut writer, "after resume");
        assert_eq!(next_text(&queue), "after resume\n");
        drop(writer);
        assert!(matches!(queue.next(Duration::ZERO), Next::Closed));
    }

    #[test]
    fn long_lines_are_bounded_by_bytes_and_keep_their_stream() {
        let queue = ClientOutputQueue::new();
        let mut out = queue.sender().writer(OutputStream::Stdout);
        let mut err = queue.sender().writer(OutputStream::Stderr);
        let long = "x".repeat(MAX_QUEUED_BYTES / 2);
        write_line(&mut out, &long);
        write_line(&mut err, &long);
        write_line(&mut out, "short");
        let (lines, bytes) = queue.queued();
        assert_eq!(lines, 2);
        assert!(bytes <= MAX_QUEUED_BYTES);

        assert_eq!(
            next_text(&queue),
            format!(
                "Skipped 1 line ({} bytes) of output while this terminal was not reading.\n",
                long.len() + 1
            )
        );
        let Next::Event(event) = queue.next(Duration::ZERO) else {
            panic!("expected the stderr line");
        };
        assert_eq!(decode(&event), (OutputStream::Stderr, format!("{long}\n")));
        assert_eq!(next_text(&queue), "short\n");
    }

    #[test]
    fn output_without_a_flush_is_queued_once_it_reaches_the_byte_bound() {
        let queue = ClientOutputQueue::new();
        let mut writer = queue.sender().writer(OutputStream::Stderr);
        writer.write_all(&vec![b'y'; MAX_QUEUED_BYTES]).unwrap();
        assert_eq!(queue.queued(), (1, MAX_QUEUED_BYTES));
        writer.write_all(b"tail").unwrap();
        drop(writer);
        assert_eq!(queue.queued(), (1, 4));
        let skipped = next_text(&queue);
        assert!(skipped.starts_with("Skipped 1 line ("), "{skipped}");
        assert_eq!(next_text(&queue), "tail");
        assert!(matches!(queue.next(Duration::ZERO), Next::Closed));
    }

    /// A real socket whose reader stops reading, as a suspended terminal's
    /// client does. Writers finish without waiting for it, the queue stays
    /// bounded, and every line is either delivered or counted as skipped.
    #[test]
    fn a_stalled_socket_never_blocks_writers_and_resumes_with_new_output() {
        let queue = ClientOutputQueue::new();
        let mut writer = queue.sender().writer(OutputStream::Stdout);
        let (mut daemon_end, client_end) = UnixStream::pair().unwrap();
        let forwarder_queue = queue.clone();
        let forwarder = thread::spawn(move || forward(&forwarder_queue, &mut daemon_end, || false));

        // Four times the byte bound, while nothing reads the socket.
        let total = 4 * MAX_QUEUED_BYTES / 1024;
        let filler = "z".repeat(1000);
        for index in 0..total {
            write_line(&mut writer, &format!("line {index:06} {filler}"));
        }
        let (lines, bytes) = queue.queued();
        assert!(lines <= MAX_QUEUED_LINES, "{lines} lines queued");
        assert!(bytes <= MAX_QUEUED_BYTES, "{bytes} bytes queued");

        let mut reader = FrameReader::new(client_end);
        let mut delivered = Vec::new();
        let mut skipped = 0u64;
        while delivered.last() != Some(&(total - 1)) {
            let event: ServerEvent = reader.read_frame().unwrap().expect("output frame");
            let (_, text) = decode(&event);
            if let Some(rest) = text.strip_prefix("Skipped ") {
                skipped += rest.split(' ').next().unwrap().parse::<u64>().unwrap();
            } else {
                let index: usize = text[5..11].parse().unwrap();
                delivered.push(index);
            }
        }
        assert!(skipped > 0, "the stalled client skipped nothing");
        assert_eq!(delivered.len() as u64 + skipped, total as u64);
        assert!(delivered.windows(2).all(|pair| pair[0] < pair[1]));

        write_line(&mut writer, "after resume");
        let event: ServerEvent = reader.read_frame().unwrap().expect("resumed frame");
        assert_eq!(decode(&event).1, "after resume\n");

        drop(writer);
        forwarder.join().unwrap().unwrap();
        assert!(reader.read_frame::<ServerEvent>().unwrap().is_none());
    }

    #[test]
    fn a_finished_stack_drains_what_is_queued_and_stops_forwarding() {
        let queue = ClientOutputQueue::new();
        let mut writer = queue.sender().writer(OutputStream::Stderr);
        write_line(&mut writer, "last words");
        let (mut daemon_end, client_end) = UnixStream::pair().unwrap();
        forward(&queue, &mut daemon_end, || true).unwrap();
        drop(daemon_end);
        let mut reader = FrameReader::new(client_end);
        let event: ServerEvent = reader.read_frame().unwrap().expect("drained frame");
        assert_eq!(
            decode(&event),
            (OutputStream::Stderr, "last words\n".to_owned())
        );
        assert!(reader.read_frame::<ServerEvent>().unwrap().is_none());
        drop(writer);
    }
}
