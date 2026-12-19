//! OMP print-mode turns and machine-readable model catalog.

use super::{CatalogModel, CatalogResult, TurnSpec};
use crate::commands::herdr::AgentTurnResult;
use std::path::Path;

pub struct Omp;

pub fn executable() -> std::path::PathBuf {
    std::env::var_os("LOCALAPPDATA")
        .map(std::path::PathBuf::from)
        .map(|p| p.join("Tern/omp/bin/omp.exe"))
        .filter(|p| p.is_file())
        .unwrap_or_else(|| "omp".into())
}

fn parse_models(stdout: &str) -> CatalogResult {
    let mut models = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let data = serde_json::from_str::<serde_json::Value>(stdout.trim()).unwrap_or_default();
    for row in data["models"].as_array().into_iter().flatten() {
        let Some(id) = row["selector"].as_str().filter(|s| !s.is_empty()) else {
            continue;
        };
        if row["kind"].as_str().unwrap_or("chat") != "chat" || !seen.insert(id) {
            continue;
        }
        let label = row["id"].as_str().unwrap_or(id);
        let provider = row["provider"].as_str().unwrap_or("");
        let sub = match row["contextWindow"].as_u64() {
            Some(n) if n >= 1000 => format!("{provider} · {}K", n / 1000),
            _ => provider.to_string(),
        };
        let thinking = row["thinking"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|v| v.as_str().map(str::to_string))
            .collect();
        models.push(CatalogModel {
            id: id.to_string(),
            label: label.to_string(),
            sub,
            thinking,
        });
    }
    CatalogResult {
        models,
        thinking_embedded: false,
        source: "omp models --json".into(),
    }
}

impl super::AgentAdapter for Omp {
    fn key(&self) -> &'static str {
        "omp"
    }

    fn terminal_launch(&self, model: Option<&str>) -> Vec<String> {
        let mut argv = vec!["omp".to_string()];
        if let Some(m) = model.map(str::trim).filter(|s| !s.is_empty()) {
            argv.push("--model".to_string());
            argv.push(m.to_string());
        }
        argv
    }

    fn turn_argv(
        &self,
        spec: &TurnSpec,
        _pi_entry: Option<&str>,
        _pi_ext: Option<&Path>,
    ) -> Vec<String> {
        let mut argv = vec!["omp".into(), "-p".into(), "--mode".into(), "json".into()];
        if let Some(m) = spec.model.map(str::trim).filter(|s| !s.is_empty()) {
            argv.push("--model".to_string());
            argv.push(m.to_string());
        }
        if let Some(level) = spec.thinking.map(str::trim).filter(|s| !s.is_empty()) {
            argv.extend(["--thinking".to_string(), level.to_string()]);
        }
        if spec.ephemeral {
            argv.push("--no-session".into());
        } else {
            if let Some(sid) = spec
                .agent_session_id
                .map(str::trim)
                .filter(|s| !s.is_empty() && !s.starts_with("hub-"))
            {
                argv.push("--resume".to_string());
                argv.push(sid.to_string());
            }
        }
        argv.extend(["--".to_string(), spec.prompt.to_string()]);
        argv
    }

    fn streams(&self) -> bool {
        true
    }

    fn parse_turn_output(
        &self,
        stdout: &str,
        fallback_session: Option<&str>,
        fallback: &AgentTurnResult,
    ) -> AgentTurnResult {
        super::adapter_for("pi").parse_turn_output(stdout, fallback_session, fallback)
    }

    fn catalog_argv(&self) -> Option<Vec<String>> {
        Some(vec!["omp".into(), "models".into(), "--json".into()])
    }

    fn parse_catalog(&self, stdout: &str) -> CatalogResult {
        parse_models(stdout)
    }
}

#[cfg(test)]
mod tests {
    use super::super::{adapter_for, test_support::spec};

    #[test]
    fn reads_exact_selectors_and_per_model_thinking_from_json() {
        let adapter = adapter_for("omp");
        assert_eq!(adapter.catalog_argv().unwrap(), ["omp", "models", "--json"]);
        let cat = adapter.parse_catalog(r#"{"models":[
            {"provider":"local","selector":"local/demo","id":"demo","thinking":null},
            {"provider":"magpie","selector":"magpie/route/demo","id":"route/demo","thinking":["low","high"]},
            {"selector":"magpie/route/demo"},{"selector":"local/embed","kind":"embedding"}
        ]}"#);
        assert_eq!(cat.models.len(), 2);
        assert!(cat.models[0].thinking.is_empty());
        assert_eq!(cat.models[1].id, "magpie/route/demo");
        assert_eq!(cat.models[1].thinking, ["low", "high"]);
    }

    #[test]
    fn new_and_resumed_turns_use_print_protocol() {
        let adapter = adapter_for("omp");
        assert!(adapter.streams());
        let mut request = spec(Some("hub-1"), Some("glm"), Some("high"), "--hello\n世界");
        let argv = adapter.turn_argv(&request, None, None);
        assert_eq!(
            argv,
            [
                "omp",
                "-p",
                "--mode",
                "json",
                "--model",
                "glm",
                "--thinking",
                "high",
                "--",
                "--hello\n世界"
            ]
        );
        let output = r#"{"type":"session","id":"real"}
{"type":"message_end","message":{"role":"assistant","content":[{"type":"text","text":"ok"}]}}"#;
        let result = adapter.parse_turn_output(output, None, &Default::default());
        assert_eq!(result.reply, "ok");
        request.agent_session_id = result.agent_session_id.as_deref();
        assert!(adapter
            .turn_argv(&request, None, None)
            .windows(2)
            .any(|w| w == ["--resume", "real"]));
        request.ephemeral = true;
        let argv = adapter.turn_argv(&request, None, None);
        assert!(argv.iter().any(|s| s == "--no-session"));
        assert!(!argv.iter().any(|s| s == "--resume"));
    }
}
