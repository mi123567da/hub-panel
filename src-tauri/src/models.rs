use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use tokio::sync::RwLock;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct HubConfig {
    pub herdr_hc_path: String,
    pub magpie_url: String,
    pub magpie_token: String,
    pub aria2_rpc_url: String,
    pub aria2_secret: String,
    pub aria2_download_dir: String,
    pub aria2_split: u32,
    pub theme: String,
    pub agent_disabled: Vec<String>,
    pub custom_agents: Vec<CustomAgent>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct CustomAgent {
    pub id: String,
    pub name: String,
    pub command: String,
}

impl Default for HubConfig {
    fn default() -> Self {
        Self {
            herdr_hc_path: String::new(),
            magpie_url: "http://127.0.0.1:3425".to_string(),
            magpie_token: "magpie".to_string(),
            aria2_rpc_url: "http://127.0.0.1:6800/jsonrpc".to_string(),
            aria2_secret: String::new(),
            aria2_download_dir: String::new(),
            aria2_split: 16,
            theme: "auto".to_string(),
            agent_disabled: Vec::new(),
            custom_agents: Vec::new(),
        }
    }
}

pub struct AppState {
    pub http: reqwest::Client,
    pub config: RwLock<HubConfig>,
    pub config_path: PathBuf,
    pub window_state_path: PathBuf,
    pub last_maximized: AtomicBool,
    pub herdr: crate::commands::herdr::HerdClient,
    pub agent_sessions_path: PathBuf,
    pub agent_sessions: RwLock<Vec<crate::commands::herdr::AgentChatSession>>,
    pub subagent_ext_path: PathBuf,
    pub muse_state_path: PathBuf,
    pub muse_state: RwLock<MuseState>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct MuseStep {
    pub id: String,
    pub title: String,
    pub kind: String,
    pub target: String,
    pub payload: String,
    pub interval_minutes: Option<u64>,
    pub enabled: bool,
    pub status: String,
    pub ref_id: Option<String>,
    pub result: Option<String>,
    pub error: Option<String>,
}

impl Default for MuseStep {
    fn default() -> Self {
        Self {
            id: String::new(),
            title: String::new(),
            kind: "agent".to_string(),
            target: String::new(),
            payload: String::new(),
            interval_minutes: None,
            enabled: true,
            status: "pending".to_string(),
            ref_id: None,
            result: None,
            error: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct MusePlan {
    pub summary: String,
    pub steps: Vec<MuseStep>,
    pub status: String,
}

impl Default for MusePlan {
    fn default() -> Self {
        Self {
            summary: String::new(),
            steps: Vec::new(),
            status: "draft".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct MuseMessage {
    pub id: String,
    pub role: String,
    pub content: String,
    pub plan: Option<MusePlan>,
    pub mission_id: Option<String>,
    pub timestamp_ms: u64,
}

impl Default for MuseMessage {
    fn default() -> Self {
        Self {
            id: String::new(),
            role: "system".to_string(),
            content: String::new(),
            plan: None,
            mission_id: None,
            timestamp_ms: 0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct MuseMission {
    pub id: String,
    pub goal: String,
    pub status: String,
    pub steps: Vec<MuseStep>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

impl Default for MuseMission {
    fn default() -> Self {
        Self {
            id: String::new(),
            goal: String::new(),
            status: "active".to_string(),
            steps: Vec::new(),
            created_at_ms: 0,
            updated_at_ms: 0,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct MuseMemory {
    pub id: String,
    pub tag: String,
    pub content: String,
    pub pinned: bool,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct MuseSchedule {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub target: String,
    pub payload: String,
    pub interval_minutes: u64,
    pub enabled: bool,
    pub last_run_ms: Option<u64>,
    pub next_run_ms: u64,
    pub last_status: Option<String>,
}

impl Default for MuseSchedule {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            kind: "agent".to_string(),
            target: String::new(),
            payload: String::new(),
            interval_minutes: 60,
            enabled: false,
            last_run_ms: None,
            next_run_ms: 0,
            last_status: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct MuseState {
    pub chief_name: String,
    pub chief_avatar: String,
    pub brain_model: String,
    pub brain_reasoning_effort: Option<String>,
    pub brain_agent: String,
    pub brain_terminal_id: Option<String>,
    pub messages: Vec<MuseMessage>,
    pub missions: Vec<MuseMission>,
    pub memories: Vec<MuseMemory>,
    pub schedules: Vec<MuseSchedule>,
    pub swarm_rooms: Vec<SwarmRoom>,
}

impl Default for MuseState {
    fn default() -> Self {
        Self {
            chief_name: "中枢".to_string(),
            chief_avatar: "assets/gijinka/agy.png".to_string(),
            brain_model: "agy-cli/gemini-4-hydrogen".to_string(),
            brain_reasoning_effort: None,
            brain_agent: "antigravity".to_string(),
            brain_terminal_id: None,
            messages: Vec::new(),
            missions: Vec::new(),
            memories: Vec::new(),
            schedules: Vec::new(),
            swarm_rooms: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct SwarmMember {
    pub agent_type: String,
    pub display_name: String,
    pub role: String,
    pub model: Option<String>,
    pub reasoning_effort: Option<String>,
    pub agent_session_id: Option<String>,
    pub status: String,
}

impl Default for SwarmMember {
    fn default() -> Self {
        Self {
            agent_type: String::new(),
            display_name: String::new(),
            role: String::new(),
            model: None,
            reasoning_effort: None,
            agent_session_id: None,
            status: "waiting".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct SwarmMessage {
    pub id: String,
    pub sender_type: String,
    pub sender_name: String,
    pub agent_type: Option<String>,
    pub content: String,
    pub mentions: Vec<String>,
    pub proactive: bool,
    pub timestamp_ms: u64,
}

impl Default for SwarmMessage {
    fn default() -> Self {
        Self {
            id: String::new(),
            sender_type: "system".to_string(),
            sender_name: String::new(),
            agent_type: None,
            content: String::new(),
            mentions: Vec::new(),
            proactive: false,
            timestamp_ms: 0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct SwarmRoom {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hive: Option<HiveRun>,
    pub title: String,
    pub goal: String,
    pub project_dir: String,
    pub members: Vec<SwarmMember>,
    pub messages: Vec<SwarmMessage>,
    pub relay_enabled: bool,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HiveRun {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub origin: Option<String>,
    pub mode: String,
    pub steps: Vec<HiveStep>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct HiveStep {
    pub agent: String,
    pub kind: String,
    pub status: String,
    pub reply_id: Option<String>,
    pub error: Option<String>,
}

impl Default for SwarmRoom {
    fn default() -> Self {
        Self {
            hive: None,
            id: String::new(),
            title: String::new(),
            goal: String::new(),
            project_dir: String::new(),
            members: Vec::new(),
            messages: Vec::new(),
            relay_enabled: true,
            created_at_ms: 0,
            updated_at_ms: 0,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct OrchestratorDocs {
    pub soul_md: String,
    pub agents_md: String,
    pub user_md: String,
    pub memory_md: String,
    pub docs_dir: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct WindowStatePayload {
    pub maximized: bool,
    pub focused: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MagpieWindow {
    pub name: String,
    pub label: String,
    pub remaining_pct: Option<f64>,
    pub used_pct: Option<f64>,
    pub reset_at: Option<String>,
    pub display: Option<String>,
    pub aside: bool,
    pub runs_out_at: Option<String>,
    pub raw: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MagpieQuotaItem {
    pub id: String,
    pub provider: String,
    pub display_name: String,
    pub account: String,
    pub kind: Option<String>,
    pub enabled: bool,
    pub is_snapshot: bool,
    pub plan: Option<String>,
    pub status: String,
    pub error: Option<String>,
    pub read_at: Option<String>,
    pub windows: Vec<MagpieWindow>,
    pub window_5h: Option<MagpieWindow>,
    pub window_weekly: Option<MagpieWindow>,
    pub min_remaining_pct: Option<f64>,
    pub raw: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MagpieUsageEntry {
    pub id: String,
    pub name: String,
    pub provider: Option<String>,
    pub host: Option<String>,
    pub calls: u64,
    pub errors: u64,
    pub retried: u64,
    pub canceled: u64,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cache_read_tokens: u64,
    pub cost: f64,
    pub ttft_ms: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MagpieUsageSummary {
    pub period: String,
    pub calls: u64,
    pub errors: u64,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cache_read_tokens: u64,
    pub cost: f64,
    pub ttft_ms: Option<f64>,
    pub models: Vec<MagpieUsageEntry>,
    pub sessions: Vec<MagpieUsageEntry>,
    pub agents: Vec<MagpieUsageEntry>,
    pub providers: Vec<MagpieUsageEntry>,
    pub series: Vec<MagpieUsageEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MagpieQuotasResponse {
    pub items: Vec<MagpieQuotaItem>,
    pub lowest_remaining_pct: Option<f64>,
    pub usage: Option<MagpieUsageSummary>,
    pub fetched_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MagpieHistoryRow {
    pub provider: String,
    pub user: String,
    pub window_name: String,
    pub left_pct: Option<f64>,
    pub at: Option<String>,
    pub resets_at: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct MagpieModelItem {
    pub id: String,
    pub display_name: String,
    pub magpie_label: String,
    pub owned_by: String,
    pub context_length: Option<u64>,
    pub reasoning: bool,
    pub reasoning_levels: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MagpieHistoryResponse {
    pub items: Vec<Value>,
    pub rows: Vec<MagpieHistoryRow>,
    pub raw: Value,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Aria2GlobalStat {
    pub download_speed: u64,
    pub upload_speed: u64,
    pub num_active: u64,
    pub num_waiting: u64,
    pub num_stopped: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Aria2Task {
    pub gid: String,
    pub status: String,
    pub name: String,
    pub file_path: Option<String>,
    pub dir: Option<String>,
    pub total_length: u64,
    pub completed_length: u64,
    pub download_speed: u64,
    pub upload_speed: u64,
    pub connections: u64,
    pub progress_pct: f64,
    pub error_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Aria2Overview {
    pub stat: Aria2GlobalStat,
    pub active: Vec<Aria2Task>,
    pub waiting: Vec<Aria2Task>,
    pub stopped: Vec<Aria2Task>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HerdrSession {
    pub id: String,
    pub title: String,
    pub agent: String,
    pub model: Option<String>,
    pub status: String,
    pub project: String,
    pub is_live: bool,
    pub updated_at: Option<String>,
    pub labels: Value,
    pub raw: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HerdrTurnBlock {
    pub block_type: String,
    pub text: Option<String>,
    pub tool_use_id: Option<String>,
    pub tool_name: Option<String>,
    pub input_preview: Option<String>,
    pub output_preview: Option<String>,
    pub is_error: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HerdrTurn {
    pub id: String,
    pub role: String,
    pub timestamp: Option<String>,
    pub blocks: Vec<HerdrTurnBlock>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HerdrConversationDetail {
    pub id: String,
    pub title: String,
    pub agent_type: String,
    pub model: Option<String>,
    pub total_turns: usize,
    pub turns: Vec<HerdrTurn>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HerdrLogEvent {
    pub session_id: String,
    pub seq: Option<u64>,
    pub kind: String,
    pub content: String,
    pub timestamp_ms: u64,
    pub raw: Option<Value>,
}

pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::HubConfig;

    #[test]
    fn default_config_matches_spec_ports() {
        let cfg = HubConfig::default();
        assert_eq!(cfg.herdr_hc_path, "");
        assert_eq!(cfg.magpie_url, "http://127.0.0.1:3425");
        assert_eq!(cfg.magpie_token, "magpie");
        assert_eq!(cfg.aria2_rpc_url, "http://127.0.0.1:6800/jsonrpc");
    }
}
