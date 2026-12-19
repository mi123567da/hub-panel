//! claude adapter: `claude -p` one-shot turns, `--resume <session-id>` to
//! continue an existing conversation.

use super::{CatalogResult, TurnSpec};
use crate::commands::herdr::AgentTurnResult;
use std::path::Path;

pub struct Claude;

impl super::AgentAdapter for Claude {
    fn key(&self) -> &'static str {
        "claude"
    }

    fn terminal_launch(&self, model: Option<&str>) -> Vec<String> {
        let mut argv = vec!["claude".to_string()];
        if let Some(m) = model.map(str::trim).filter(|s| !s.is_empty()) {
            argv.push("--model".to_string());
            argv.push(m.to_string());
        }
        argv
    }

    fn turn_argv(&self, spec: &TurnSpec, _pi_entry: Option<&str>, _pi_ext: Option<&Path>) -> Vec<String> {
        let mut argv = vec!["claude".to_string(), "-p".to_string()];
        if !spec.ephemeral {
            if let Some(sid) = spec
                .agent_session_id
                .map(str::trim)
                .filter(|s| !s.is_empty() && !s.starts_with("hub-"))
            {
                argv.push("--resume".to_string());
                argv.push(sid.to_string());
            }
        }
        if let Some(m) = spec.model.map(str::trim).filter(|s| !s.is_empty()) {
            argv.push("--model".to_string());
            argv.push(m.to_string());
        }
        argv.push(spec.prompt.to_string());
        argv
    }

    fn parse_turn_output(
        &self,
        stdout: &str,
        _fallback_session: Option<&str>,
        fallback: &AgentTurnResult,
    ) -> AgentTurnResult {
        AgentTurnResult {
            reply: stdout.trim().to_string(),
            mode: "text".to_string(),
            ..fallback.clone()
        }
    }

    fn catalog_static(&self) -> Option<CatalogResult> {
        None
    }
}
