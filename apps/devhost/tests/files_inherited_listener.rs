//! Its own test binary: Cargo runs test binaries one at a time, and a `fork` copies every descriptor the
//! process holds. In a binary shared with other tests, the child would keep their listeners open too and
//! make their restarts on the same port fail.

use devhost::services::serve::FileServer;

#[path = "support/ports.rs"]
mod fixture_ports;

/// An address for a server this test stops and starts again on the same port.
fn restartable_address() -> String {
    let port = fixture_ports::reserve_listener()
        .local_addr()
        .unwrap()
        .port();
    format!("127.0.0.1:{port}")
}

#[test]
fn file_server_restarts_when_inherited_listener_is_released() {
    use std::{io::Write, os::fd::AsRawFd, os::unix::net::UnixStream};

    struct Child {
        pid: libc::pid_t,
        release: UnixStream,
    }
    impl Drop for Child {
        fn drop(&mut self) {
            let _ = self.release.write_all(b"x");
            // SAFETY: pid identifies this test's child; no other owner waits it.
            while unsafe { libc::waitpid(self.pid, std::ptr::null_mut(), 0) } < 0 {
                if std::io::Error::last_os_error().kind() != std::io::ErrorKind::Interrupted {
                    break;
                }
            }
        }
    }

    let root = tempfile::tempdir().unwrap();
    let mut server = FileServer::start(root.path(), &restartable_address()).unwrap();
    let address = format!("127.0.0.1:{}", server.port());
    let (release, held) = UnixStream::pair().unwrap();
    let held_fd = held.as_raw_fd();
    // SAFETY: the child calls only async-signal-safe syscalls and _exit, never
    // Rust destructors or runtime code inherited from the multithreaded parent.
    let pid = unsafe { libc::fork() };
    assert!(pid >= 0, "fork: {}", std::io::Error::last_os_error());
    if pid == 0 {
        let mut byte = [0_u8];
        // SAFETY: held_fd was valid at fork and remains open in the child;
        // byte is writable. Alarm bounds the child if the parent terminates.
        unsafe {
            libc::alarm(10);
            libc::read(held_fd, byte.as_mut_ptr().cast(), byte.len());
            libc::_exit(0);
        }
    }
    let child = Child { pid, release };
    drop(held);
    server.stop();
    #[cfg(target_os = "macos")]
    {
        assert!(FileServer::start(root.path(), &address).is_err());
        drop(child);
    }
    let mut replacement = FileServer::start(root.path(), &address).unwrap();
    replacement.stop();
    #[cfg(not(target_os = "macos"))]
    drop(child);
}
