//! The one writer for devhost's terminal output.
//!
//! Every devhost-owned line, and every line a service prints, goes through
//! [`ServiceOutput`], which renders it as `[label] LEVEL message`, or
//! `[label:PID] LEVEL message` when the line concerns one process. A service's
//! stdout lines are `INFO` and its stderr lines `ERROR`. People get aligned columns and, on a terminal,
//! a stable color for each label and each level; agents (`AGENT=1`) get the
//! same text without padding or color. Clippy's `disallowed_macros` and
//! `disallowed_methods` keep other modules from printing around it.

#![allow(
    clippy::disallowed_methods,
    reason = "the logger owns the process's standard streams"
)]

use std::{
    collections::BTreeMap,
    env,
    io::{self, IsTerminal, Write},
    path::Path,
    sync::{Arc, Mutex},
};

use cli_command_kit::Mode;

use crate::{Failure, paths::clean};

pub(crate) fn instance_version(version: &str) -> &str {
    if version.is_empty() {
        "unknown"
    } else {
        version
    }
}

pub(crate) fn instance_heading(version: &str) -> String {
    format!("devhost [{}]", instance_version(version))
}

type LogObserver = Arc<dyn Fn(&str, &str, &str) + Send + Sync>;
type SharedWriter = Arc<Mutex<Box<dyn Write + Send>>>;

/// The width of the widest level, `ERROR`, which sets the level column.
const LEVEL_WIDTH: usize = 5;
/// Room each label keeps for `:PID`, a colon and up to seven digits (Linux
/// `pid_max` tops out at 4194304), so a label's lines align with or without one.
const PID_WIDTH: usize = 8;
const RESET: &str = "\x1b[0m";
/// Bright 256-color blues, cyans, purples, and pinks for labels. Reds,
/// oranges, yellows, and greens are left out
/// so a label never reads as a level.
const LABEL_COLORS: [u8; 10] = [39, 141, 87, 213, 147, 44, 177, 117, 219, 111];

/// How serious a devhost message is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Level {
    Error,
    Warn,
    Info,
}

impl Level {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Error => "ERROR",
            Self::Warn => "WARN",
            Self::Info => "INFO",
        }
    }

    fn color(self) -> &'static str {
        match self {
            Self::Error => "\x1b[1;31m",
            Self::Warn => "\x1b[1;33m",
            Self::Info => "\x1b[92m",
        }
    }
}

/// What a line is about: a stack, service, or `devhost` itself, and the
/// process it concerns when there is one.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Subject<'a> {
    pub label: &'a str,
    pub pid: Option<i32>,
}

impl<'a> Subject<'a> {
    pub fn new(label: &'a str, pid: Option<i32>) -> Self {
        Self { label, pid }
    }

    fn name(&self) -> &'a str {
        match self.label.trim() {
            "" => "devhost",
            other => other,
        }
    }

    fn tag(&self) -> String {
        match self.pid {
            Some(pid) => format!("[{}:{pid}]", self.name()),
            None => format!("[{}]", self.name()),
        }
    }

    /// The column a label's tags need, with room for a PID.
    fn column_width(&self) -> usize {
        self.name().chars().count() + 2 + PID_WIDTH
    }
}

impl<'a> From<&'a str> for Subject<'a> {
    fn from(label: &'a str) -> Self {
        Self::new(label, None)
    }
}

impl<'a> From<&'a String> for Subject<'a> {
    fn from(label: &'a String) -> Self {
        Self::new(label, None)
    }
}

impl<'a> From<(&'a str, i32)> for Subject<'a> {
    fn from((label, pid): (&'a str, i32)) -> Self {
        Self::new(label, Some(pid))
    }
}

impl<'a> From<(&'a String, i32)> for Subject<'a> {
    fn from((label, pid): (&'a String, i32)) -> Self {
        Self::new(label, Some(pid))
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stream {
    Stdout,
    Stderr,
}

impl Stream {
    fn name(self) -> &'static str {
        match self {
            Self::Stdout => "stdout",
            Self::Stderr => "stderr",
        }
    }
}

#[derive(Debug)]
struct LayoutState {
    mode: Mode,
    /// The widest `[label]` or `[label:PID]` tag written so far.
    width: usize,
    /// Each label's index into [`LABEL_COLORS`].
    colors: BTreeMap<String, usize>,
}

impl LayoutState {
    fn color_for(&mut self, name: &str) -> u8 {
        if let Some(index) = self.colors.get(name) {
            return LABEL_COLORS[*index];
        }
        let start = (fnv1a(name) % LABEL_COLORS.len() as u64) as usize;
        let index = (0..LABEL_COLORS.len())
            .map(|step| (start + step) % LABEL_COLORS.len())
            .find(|index| !self.colors.values().any(|used| used == index))
            .unwrap_or(start);
        self.colors.insert(name.to_owned(), index);
        LABEL_COLORS[index]
    }
}

fn fnv1a(text: &str) -> u64 {
    text.bytes().fold(0xcbf2_9ce4_8422_2325, |hash, byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3)
    })
}

#[derive(Clone)]
pub struct ServiceOutput {
    observer: Option<LogObserver>,
    layout: Arc<Mutex<LayoutState>>,
    stdout: SharedWriter,
    stderr: SharedWriter,
    color_stdout: bool,
    color_stderr: bool,
}

impl ServiceOutput {
    /// An output without color. `names` are the labels known up front: they
    /// set the first column's width and, in sorted order, take their colors
    /// first, so a stack's labels keep the same colors on every run.
    pub fn new(
        mode: Mode,
        stdout: Box<dyn Write + Send>,
        stderr: Box<dyn Write + Send>,
        names: &[&str],
    ) -> Self {
        let mut layout = LayoutState {
            mode,
            width: 0,
            colors: BTreeMap::new(),
        };
        let mut sorted: Vec<&str> = names
            .iter()
            .map(|name| name.trim())
            .filter(|name| !name.is_empty())
            .collect();
        sorted.sort_unstable();
        sorted.dedup();
        for name in sorted {
            layout.width = layout.width.max(Subject::from(name).column_width());
            layout.color_for(name);
        }
        Self {
            observer: None,
            layout: Arc::new(Mutex::new(layout)),
            stdout: Arc::new(Mutex::new(stdout)),
            stderr: Arc::new(Mutex::new(stderr)),
            color_stdout: false,
            color_stderr: false,
        }
    }

    /// Writes to this process's standard streams, in color where a person
    /// reads a terminal.
    pub fn stdio(mode: Mode, names: &[&str]) -> Self {
        let (stdout, stderr) = terminal_colors(mode);
        Self::new(mode, Box::new(io::stdout()), Box::new(io::stderr()), names)
            .with_color(stdout, stderr)
    }

    /// Colors only human output: agent output stays plain whatever is asked.
    pub fn with_color(mut self, stdout: bool, stderr: bool) -> Self {
        let human = self.mode() == Mode::Human;
        self.color_stdout = human && stdout;
        self.color_stderr = human && stderr;
        self
    }

    /// Whether this output colors stdout and stderr, so a stack running in
    /// the shared supervisor can color its lines for this terminal.
    pub fn colors(&self) -> (bool, bool) {
        (self.color_stdout, self.color_stderr)
    }

    pub(crate) fn with_observer(mut self, observer: LogObserver) -> Self {
        self.observer = Some(observer);
        self
    }

    pub fn mode(&self) -> Mode {
        self.layout.lock().expect("layout lock").mode
    }

    /// Reports progress on stdout.
    pub fn info<'a>(&self, subject: impl Into<Subject<'a>>, message: &str) {
        let _ = self.log(Level::Info, subject, message);
    }

    /// Reports progress on stdout, returning a failed write.
    pub fn info_checked<'a>(
        &self,
        subject: impl Into<Subject<'a>>,
        message: &str,
    ) -> io::Result<()> {
        self.log(Level::Info, subject, message)
    }

    /// Reports a problem that devhost works around, on stdout.
    pub fn warn<'a>(&self, subject: impl Into<Subject<'a>>, message: &str) {
        let _ = self.log(Level::Warn, subject, message);
    }

    /// Reports a failure, on stderr.
    pub fn error<'a>(&self, subject: impl Into<Subject<'a>>, message: &str) {
        let _ = self.log(Level::Error, subject, message);
    }

    /// Writes every line of `message` at `level`: information and warnings to
    /// stdout, errors to stderr.
    pub fn log<'a>(
        &self,
        level: Level,
        subject: impl Into<Subject<'a>>,
        message: &str,
    ) -> io::Result<()> {
        let stream = match level {
            Level::Info | Level::Warn => Stream::Stdout,
            Level::Error => Stream::Stderr,
        };
        self.log_to(stream, level, subject, message)
    }

    /// Writes every line of `message` at `level` on a chosen stream, for
    /// lines relayed from another program's diagnostics.
    pub fn log_to<'a>(
        &self,
        stream: Stream,
        level: Level,
        subject: impl Into<Subject<'a>>,
        message: &str,
    ) -> io::Result<()> {
        let subject = subject.into();
        let folded = fold_paths(message);
        for line in folded.strip_suffix('\n').unwrap_or(&folded).split('\n') {
            self.write_line(stream, subject, Some(level), line)?;
        }
        Ok(())
    }

    /// Writes one line a service printed, on the stream it used. devhost sees
    /// only that stream, so it sets the level: `INFO` for stdout, `ERROR` for
    /// stderr.
    pub fn service_line<'a>(&self, stream: Stream, subject: impl Into<Subject<'a>>, line: &str) {
        let level = match stream {
            Stream::Stdout => Level::Info,
            Stream::Stderr => Level::Error,
        };
        let _ = self.write_line(stream, subject.into(), Some(level), line);
    }

    /// Reports the failure that ends a command: the whole error for agents,
    /// its summary and hint for people.
    pub fn failure(&self, failure: &Failure) -> io::Result<()> {
        match self.mode() {
            Mode::Agent => self.log(Level::Error, "devhost", &failure.message),
            Mode::Human => {
                self.log(
                    Level::Error,
                    "devhost",
                    failure.summary.as_deref().unwrap_or(&failure.message),
                )?;
                // The hint stays with its error on stderr, off a command's results.
                match failure.hint.as_deref() {
                    Some(hint) => self.log_to(Stream::Stderr, Level::Info, "devhost", hint),
                    None => Ok(()),
                }
            }
        }
    }

    pub(crate) fn result_line(&self, line: &str) -> io::Result<()> {
        let mut writer = self.stdout.lock().expect("stdout lock");
        writeln!(writer, "{line}")?;
        writer.flush()
    }

    pub(crate) fn restart_row(
        &self,
        label: &str,
        label_width: usize,
        status: &str,
        version: &str,
        version_width: usize,
        details: &[String],
    ) -> io::Result<()> {
        use unicode_width::UnicodeWidthStr;
        let pad = " ".repeat(label_width - label.width() + 2);
        let status_pad = " ".repeat("Restarted".len() - status.len() + 2);
        let (label, status) = if self.color_stdout {
            let color = self.layout.lock().expect("layout lock").color_for(label);
            (
                format!("\x1b[38;5;{color}m{label}{RESET}"),
                format!("{}{status}{RESET}", Level::Info.color()),
            )
        } else {
            (label.to_owned(), status.to_owned())
        };
        let mut line = format!("{label}{pad}{status}{status_pad}{version}");
        if let Some((first, rest)) = details.split_first() {
            let version_pad = " ".repeat(version_width - version.width() + 2);
            line.push_str(&version_pad);
            line.push_str(first);
            let indent = " ".repeat(label_width + 2 + "Restarted".len() + 2 + version_width + 2);
            for detail in rest {
                line.push('\n');
                line.push_str(&indent);
                line.push_str(detail);
            }
        }
        self.result_line(&line)
    }

    /// Copies a line that is already formatted, such as one read back from a
    /// stack log, to stderr unchanged.
    pub fn write_preformatted_stderr(&self, line: &str) {
        let mut writer = self.stderr.lock().expect("stderr lock");
        let _ = writeln!(writer, "{line}");
        let _ = writer.flush();
    }

    fn write_line(
        &self,
        stream: Stream,
        subject: Subject<'_>,
        level: Option<Level>,
        line: &str,
    ) -> io::Result<()> {
        let (target, color) = match stream {
            Stream::Stdout => (&self.stdout, self.color_stdout),
            Stream::Stderr => (&self.stderr, self.color_stderr),
        };
        if let Some(observer) = &self.observer {
            observer(subject.label, stream.name(), line);
        }
        let prefix = self.prefix(subject, level, color);
        let mut writer = target.lock().expect("output lock");
        writeln!(writer, "{prefix}{line}")?;
        writer.flush()
    }

    /// The prefix a line on `stream` would get, for text another program
    /// prints in devhost's place, such as a `sudo` password prompt.
    pub fn line_prefix<'a>(
        &self,
        stream: Stream,
        subject: impl Into<Subject<'a>>,
        level: Option<Level>,
    ) -> String {
        let color = match stream {
            Stream::Stdout => self.color_stdout,
            Stream::Stderr => self.color_stderr,
        };
        self.prefix(subject.into(), level, color)
    }

    fn prefix(&self, subject: Subject<'_>, level: Option<Level>, color: bool) -> String {
        let tag = subject.tag();
        let mut layout = self.layout.lock().expect("layout lock");
        if layout.mode == Mode::Agent {
            return match level {
                Some(level) => format!("{tag} {} ", level.as_str()),
                None => format!("{tag} "),
            };
        }
        let length = tag.chars().count();
        layout.width = layout.width.max(length).max(subject.column_width());
        let tag_padding = " ".repeat(layout.width - length);
        let level_text = level.map_or("", Level::as_str);
        let level_padding = " ".repeat(LEVEL_WIDTH - level_text.len());
        if !color {
            return format!("{tag}{tag_padding} {level_text}{level_padding} ");
        }
        let label_color = layout.color_for(subject.name());
        let level_text = match level {
            Some(level) => format!("{}{level_text}{RESET}", level.color()),
            None => String::new(),
        };
        format!("\x1b[38;5;{label_color}m{tag}{RESET}{tag_padding} {level_text}{level_padding} ")
    }
}

/// Whether stdout and stderr should be colored: only for people, only on a
/// terminal, and never with `NO_COLOR` set or `TERM=dumb`.
pub fn terminal_colors(mode: Mode) -> (bool, bool) {
    let allowed = mode == Mode::Human
        && env::var_os("NO_COLOR").is_none_or(|value| value.is_empty())
        && env::var_os("TERM").is_none_or(|value| value != "dumb");
    (
        allowed && io::stdout().is_terminal(),
        allowed && io::stderr().is_terminal(),
    )
}

pub fn fold_paths(message: &str) -> String {
    let Some(home) = user_home_dir() else {
        return message.to_owned();
    };
    if home == "/" || home.is_empty() {
        return message.to_owned();
    }
    let mut output = String::with_capacity(message.len());
    let mut offset = 0usize;
    let bytes = message.as_bytes();
    while offset < message.len() {
        let Some(rel) = message[offset..].find(&home) else {
            output.push_str(&message[offset..]);
            break;
        };
        let index = offset + rel;
        let end = index + home.len();
        let left = index == 0 || is_left_boundary(bytes[index - 1]);
        let right = end == message.len()
            || bytes[end] == std::path::MAIN_SEPARATOR as u8
            || is_right_boundary(bytes[end]);
        output.push_str(&message[offset..index]);
        if left && right {
            output.push('~');
        } else {
            output.push_str(&home);
        }
        offset = end;
    }
    output
}

pub fn display_path(path: &str) -> String {
    let Some(home) = user_home_dir() else {
        return path.to_owned();
    };
    if home == "/" || home.is_empty() {
        return path.to_owned();
    }
    if path == home {
        return "~".to_owned();
    }
    let prefix = format!("{}{}", home.trim_end_matches('/'), '/');
    if let Some(rest) = path.strip_prefix(&prefix) {
        return format!("~/{rest}");
    }
    path.to_owned()
}

pub fn shell_path(path: &str) -> String {
    let displayed = display_path(path);
    if displayed == "~" {
        return displayed;
    }
    let (prefix, body) = match displayed.strip_prefix("~/") {
        Some(rest) => ("~/", rest),
        None => ("", displayed.as_str()),
    };
    format!("{prefix}'{}'", body.replace('\'', "'\"'\"'"))
}

fn user_home_dir() -> Option<String> {
    let raw = env::var_os("HOME")?;
    let text = raw.to_str()?;
    if text.is_empty() {
        return None;
    }
    Some(clean(Path::new(text)).to_string_lossy().into_owned())
}

fn is_left_boundary(byte: u8) -> bool {
    matches!(
        byte,
        b' ' | b'\t' | b'\r' | b'\n' | b'"' | b'\'' | b'`' | b'=' | b'(' | b'[' | b'{' | b':'
    )
}

fn is_right_boundary(byte: u8) -> bool {
    matches!(
        byte,
        b' ' | b'\t'
            | b'\r'
            | b'\n'
            | b'"'
            | b'\''
            | b'`'
            | b':'
            | b','
            | b';'
            | b'.'
            | b')'
            | b']'
            | b'}'
    )
}

/// Buffers that collect what a [`ServiceOutput`] writes, for tests.
#[cfg(test)]
pub(crate) mod capture {
    use super::*;

    #[derive(Clone, Default)]
    pub(crate) struct Buffer(Arc<Mutex<Vec<u8>>>);

    impl Buffer {
        pub(crate) fn text(&self) -> String {
            String::from_utf8(self.0.lock().unwrap().clone()).unwrap()
        }
    }

    impl Write for Buffer {
        fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
            self.0.lock().unwrap().extend_from_slice(bytes);
            Ok(bytes.len())
        }

        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    /// An output whose stdout and stderr land in one buffer, in order.
    pub(crate) fn combined(mode: Mode) -> (ServiceOutput, Buffer) {
        let buffer = Buffer::default();
        let output = ServiceOutput::new(
            mode,
            Box::new(buffer.clone()),
            Box::new(buffer.clone()),
            &[],
        );
        (output, buffer)
    }

    /// An output that keeps stdout and stderr apart.
    pub(crate) fn split(mode: Mode) -> (ServiceOutput, Buffer, Buffer) {
        let (stdout, stderr) = (Buffer::default(), Buffer::default());
        let output = ServiceOutput::new(
            mode,
            Box::new(stdout.clone()),
            Box::new(stderr.clone()),
            &[],
        );
        (output, stdout, stderr)
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::{capture::Buffer, *};

    fn human(names: &[&str], color: bool) -> (ServiceOutput, Buffer, Buffer) {
        let (stdout, stderr) = (Buffer::default(), Buffer::default());
        let output = ServiceOutput::new(
            Mode::Human,
            Box::new(stdout.clone()),
            Box::new(stderr.clone()),
            names,
        )
        .with_color(color, color);
        (output, stdout, stderr)
    }

    #[test]
    fn agent_lines_are_plain_and_route_levels_to_their_streams() {
        let (output, stdout, stderr) = capture::split(Mode::Agent);
        output.info("api", "ready\nline two\n");
        output.warn(("api", 42), "slow");
        output.error("", "broken");
        output.service_line(Stream::Stderr, ("web", 7), "listening");
        assert_eq!(
            stdout.text(),
            "[api] INFO ready\n[api] INFO line two\n[api:42] WARN slow\n"
        );
        assert_eq!(
            stderr.text(),
            "[devhost] ERROR broken\n[web:7] ERROR listening\n"
        );
        assert_eq!(output.colors(), (false, false));
        let colored =
            ServiceOutput::new(Mode::Agent, Box::new(io::sink()), Box::new(io::sink()), &[])
                .with_color(true, true);
        assert_eq!(colored.colors(), (false, false));
    }

    #[test]
    fn human_lines_align_tags_and_levels_in_columns() {
        let (output, stdout, stderr) = human(&["devhost", "api"], false);
        output.info("api", "ready");
        output.service_line(Stream::Stdout, "api", "raw");
        output.info(("frontend", 1234), "wide");
        output.info("api", "after");
        output.error("devhost", "careful");
        // "devhost" plus brackets and room for a PID sets the first column.
        let pad = |tag: &str| " ".repeat(7 + 2 + PID_WIDTH - tag.len());
        assert_eq!(
            stdout.text(),
            format!(
                "[api]{} INFO  ready\n[api]{} INFO  raw\n[frontend:1234]    INFO  wide\n[api]{} INFO  after\n",
                pad("[api]"),
                pad("[api]"),
                " ".repeat(10 + PID_WIDTH - 5),
            )
        );
        assert_eq!(
            stderr.text(),
            format!(
                "[devhost]{} ERROR careful\n",
                " ".repeat(10 + PID_WIDTH - 9)
            )
        );
        assert_eq!(
            output.line_prefix(Stream::Stderr, "caddy", None),
            format!(
                "[caddy]{}",
                " ".repeat(10 + PID_WIDTH - 7 + 1 + LEVEL_WIDTH + 1)
            )
        );
    }

    #[test]
    fn colors_are_stable_unique_and_only_on_colored_streams() {
        let (output, stdout, _) = human(&["web", "api"], true);
        output.info("api", "one");
        output.error("web", "two");
        let text = stdout.text() + &output.line_prefix(Stream::Stdout, "web", Some(Level::Error));
        let api = output.layout.lock().unwrap().color_for("api");
        let web = output.layout.lock().unwrap().color_for("web");
        assert_ne!(api, web);
        assert!(text.starts_with(&format!(
            "\x1b[38;5;{api}m[api]{RESET}{} {}INFO{RESET}  one\n",
            " ".repeat(PID_WIDTH),
            Level::Info.color()
        )));
        assert!(text.ends_with(&format!(
            "\x1b[38;5;{web}m[web]{RESET}{} {}ERROR{RESET} ",
            " ".repeat(PID_WIDTH),
            Level::Error.color()
        )));
        let (again, _, _) = human(&["api", "web"], true);
        assert_eq!(again.layout.lock().unwrap().color_for("api"), api);
        let mut full = LayoutState {
            mode: Mode::Human,
            width: 0,
            colors: BTreeMap::new(),
        };
        let names: Vec<String> = (0..LABEL_COLORS.len() + 1)
            .map(|i| format!("s{i}"))
            .collect();
        let assigned: BTreeSet<u8> = names
            .iter()
            .take(LABEL_COLORS.len())
            .map(|name| full.color_for(name))
            .collect();
        assert_eq!(assigned.len(), LABEL_COLORS.len());
        assert!(LABEL_COLORS.contains(&full.color_for(&names[LABEL_COLORS.len()])));
    }

    #[test]
    fn failures_report_the_whole_error_to_agents_and_the_summary_to_people() {
        let failure = Failure {
            message: "full\ndetail".to_owned(),
            summary: Some("short".to_owned()),
            hint: Some("try again".to_owned()),
        };
        let (agent, buffer) = capture::combined(Mode::Agent);
        agent.failure(&failure).unwrap();
        assert_eq!(
            buffer.text(),
            "[devhost] ERROR full\n[devhost] ERROR detail\n"
        );
        let (output, stdout, stderr) = human(&[], false);
        output.failure(&failure).unwrap();
        assert_eq!(
            stderr.text(),
            "[devhost]         ERROR short\n[devhost]         INFO  try again\n"
        );
        assert!(stdout.text().is_empty());
        let (plain, buffer) = capture::combined(Mode::Human);
        plain.failure(&Failure::from("only".to_owned())).unwrap();
        assert_eq!(buffer.text(), "[devhost]         ERROR only\n");
        plain.write_preformatted_stderr("[web] kept");
        assert!(buffer.text().ends_with("[web] kept\n"));
    }

    #[test]
    fn observers_see_unformatted_lines_and_failed_writes_return_errors() {
        let seen = Arc::new(Mutex::new(Vec::new()));
        let record = seen.clone();
        let (output, _) = capture::combined(Mode::Agent);
        let output = output.with_observer(Arc::new(move |label, stream, line| {
            record
                .lock()
                .unwrap()
                .push(format!("{label}/{stream}/{line}"));
        }));
        output.info(("api", 3), "ready");
        output.service_line(Stream::Stderr, "web", "boom");
        assert_eq!(
            *seen.lock().unwrap(),
            ["api/stdout/ready", "web/stderr/boom"]
        );

        struct Broken;
        impl Write for Broken {
            fn write(&mut self, _: &[u8]) -> io::Result<usize> {
                Err(io::Error::other("closed"))
            }
            fn flush(&mut self) -> io::Result<()> {
                Ok(())
            }
        }
        let broken = ServiceOutput::new(Mode::Agent, Box::new(Broken), Box::new(Broken), &[]);
        assert!(broken.info_checked("devhost", "x").is_err());
        assert!(broken.failure(&Failure::from("x".to_owned())).is_err());
        assert!(
            broken
                .failure(&Failure {
                    message: "x".to_owned(),
                    summary: None,
                    hint: Some("h".to_owned()),
                })
                .is_err()
        );
        /// Accepts the error line, then refuses the hint.
        struct FailsSecond(usize);
        impl Write for FailsSecond {
            fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
                self.0 += 1;
                if self.0 > 1 {
                    return Err(io::Error::other("closed"));
                }
                Ok(bytes.len())
            }
            fn flush(&mut self) -> io::Result<()> {
                Ok(())
            }
        }
        let human_broken = ServiceOutput::new(
            Mode::Human,
            Box::new(io::sink()),
            Box::new(FailsSecond(0)),
            &[],
        );
        assert!(
            human_broken
                .failure(&Failure {
                    message: "x".to_owned(),
                    summary: None,
                    hint: Some("h".to_owned()),
                })
                .is_err()
        );
    }

    #[test]
    fn terminal_colors_respect_mode_and_environment() {
        assert_eq!(terminal_colors(Mode::Agent), (false, false));
        let stdio = ServiceOutput::stdio(Mode::Agent, &["devhost"]);
        assert_eq!(stdio.colors(), (false, false));
        assert_eq!(stdio.mode(), Mode::Agent);
    }

    #[test]
    fn home_paths_fold_in_messages_and_displayed_paths() {
        if let Some(home) = user_home_dir() {
            assert_eq!(display_path(&home), "~");
            assert_eq!(display_path(&format!("{home}/a/b")), "~/a/b");
            assert_eq!(display_path(&format!("{home}2/a")), format!("{home}2/a"));
            assert_eq!(shell_path(&home), "~");
            assert_eq!(shell_path(&format!("{home}/a'b")), "~/'a'\"'\"'b'");
            assert_eq!(
                fold_paths(&format!("in {home}/repo and {home}extra")),
                format!("in ~/repo and {home}extra")
            );
            let (output, buffer) = capture::combined(Mode::Agent);
            output.info("devhost", &format!("log: {home}/x.log"));
            assert_eq!(buffer.text(), "[devhost] INFO log: ~/x.log\n");
        }
    }
}
