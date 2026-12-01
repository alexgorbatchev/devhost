use std::path::{Path, PathBuf};

/// A POSIX shell whose launch environment `devhost restart` can read back.
///
/// macOS 26 withholds the environment of Apple platform binaries from
/// `KERN_PROCARGS2`, and `/bin/sh` re-executes the platform `bash`. An
/// ad-hoc signed copy of `bash` is an ordinary binary, so its environment stays
/// readable, as a real devhost process's is. The copy lives in `directory`,
/// which the caller owns and removes. Other platforms use `sh` directly, as
/// does macOS before 26 on Apple silicon: it refuses to run an ad-hoc signed
/// copy of the `arm64e` system shell, and it does not withhold the environment.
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
    let runs = std::process::Command::new(&shell)
        .args(["-c", ":"])
        .env_remove("BASH_ENV")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .is_ok_and(|status| status.success());
    if runs { shell } else { PathBuf::from("sh") }
}
