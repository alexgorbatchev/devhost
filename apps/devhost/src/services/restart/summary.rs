use super::{MANIFEST_REMOVED, Replacement, report_restarted, report_retired, stack_directory};
use crate::services::stack_info::read_snapshot;
use crate::{
    caddy::stacks::{LiveStack, read_live_stacks},
    cliout::ServiceOutput,
};
use cli_command_kit::Mode;
use std::path::Path;
use unicode_width::UnicodeWidthStr;

#[derive(Default)]
pub(super) struct RestartSummary {
    rows: Vec<Row>,
}

struct Row {
    name: String,
    directory: String,
    outcome: Outcome,
}

enum Outcome {
    Restarted(String),
    Stopped(&'static str),
}

impl RestartSummary {
    pub(super) fn restarted(
        &mut self,
        output: &ServiceOutput,
        replacement: Replacement,
        directory: String,
    ) -> Result<(), String> {
        if output.mode() == Mode::Agent {
            return report_restarted(
                output,
                &replacement.name,
                &directory,
                replacement.pid,
                &replacement.version,
            );
        }
        self.rows.push(Row {
            name: replacement.name,
            directory,
            outcome: Outcome::Restarted(replacement.stack_id),
        });
        Ok(())
    }

    pub(super) fn stopped(
        &mut self,
        output: &ServiceOutput,
        stack: &LiveStack,
        reason: &'static str,
    ) -> Result<(), String> {
        if output.mode() == Mode::Agent {
            return report_retired(output, stack, reason);
        }
        self.rows.push(Row {
            name: stack.name.clone(),
            directory: stack_directory(stack, Path::new("")),
            outcome: Outcome::Stopped(if reason == MANIFEST_REMOVED {
                "Manifest removed"
            } else {
                "Launch directory removed"
            }),
        });
        Ok(())
    }

    pub(super) fn write(&self, output: &ServiceOutput, caddy_dir: &Path) -> Result<(), String> {
        if self.rows.is_empty() {
            return Ok(());
        }
        let restarted = self
            .rows
            .iter()
            .any(|row| matches!(row.outcome, Outcome::Restarted(_)));
        let stacks = if restarted {
            read_live_stacks(caddy_dir).unwrap_or_default()
        } else {
            Vec::new()
        };
        let mut rows: Vec<_> = self
            .rows
            .iter()
            .map(|row| {
                let directory = Path::new(&row.directory);
                let peers = self
                    .rows
                    .iter()
                    .filter(|other| other.name == row.name && other.directory != row.directory);
                let label = if peers.clone().next().is_some() {
                    let suffix = directory
                        .ancestors()
                        .skip(1)
                        .filter_map(|parent| directory.strip_prefix(parent).ok())
                        .find(|suffix| {
                            !peers
                                .clone()
                                .any(|other| Path::new(&other.directory).ends_with(suffix))
                        })
                        .unwrap_or(directory);
                    format!("{} ({})", row.name, suffix.display())
                } else {
                    row.name.clone()
                };
                (escape_label_controls(label), row)
            })
            .collect();
        rows.sort_by(|(a, left), (b, right)| {
            matches!(left.outcome, Outcome::Stopped(_))
                .cmp(&matches!(right.outcome, Outcome::Stopped(_)))
                .then(a.cmp(b))
        });
        let width = rows
            .iter()
            .map(|(label, _)| label.width())
            .max()
            .unwrap_or_default();
        for (label, row) in rows {
            let (status, details) = match &row.outcome {
                Outcome::Stopped(reason) => ("Stopped", vec![(*reason).to_owned()]),
                Outcome::Restarted(id) => (
                    "Restarted",
                    stacks
                        .iter()
                        .find(|stack| stack.stack_id == *id)
                        .map(replacement_urls)
                        .unwrap_or_else(|| vec!["URLs unavailable".into()]),
                ),
            };
            output
                .restart_row(&label, width, status, &details)
                .map_err(|error| error.to_string())?;
        }
        if restarted {
            output
                .result_line("\nServices may still be starting.")
                .map_err(|error| error.to_string())?;
        }
        Ok(())
    }
}

fn escape_label_controls(label: String) -> String {
    if !label.chars().any(char::is_control) {
        return label;
    }
    let mut escaped = String::with_capacity(label.len());
    for character in label.chars() {
        if character.is_control() {
            escaped.extend(character.escape_debug());
        } else {
            escaped.push(character);
        }
    }
    escaped
}

fn replacement_urls(stack: &LiveStack) -> Vec<String> {
    let urls = if stack.urls.is_empty() {
        let Ok(snapshot) = read_snapshot(stack.control_port) else {
            return vec!["URLs unavailable".into()];
        };
        snapshot
            .services
            .into_iter()
            .filter(|s| s.state != "not-started")
            .flat_map(|s| s.urls)
            .collect()
    } else {
        stack.urls.clone()
    };
    urls.into_iter()
        .map(|url| url::Url::parse(&url).map(String::from).unwrap_or(url))
        .collect()
}
