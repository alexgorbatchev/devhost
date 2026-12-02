//! An in-memory log for tests that call devhost functions taking a
//! `ServiceOutput`: every output it makes appends to the same buffer.

#![allow(dead_code, reason = "each test binary uses part of this helper")]

use std::{
    io::{self, Write},
    sync::{Arc, Mutex},
};

use cli_command_kit::Mode;
use devhost::cliout::ServiceOutput;

#[derive(Clone, Default)]
pub struct LogBuffer(Arc<Mutex<Vec<u8>>>);

impl LogBuffer {
    pub fn new() -> Self {
        Self::default()
    }

    /// An output in `mode` whose stdout and stderr both append here.
    pub fn output(&self, mode: Mode) -> ServiceOutput {
        ServiceOutput::new(mode, Box::new(self.clone()), Box::new(self.clone()), &[])
    }

    pub fn text(&self) -> String {
        String::from_utf8_lossy(&self.0.lock().unwrap()).into_owned()
    }

    pub fn clear(&self) {
        self.0.lock().unwrap().clear();
    }
}

impl Write for LogBuffer {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}
