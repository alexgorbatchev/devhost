pub mod caddy;
pub mod cli;
pub mod cliout;
pub mod config;
pub mod daemon;
pub mod devtools;
pub mod files;
#[cfg(target_os = "macos")]
mod launchd;
pub mod machine;
pub mod manifest;
pub mod paths;
pub mod procid;
pub mod remote;
pub mod services;
mod session;
mod sockets;
pub mod statuspage;

#[expect(
    deprecated,
    reason = "Ring is the configured TLS provider on all release targets"
)]
fn tls_provider() -> rustls::crypto::CryptoProvider {
    rustls::crypto::ring::default_provider()
}

pub const VERSION: &str = match option_env!("DEVHOST_BUILD_VERSION") {
    Some(version) => version,
    None => "dev",
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Failure {
    pub message: String,
    pub summary: Option<String>,
    pub hint: Option<String>,
}

impl From<String> for Failure {
    fn from(message: String) -> Self {
        Self {
            message,
            summary: None,
            hint: None,
        }
    }
}

pub mod environment;
