mod activity;
mod journal;
mod panel;
mod session;
#[cfg(test)]
mod tests;
pub(super) mod transport;

use agent_harness::{
    Harness,
    live::{LiveEnvironment, LiveLaunchOptions, ProcessHooks},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use tokio_util::{sync::CancellationToken, task::TaskTracker};

pub(super) use agent_harness::live::{message_uuid as message_id, random_id};

pub(super) const LIMIT: usize = 8 * 1024 * 1024;
pub(super) const CLAUDE: &str = "claude-code";
pub(super) const CODEX: &str = "codex";

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Info {
    pub id: String,
    pub harness: String,
    pub project_root_path: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub native_session_id: String,
    pub status: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub error: String,
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Start {
    #[serde(default)]
    pub harness: String,
    #[serde(default, rename = "pageURL")]
    pub page_url: String,
    #[serde(default)]
    pub target: String,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub resume_id: String,
}

#[derive(Default, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Command {
    #[serde(rename = "type", default)]
    pub kind: String,
    #[serde(default)]
    pub command_id: String,
    #[serde(default)]
    pub text: String,
    pub model: Option<String>,
    #[serde(default)]
    pub images: Vec<Image>,
    #[serde(default)]
    pub request_id: Value,
    #[serde(default)]
    pub result: Value,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Image {
    #[serde(rename = "dataURL")]
    pub data_url: String,
}

pub(crate) struct Store {
    sessions: Mutex<BTreeMap<String, Arc<session::Session>>>,
    pub(super) cancel: CancellationToken,
    pub(super) tasks: TaskTracker,
    // Overrides are per store, so protocol fixtures never mutate process-global PATH.
    executables: BTreeMap<String, PathBuf>,
}

impl Default for Store {
    fn default() -> Self {
        Self {
            sessions: Mutex::default(),
            cancel: CancellationToken::new(),
            tasks: TaskTracker::new(),
            executables: BTreeMap::new(),
        }
    }
}

impl Store {
    pub(super) fn begin(&self) -> Result<tokio_util::task::task_tracker::TaskTrackerToken, String> {
        let _sessions = self.sessions.lock().expect("chat sessions");
        if self.cancel.is_cancelled() {
            return Err("chat server is stopping".into());
        }
        Ok(self.tasks.token())
    }
    pub(crate) fn close_idle_sessions(&self) -> Result<(), String> {
        let sessions = {
            let mut sessions = self.sessions.lock().expect("chat sessions");
            if sessions.is_empty() {
                return Ok(());
            }
            let runtime = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(|error| format!("close idle chats: {error}"))?;
            (std::mem::take(&mut *sessions), runtime)
        };
        let (sessions, runtime) = sessions;
        runtime.block_on(async {
            for session in sessions.into_values() {
                session.close(false).await;
            }
        });
        Ok(())
    }

    pub(crate) async fn shutdown(&self) {
        let sessions: Vec<_> = {
            let sessions = self.sessions.lock().expect("chat sessions");
            self.cancel.cancel();
            self.tasks.close();
            sessions.values().cloned().collect()
        };
        for session in &sessions {
            session.close(true).await;
        }
        self.tasks.wait().await;
        for session in sessions {
            session.state.lock().expect("chat state").journal.take();
        }
    }
}

pub(super) fn parse_harness(name: &str) -> Result<Harness, String> {
    match name {
        CLAUDE => Ok(Harness::Claude),
        CODEX => Ok(Harness::Codex),
        _ => Err("unknown harness".into()),
    }
}

pub(super) fn launch_options(
    store: &Store,
    harness: &str,
    root: &Path,
    resume: &str,
    replay: bool,
    environment: &BTreeMap<String, String>,
) -> Result<LiveLaunchOptions, String> {
    let mut options = LiveLaunchOptions::new(parse_harness(harness)?, root);
    options.executable = store.executables.get(harness).cloned();
    options.resume_id = (!resume.is_empty()).then(|| resume.to_owned());
    options.replay_user_messages = replay;
    options.client_name = "devhost".into();
    options.client_version = "development".into();
    options.cancel = Some(store.cancel.clone());
    let strip = [
        crate::services::containment::SERVICE_CONTAINMENT_TOKEN_ENV,
        crate::services::detach::DETACHED_LOG_ENV,
        crate::services::detach::STACK_LOG_ENV,
    ];
    options.environment = if !environment.is_empty() {
        let filtered = environment
            .iter()
            .filter(|(key, _)| !strip.contains(&key.as_str()))
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect();
        LiveEnvironment::Replace(filtered)
    } else {
        LiveEnvironment::Inherit {
            remove: strip.into_iter().map(str::to_owned).collect(),
        }
    };
    Ok(options)
}

pub(super) fn process_hooks() -> ProcessHooks {
    ProcessHooks {
        prepare_command: Some(Arc::new(|command| {
            crate::sockets::inherit_standard_streams_only(command);
        })),
        on_spawn: Some(Arc::new(|pid| {
            Box::new(crate::services::containment::register_direct_child(pid))
        })),
        signal_group: Some(Arc::new(|pid, signal| {
            crate::services::containment::send_signal_to_group(pid, signal);
        })),
    }
}
