//! Every supported coding agent implements [`AgentAdapter`]:
//! launch argv, non-interactive turn argv, output parsing, model catalog and
//! slash-command sources all live with the agent instead of match arms
//! scattered through the command layer.

use crate::commands::herdr::AgentTurnResult;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

pub mod agy;
pub mod claude;
pub mod codex;
pub mod dsh;
pub mod generic;
pub mod omp;
pub mod pi;

/// One non-interactive turn request, already trimmed of panel concerns.
pub struct TurnSpec<'a> {
    pub agent_session_id: Option<&'a str>,
    pub model: Option<&'a str>,
    pub thinking: Option<&'a str>,
    pub ephemeral: bool,
    pub prompt: &'a str,
}

#[derive(Debug, Clone)]
pub struct CatalogModel {
    pub id: String,
    pub label: String,
    pub sub: String,
    /// Empty when the model cannot think; otherwise ordered level ids.
    pub thinking: Vec<String>,
}

impl CatalogModel {
    pub fn to_json(&self) -> Value {
        json!({
            "id": self.id, "label": self.label,
            "sub": self.sub, "thinking": self.thinking,
        })
    }
}

#[derive(Debug, Clone, Default)]
pub struct CatalogResult {
    pub models: Vec<CatalogModel>,
    /// The reasoning level is part of the model id (agy): no separate control.
    pub thinking_embedded: bool,
    pub source: String,
}

impl CatalogResult {
    pub fn to_json(&self) -> Value {
        json!({
            "models": self.models.iter().map(|m| m.to_json()).collect::<Vec<_>>(),
            "thinking_embedded": self.thinking_embedded,
            "source": self.source,
        })
    }
}

pub trait AgentAdapter: Send + Sync {
    /// Canonical key (`pi`, `codex`, `agy`, `omp`).
    fn key(&self) -> &'static str;
    /// Alternative keys this adapter answers to (e.g. `antigravity` → agy).
    fn aliases(&self) -> &'static [&'static str] {
        &[]
    }
    /// Interactive terminal launcher (herdr terminal.run argv).
    fn terminal_launch(&self, model: Option<&str>) -> Vec<String>;
    /// Non-interactive turn argv; `pi_ext` is the panel's subagent extension
    /// for agents that support pi extensions.
    fn turn_argv(&self, spec: &TurnSpec, pi_entry: Option<&str>, pi_ext: Option<&Path>) -> Vec<String>;
    /// The turn streams structured stdout events (direct child process) instead
    /// of returning everything at exit via machine.exec.
    fn streams(&self) -> bool {
        false
    }
    /// Parse non-streaming stdout into a turn result (text adapters: stdout is the reply).
    fn parse_turn_output(
        &self,
        stdout: &str,
        fallback_session: Option<&str>,
        fallback: &AgentTurnResult,
    ) -> AgentTurnResult;
    /// argv to fetch the model catalog, when the agent offers one.
    fn catalog_argv(&self) -> Option<Vec<String>> {
        None
    }
    /// Parse catalog stdout.
    fn parse_catalog(&self, _stdout: &str) -> CatalogResult {
        CatalogResult::default()
    }
    /// Sync catalog (no subprocess), when the agent has no list command.
    fn catalog_static(&self) -> Option<CatalogResult> {
        None
    }
    /// Candidate paths of the agent's own slash-command reference document.
    fn slash_doc_candidates(&self, pi_entry: Option<&str>) -> Vec<PathBuf> {
        let _ = pi_entry;
        Vec::new()
    }

    /// Terminal program stem used for matching live terminals to this adapter.
    fn matches_program(&self, program: &str) -> bool {
        program == self.key() || self.aliases().contains(&program)
    }
}

pub fn normalize_agent_key(raw: &str) -> String {
    let mut key = raw.trim().to_lowercase();
    if let Some(rest) = key.strip_prefix("custom:") {
        key = rest.to_string();
    }
    key
}

/// Registry lookup; unknown keys fall back to a generic adapter that treats
/// the key as the executable name and stdout as the reply.
pub fn adapter_for(agent: &str) -> &'static dyn AgentAdapter {
    let key = normalize_agent_key(agent);
    match key.as_str() {
        "pi" => &pi::Pi,
        "codex" => &codex::Codex,
        "antigravity" | "agy" => &agy::Agy,
        "omp" => &omp::Omp,
        "claude" => &claude::Claude,
        "dsh" => &dsh::Dsh,
        _ => &generic::Generic,
    }
}

pub fn agent_matches_terminal(term_program: &str, agent_type: &str) -> bool {
    let wanted = normalize_agent_key(agent_type);
    let adapter = adapter_for(&wanted);
    if adapter.key().is_empty() {
        // Unknown agent: match by the key itself (argv[0] stem).
        return term_program.to_lowercase() == wanted;
    }
    adapter.matches_program(&term_program.to_lowercase())
}

/// Build turn argv through the registry; unknown agents run their own key as
/// the executable followed by the prompt.
pub fn turn_argv_for(
    agent: &str,
    spec: &TurnSpec,
    pi_entry: Option<&str>,
    pi_ext: Option<&Path>,
) -> Vec<String> {
    let key = normalize_agent_key(agent);
    let adapter = adapter_for(&key);
    let mut argv = if adapter.key().is_empty() {
        vec![key.clone()]
    } else {
        Vec::new()
    };
    argv.extend(adapter.turn_argv(spec, pi_entry, pi_ext));
    argv
}

#[cfg(test)]
pub(crate) mod test_support {
    use super::TurnSpec;

    pub fn spec<'a>(
        session: Option<&'a str>,
        model: Option<&'a str>,
        thinking: Option<&'a str>,
        prompt: &'a str,
    ) -> TurnSpec<'a> {
        TurnSpec {
            agent_session_id: session,
            model,
            thinking,
            ephemeral: false,
            prompt,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{adapter_for, test_support::spec, turn_argv_for};

    #[test]
    fn registry_resolves_aliases() {
        assert_eq!(adapter_for("pi").key(), "pi");
        assert_eq!(adapter_for("custom:omp").key(), "omp");
        assert_eq!(adapter_for("Antigravity").key(), "agy");
        // Unknown keys use the generic adapter; the key itself becomes the
        // executable at the call site.
        assert_eq!(adapter_for("mystery-cli").key(), "");
    }

    #[test]
    fn unknown_agent_turn_prepends_key_as_executable() {
        let argv = turn_argv_for(
            "mystery-cli",
            &spec(None, None, None, "hello"),
            None,
            None,
        );
        assert_eq!(argv, ["mystery-cli", "hello"]);
        let adapter = adapter_for("mystery-cli");
        let res = adapter.parse_turn_output(" hi ", None, &Default::default());
        assert_eq!(res.reply, "hi");
    }

    #[test]
    fn terminal_match_uses_registry() {
        assert!(super::agent_matches_terminal("codex", "codex"));
        assert!(super::agent_matches_terminal("agy", "antigravity"));
        assert!(!super::agent_matches_terminal("pwsh", "codex"));
    }
}
