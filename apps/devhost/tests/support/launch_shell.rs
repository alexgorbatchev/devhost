use std::path::{Path, PathBuf};

/// A POSIX shell whose launch environment `devhost restart` can read back.
///
/// macOS 26 withholds the environment of Apple platform binaries from
/// `KERN_PROCARGS2`, and `/bin/sh` re-executes the platform `bash`. An
/// ad-hoc signed copy of `bash` is an ordinary binary, so its environment stays
/// readable, as a real devhost process's is. The copy lives in `directory`,
/// which the caller owns and removes. Other platforms use `sh` directly.
pub fn launch_shell(directory: &Path) -> PathBuf {
    if !cfg!(target_os = "macos") {
        return PathBuf::from("sh");
    }
    let shell = directory.join("launch-shell");
    std::fs::copy("/bin/bash", &shell).expect("copy /bin/bash for a readable launch fixture");
    let status = std::process::Command::new("/usr/bin/codesign")
        .args(["--force", "--sign", "-"])
        .arg(&shell)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .expect("run codesign for a readable launch fixture");
    assert!(status.success(), "codesign failed for {}", shell.display());
    shell
}
