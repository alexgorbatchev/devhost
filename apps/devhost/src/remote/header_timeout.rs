//! Limits how long a request header may take without limiting how long a
//! kept-alive connection may wait for its next request.
//!
//! Hyper starts its header timer as soon as it waits for a request, so on its
//! own it also closes idle connections. The timer here starts with the first
//! byte of a request instead. Only a connection's first request is timed from
//! the start, so a client that connects and stays silent is disconnected.

use std::{
    future::Future,
    io,
    pin::Pin,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    task::{Context, Poll, ready},
    time::{Duration, Instant},
};

use tokio::{
    io::{AsyncRead, AsyncWrite, ReadBuf},
    net::TcpStream,
    time,
};

/// Splits `socket` into the stream and the timer for one Hyper connection.
///
/// Pass the same `limit` to Hyper's `header_read_timeout`, which enables the
/// timer.
pub(super) fn limit_header_time(
    socket: TcpStream,
    limit: Duration,
) -> (HeaderTimer, impl AsyncRead + AsyncWrite + Unpin + Send) {
    let received = Arc::new(AtomicBool::new(false));
    let timer = HeaderTimer {
        limit,
        first_request: Arc::new(AtomicBool::new(true)),
        received: received.clone(),
    };
    let (reader, writer) = socket.into_split();
    let reader = ObservedReader { reader, received };
    (timer, tokio::io::join(reader, writer))
}

/// Records that bytes arrived.
struct ObservedReader<R> {
    reader: R,
    received: Arc<AtomicBool>,
}

impl<R: AsyncRead + Unpin> AsyncRead for ObservedReader<R> {
    fn poll_read(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buffer: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        let filled = buffer.filled().len();
        ready!(Pin::new(&mut self.reader).poll_read(cx, buffer))?;
        if buffer.filled().len() > filled {
            self.received.store(true, Ordering::Relaxed);
        }
        Poll::Ready(Ok(()))
    }
}

#[derive(Clone)]
pub(super) struct HeaderTimer {
    limit: Duration,
    first_request: Arc<AtomicBool>,
    received: Arc<AtomicBool>,
}

impl hyper::rt::Timer for HeaderTimer {
    fn sleep(&self, duration: Duration) -> Pin<Box<dyn hyper::rt::Sleep>> {
        self.sleep_until(Instant::now() + duration)
    }

    /// Hyper calls this each time it starts waiting for a request header.
    fn sleep_until(&self, deadline: Instant) -> Pin<Box<dyn hyper::rt::Sleep>> {
        // Whatever arrived before now belongs to the previous request.
        self.received.store(false, Ordering::Relaxed);
        let first_request = self.first_request.swap(false, Ordering::Relaxed);
        Box::pin(HeaderSleep {
            limit: self.limit,
            received: self.received.clone(),
            sleep: first_request.then(|| Box::pin(time::sleep_until(deadline.into()))),
        })
    }
}

/// Completes `limit` after the first byte of a request arrives.
struct HeaderSleep {
    limit: Duration,
    received: Arc<AtomicBool>,
    sleep: Option<Pin<Box<time::Sleep>>>,
}

impl hyper::rt::Sleep for HeaderSleep {}

impl Future for HeaderSleep {
    type Output = ();

    /// Hyper polls this after every read that leaves the header incomplete, so
    /// the socket's own wakeup is enough while no byte has arrived.
    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<()> {
        if self.sleep.is_none() && self.received.load(Ordering::Relaxed) {
            self.sleep = Some(Box::pin(time::sleep(self.limit)));
        }
        match &mut self.sleep {
            Some(sleep) => sleep.as_mut().poll(cx),
            None => Poll::Pending,
        }
    }
}
