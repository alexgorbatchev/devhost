use std::{
    io,
    net::{SocketAddr, TcpListener, TcpStream, ToSocketAddrs},
    os::fd::AsRawFd,
    process::Command,
    thread,
    time::{Duration, Instant},
};

use socket2::{Domain, Protocol, Socket, Type};

/// Let a child inherit only its standard streams.
///
/// macOS has no atomic close-on-exec flag for new sockets or accepted connections, so a socket another
/// thread opens while this child is spawned can reach it. A long-lived child would then keep a listener or
/// connection devhost already closed, and with it the port. Linux sets the flag atomically.
pub(crate) fn inherit_standard_streams_only(command: &mut Command) -> &mut Command {
    #[cfg(target_os = "macos")]
    {
        use std::os::unix::process::CommandExt;
        // SAFETY: the hook makes only proc_pidinfo and fcntl system calls on a stack buffer, which are safe
        // between fork and exec.
        unsafe {
            command.pre_exec(|| {
                mark_inherited_descriptors_close_on_exec();
                Ok(())
            });
        }
    }
    command
}

/// Set close-on-exec on every descriptor above the standard streams that lacks it.
#[cfg(target_os = "macos")]
fn mark_inherited_descriptors_close_on_exec() {
    const CAPACITY: usize = 4096;
    let entry = std::mem::size_of::<libc::proc_fdinfo>();
    let mut descriptors = [libc::proc_fdinfo {
        proc_fd: 0,
        proc_fdtype: 0,
    }; CAPACITY];
    // SAFETY: the buffer holds CAPACITY entries of the size passed, and getpid cannot fail.
    let size = unsafe {
        libc::proc_pidinfo(
            libc::getpid(),
            libc::PROC_PIDLISTFDS,
            0,
            descriptors.as_mut_ptr().cast(),
            (CAPACITY * entry) as libc::c_int,
        )
    };
    let mark = |descriptor: libc::c_int| {
        // SAFETY: fcntl only reads or sets flags; an unused descriptor returns EBADF.
        unsafe {
            let flags = libc::fcntl(descriptor, libc::F_GETFD);
            if flags >= 0 && flags & libc::FD_CLOEXEC == 0 {
                libc::fcntl(descriptor, libc::F_SETFD, flags | libc::FD_CLOEXEC);
            }
        }
    };
    let listed = if size > 0 { size as usize / entry } else { 0 };
    if listed > 0 && listed < CAPACITY {
        for descriptor in &descriptors[..listed] {
            if descriptor.proc_fd > 2 {
                mark(descriptor.proc_fd);
            }
        }
        return;
    }
    // The list failed or may be truncated: check every possible descriptor instead.
    // SAFETY: getdtablesize only reads the descriptor limit.
    let limit = unsafe { libc::getdtablesize() };
    for descriptor in 3..limit {
        mark(descriptor);
    }
}

/// Stop listening on Linux, including copies held between fork and exec.
/// macOS rejects shutdown on listening sockets; all descriptors must close there.
pub(crate) fn shutdown_listener(listener: &TcpListener) {
    // SAFETY: the borrowed listener owns this valid descriptor for the call.
    // Shutdown affects the socket itself; close alone leaves inherited copies
    // listening until the child executes its new program on Linux. Other
    // platforms can reject this call, so callers must still close the listener.
    unsafe {
        libc::shutdown(listener.as_raw_fd(), libc::SHUT_RDWR);
    }
}

/// Bind a reusable listener, waiting briefly for connections a stopped server closed to release the port.
pub(crate) fn bind_released_listener(address: &str) -> io::Result<TcpListener> {
    let mut last_error =
        io::Error::new(io::ErrorKind::InvalidInput, "no socket addresses resolved");
    for address in address.to_socket_addrs()? {
        let bind = || -> io::Result<TcpListener> {
            let socket = Socket::new(
                Domain::for_address(address),
                Type::STREAM,
                Some(Protocol::TCP),
            )?;
            // Enable SO_REUSEADDR so recently closed HTTP connections
            // do not hold a service's fixed port through TIME_WAIT.
            socket.set_reuse_address(true)?;
            socket.bind(&address.into())?;
            socket.listen(128)?;
            socket.set_nonblocking(true)?;
            Ok(socket.into())
        };
        // On macOS, connections a stopped server closed keep the port in use until each client closes its end, even with
        // SO_REUSEADDR. Wait for them only while nothing listens there; a live listener fails at once.
        let deadline = Instant::now() + CLOSING_CONNECTION_WAIT;
        loop {
            match bind() {
                Ok(listener) => return Ok(listener),
                Err(error)
                    if error.kind() == io::ErrorKind::AddrInUse
                        && Instant::now() < deadline
                        && !is_listening(address) =>
                {
                    thread::sleep(Duration::from_millis(25));
                }
                Err(error) => {
                    last_error = error;
                    break;
                }
            }
        }
    }
    Err(last_error)
}

const CLOSING_CONNECTION_WAIT: Duration = Duration::from_secs(2);

fn is_listening(address: SocketAddr) -> bool {
    TcpStream::connect_timeout(&address, Duration::from_millis(200)).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A descriptor without close-on-exec, as another thread's socket is between its creation and the flag.
    /// A file stands in for the socket so no port is held when a concurrent test's child inherits it.
    #[cfg(target_os = "macos")]
    fn inheritable_descriptor() -> std::fs::File {
        let file = tempfile::tempfile().unwrap();
        // SAFETY: the file owns this valid descriptor; clearing its flags only changes inheritance.
        assert_eq!(
            unsafe { libc::fcntl(file.as_raw_fd(), libc::F_SETFD, 0) },
            0
        );
        file
    }

    /// Whether a child started with these settings receives the descriptor.
    #[cfg(target_os = "macos")]
    fn child_receives_descriptor(guarded: bool) -> bool {
        let file = inheritable_descriptor();
        let mut command = Command::new("/bin/sh");
        command
            .arg("-c")
            .arg(format!("[ -e /dev/fd/{} ]", file.as_raw_fd()));
        if guarded {
            inherit_standard_streams_only(&mut command);
        }
        command.status().unwrap().success()
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn children_inherit_only_their_standard_streams() {
        assert!(child_receives_descriptor(false));
        assert!(!child_receives_descriptor(true));
        // Marking applies the flag to a descriptor that lacked it.
        let file = inheritable_descriptor();
        mark_inherited_descriptors_close_on_exec();
        // SAFETY: the file owns this valid descriptor.
        let flags = unsafe { libc::fcntl(file.as_raw_fd(), libc::F_GETFD) };
        assert_eq!(flags & libc::FD_CLOEXEC, libc::FD_CLOEXEC);
    }

    #[test]
    fn listener_shutdown_and_descriptor_closure_release_the_port() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let inherited = listener.try_clone().unwrap();
        assert!(TcpListener::bind(address).is_err());
        shutdown_listener(&listener);
        drop(listener);
        #[cfg(target_os = "macos")]
        {
            assert!(TcpListener::bind(address).is_err());
            drop(inherited);
        }
        let replacement = TcpListener::bind(address).unwrap();
        #[cfg(not(target_os = "macos"))]
        drop(inherited);
        assert_eq!(replacement.local_addr().unwrap(), address);
    }
}
