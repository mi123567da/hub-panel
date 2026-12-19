pub mod hive;
use super::aria2::{build_rpc_params, send_jsonrpc};
use super::herdr::agent_turn_session_id_for_room;
use super::magpie::{get_magpie_json, normalize_models_payload};
use crate::models::{
    now_ms, AppState, HubConfig, MuseMemory, MuseMessage, MuseMission, MusePlan, MuseSchedule,
    MuseState, MuseStep, OrchestratorDocs, SwarmMember, SwarmMessage, SwarmRoom,
};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Weak};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::Mutex;
use tokio::task::JoinSet;

const MESSAGE_LIMIT: usize = 120;
const MISSION_LIMIT: usize = 60;
const SCHEDULE_RUNNING: &str = "运行中";
const SWARM_MAX_HOP: u8 = 2;
const AGENT_TURN_TIMEOUT_SECS: u64 = 180;
const DEFAULT_SOUL: &str = "# 人格与决策\n\n你是用户的 AI 总协调员，负责澄清目标、汇总进展并协调分工。\n沟通时结论先行，以短句为主。\n仅当用户明确要求拆解任务或安排执行时，才输出待确认的方案。经用户确认后再派发。\n";
const DEFAULT_AGENTS: &str = "# 成员分工\n\n- Codex：后端、逻辑与测试。\n- Antigravity：前端、全栈与系统分析。\n- Pi：快速编码与脚本。\n- OMP：轻量定制 Agent。\n\n群聊中可用 `@agent` 点名，互相呼叫协同。\n";
const DEFAULT_USER: &str = "# 用户偏好与常用环境\n\n- 操作偏好：默认用中文，先给结论，再补充必要细节。\n- 常用环境：当前工作区、Herdr Agent 终端与 aria2 下载。目录及运行状态以实时上下文为准。\n";

static NEXT_ID: AtomicU64 = AtomicU64::new(0);
static PROMPT_LOCKS: LazyLock<Mutex<HashMap<String, Weak<Mutex<()>>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static SWARM_LOCKS: LazyLock<Mutex<HashMap<String, Weak<Mutex<()>>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn muse_id() -> String {
    let seq = NEXT_ID.fetch_add(1, Ordering::Relaxed);
    format!("muse-{}-{seq}", now_ms())
}

pub fn load_persisted_muse_state(path: &PathBuf) -> MuseState {
    let mut state: MuseState = fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    for mission in &mut state.missions {
        let mut interrupted = false;
        for step in &mut mission.steps {
            if matches!(step.status.as_str(), "pending" | "dispatched") {
                step.status = "failed".to_string();
                step.error = Some("应用退出时尚未记录执行结果".to_string());
                interrupted = true;
            }
        }
        if interrupted {
            update_mission_status(mission);
            sync_message_steps(&mut state.messages, mission);
        }
    }
    for schedule in &mut state.schedules {
        if schedule.last_status.as_deref() == Some(SCHEDULE_RUNNING) {
            schedule.last_status = Some("应用退出时尚未记录执行结果".to_string());
        }
    }
    for room in &mut state.swarm_rooms {
        hive::interrupt(room);
        for member in &mut room.members {
            if member.status == "working" {
                member.status = "waiting".to_string();
            }
        }
    }
    if let Err(err) = ensure_orchestrator_docs_seeded(&orchestrator_docs_dir(path), &state) {
        eprintln!("初始化中枢文档失败: {err}");
    }
    state
}

fn orchestrator_docs_dir(state_path: &Path) -> PathBuf {
    state_path
        .parent()
        .unwrap_or_else(|| Path::new(""))
        .join("orchestrator")
}

fn create_docs_dir(docs_dir: &Path) -> Result<(), String> {
    fs::create_dir_all(docs_dir)
        .map_err(|err| format!("创建文档目录 {} 失败: {err}", docs_dir.display()))
}

fn read_doc(path: &Path) -> Result<String, String> {
    fs::read_to_string(path).map_err(|err| format!("读取 {} 失败: {err}", path.display()))
}

fn seed_doc(path: &Path, contents: impl FnOnce() -> String) -> Result<String, String> {
    match fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
    {
        Ok(mut file) => {
            let contents = contents();
            if let Err(err) = file.write_all(contents.as_bytes()) {
                drop(file);
                let _ = fs::remove_file(path);
                return Err(format!("初始化 {} 失败: {err}", path.display()));
            }
            Ok(contents)
        }
        Err(err) if err.kind() == io::ErrorKind::AlreadyExists => read_doc(path),
        Err(err) => Err(format!("初始化 {} 失败: {err}", path.display())),
    }
}

fn memory_markdown(memories: &[MuseMemory]) -> String {
    let mut markdown = "# 记忆\n".to_string();
    for (pinned, heading) in [(true, "置顶记忆"), (false, "记忆日志")] {
        markdown.push_str(&format!("\n## {heading}\n\n"));
        for memory in memories.iter().filter(|memory| memory.pinned == pinned) {
            markdown.push_str(&format!("- [{}] ", memory.tag));
            markdown.push_str(&memory.content.trim().replace('\n', "\n  "));
            markdown.push('\n');
        }
    }
    markdown
}

pub fn sync_memory_md(docs_dir: &Path, memories: &[MuseMemory]) -> Result<(), String> {
    create_docs_dir(docs_dir)?;
    let path = docs_dir.join("MEMORY.md");
    write_atomic(&path, memory_markdown(memories).as_bytes())
        .map_err(|err| format!("同步 {} 失败: {err}", path.display()))
}

pub fn ensure_orchestrator_docs_seeded(
    docs_dir: &Path,
    state: &MuseState,
) -> Result<OrchestratorDocs, String> {
    create_docs_dir(docs_dir)?;
    Ok(OrchestratorDocs {
        soul_md: seed_doc(&docs_dir.join("SOUL.md"), || DEFAULT_SOUL.to_string())?,
        agents_md: seed_doc(&docs_dir.join("AGENTS.md"), || DEFAULT_AGENTS.to_string())?,
        user_md: seed_doc(&docs_dir.join("USER.md"), || DEFAULT_USER.to_string())?,
        memory_md: seed_doc(&docs_dir.join("MEMORY.md"), || {
            memory_markdown(&state.memories)
        })?,
        docs_dir: docs_dir.to_string_lossy().into_owned(),
    })
}

async fn read_orchestrator_docs(state: &AppState) -> Result<OrchestratorDocs, String> {
    // Serialize seeding with document writes and structured memory edits.
    let muse = state.muse_state.write().await;
    ensure_orchestrator_docs_seeded(&orchestrator_docs_dir(&state.muse_state_path), &muse)
}

fn trim_history(state: &mut MuseState) {
    let discard = state.messages.len().saturating_sub(MESSAGE_LIMIT);
    state.messages.drain(..discard);
    if state.missions.len() > MISSION_LIMIT {
        state
            .missions
            .sort_by_key(|mission| std::cmp::Reverse(mission.created_at_ms));
        state.missions.truncate(MISSION_LIMIT);
    }
}

pub fn persist_muse_state(path: &PathBuf, state: &MuseState) -> Result<(), String> {
    let mut snapshot = state.clone();
    trim_history(&mut snapshot);
    let json = serde_json::to_vec_pretty(&snapshot)
        .map_err(|err| format!("序列化 Muse 状态失败: {err}"))?;
    if let Some(parent) = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
    {
        fs::create_dir_all(parent).map_err(|err| format!("创建 Muse 状态目录失败: {err}"))?;
    }
    write_atomic(path, &json).map_err(|err| format!("保存 Muse 状态失败: {err}"))
}

fn write_atomic(path: &Path, contents: &[u8]) -> io::Result<()> {
    let temp = path.with_extension(format!("{}.{}.tmp", std::process::id(), muse_id()));
    let written = fs::write(&temp, contents).and_then(|()| fs::rename(&temp, path));
    if written.is_err() {
        let _ = fs::remove_file(&temp);
    }
    written
}

async fn update_state<T>(
    state: &AppState,
    edit: impl FnOnce(&mut MuseState) -> Result<T, String>,
) -> Result<(MuseState, T), String> {
    let mut current = state.muse_state.write().await;
    let mut next = current.clone();
    let result = edit(&mut next)?;
    let discard = next.messages.len().saturating_sub(MESSAGE_LIMIT);
    next.messages.drain(..discard);
    // Keep work in progress addressable by callbacks even if it ages out of disk history.
    let mut retained = 0;
    next.missions.retain(|mission| {
        retained += 1;
        retained <= MISSION_LIMIT || mission.status == "active"
    });
    if next.memories != current.memories {
        let docs_dir = orchestrator_docs_dir(&state.muse_state_path);
        let path = docs_dir.join("MEMORY.md");
        let previous = match fs::read(&path) {
            Ok(bytes) => Some(bytes),
            Err(err) if err.kind() == io::ErrorKind::NotFound => None,
            Err(err) => return Err(format!("读取 {} 失败: {err}", path.display())),
        };
        sync_memory_md(&docs_dir, &next.memories)?;
        if let Err(err) = persist_muse_state(&state.muse_state_path, &next) {
            let rollback = match previous {
                Some(bytes) => write_atomic(&path, &bytes),
                None => fs::remove_file(&path),
            };
            rollback.map_err(|rollback| format!("{err}，恢复 MEMORY.md 失败: {rollback}"))?;
            return Err(err);
        }
    } else {
        persist_muse_state(&state.muse_state_path, &next)?;
    }
    *current = next.clone();
    Ok((next, result))
}

async fn edit_state(
    state: &AppState,
    edit: impl FnOnce(&mut MuseState) -> Result<(), String>,
) -> Result<MuseState, String> {
    update_state(state, edit)
        .await
        .map(|(snapshot, ())| snapshot)
}

async fn emit_update(app: &AppHandle, state: &AppState) -> MuseState {
    let snapshot = state.muse_state.read().await;
    let _ = app.emit("hub-muse-updated", &*snapshot);
    snapshot.clone()
}

fn reset_step(step: &mut MuseStep) {
    step.status = if step.enabled { "pending" } else { "skipped" }.to_string();
    step.ref_id = None;
    step.result = None;
    step.error = None;
}

pub fn extract_muse_plan(markdown: &str) -> (String, Option<MusePlan>) {
    let mut offset = 0;
    let mut fence = None;
    let mut fallback = None;
    for line in markdown.split_inclusive('\n') {
        let next = offset + line.len();
        let marker = line.trim();
        if let Some((start, body, width, language)) = fence {
            if marker.len() >= width && marker.bytes().all(|byte| byte == b'`') {
                fence = None;
                if matches!(language, "muse-plan" | "json") {
                    if let Some(plan) = parse_plan(&markdown[body..offset]) {
                        if language == "muse-plan" {
                            return (remove_plan_block(markdown, start, next), Some(plan));
                        }
                        fallback.get_or_insert((start, next, plan));
                    }
                }
            }
        } else {
            let width = marker.bytes().take_while(|&byte| byte == b'`').count();
            if width >= 3 && !marker[width..].contains('`') {
                fence = Some((offset, next, width, marker[width..].trim()));
            }
        }
        offset = next;
    }
    match fallback {
        Some((start, end, plan)) => (remove_plan_block(markdown, start, end), Some(plan)),
        None => (markdown.trim().to_string(), None),
    }
}

fn parse_plan(body: &str) -> Option<MusePlan> {
    let value: Value = serde_json::from_str(body).ok()?;
    let steps = value.get("steps")?.as_array()?;
    let mut plan = MusePlan {
        summary: value["summary"].as_str().unwrap_or_default().to_string(),
        ..MusePlan::default()
    };
    for raw in steps {
        let step = raw.as_object()?;
        let text = |key: &str| step.get(key).and_then(Value::as_str).unwrap_or_default();
        let kind = match text("kind").trim().to_ascii_lowercase().as_str() {
            "aria2" => "aria2",
            "schedule" => "schedule",
            "memory" => "memory",
            _ => "agent",
        };
        plan.steps.push(MuseStep {
            id: muse_id(),
            title: text("title").to_string(),
            kind: kind.to_string(),
            target: text("target").to_string(),
            payload: text("payload").to_string(),
            interval_minutes: step.get("interval_minutes").and_then(Value::as_u64),
            ..MuseStep::default()
        });
    }
    Some(plan)
}

fn remove_plan_block(markdown: &str, start: usize, end: usize) -> String {
    let before = markdown[..start].trim();
    let after = markdown[end..].trim();
    match (before.is_empty(), after.is_empty()) {
        (true, _) => after.to_string(),
        (_, true) => before.to_string(),
        _ => format!("{before}\n\n{after}"),
    }
}

pub fn build_muse_brain_prompt(
    user_msg: &str,
    state: &MuseState,
    docs: &OrchestratorDocs,
    live_context: &str,
) -> String {
    brain_prompt(user_msg, state, docs, live_context, "")
}

fn excerpt(text: &str, limit: usize) -> &str {
    match text.char_indices().nth(limit) {
        Some((end, _)) => &text[..end],
        None => text,
    }
}

fn chief_system_prompt(state: &MuseState, docs: &OrchestratorDocs, live_context: &str) -> String {
    let chief_name = &state.chief_name;
    let memories = &state.memories;
    let mut recent: Vec<_> = memories.iter().filter(|memory| !memory.pinned).collect();
    recent.sort_by_key(|memory| std::cmp::Reverse(memory.created_at_ms));
    let memory_text = memories
        .iter()
        .filter(|memory| memory.pinned)
        .chain(recent.into_iter().take(10))
        .map(|memory| format!("[{}] {}", memory.tag, memory.content))
        .collect::<Vec<_>>()
        .join("\n");

    format!(
        r#"你是 {chief_name}，用户的个人 AI 总协调员。用简洁的中文回复。
普通聊天或提问直接回答，无需计划。仅当用户明确要求拆解任务或安排执行时，才在说明后附上一个 `muse-plan` JSON 代码块。计划可包含编码、研究、aria2 下载、定时任务与记忆操作。
本轮只拟定草案。用户审阅、编辑并点击「确认派发」后才执行。回复时不要自行使用工具或启动任务。下列记忆与实时状态只作为上下文。

```muse-plan
{{"summary":"简述本轮调度方案","steps":[{{"title":"任务标题","kind":"agent|aria2|schedule|memory","target":"codex|antigravity|pi|custom:omp 或下载 URL 或标签","payload":"详细可执行指令 / aria2 备注 / 记忆内容","interval_minutes":60}}]}}
```
每一步只选一种 kind。schedule 的 target 是 Agent，interval_minutes 用于周期任务。

SOUL.md
{soul}

AGENTS.md
{agents}

USER.md
{user}

长期记忆
{memory_text}

实时状态（活跃 Agent、Magpie / agy 配额、aria2 速度和目录）
{live_context}"#,
        soul = excerpt(&docs.soul_md, 2000),
        agents = excerpt(&docs.agents_md, 2000),
        user = excerpt(&docs.user_md, 2000),
    )
}

fn brain_prompt(
    user_msg: &str,
    state: &MuseState,
    docs: &OrchestratorDocs,
    live_context: &str,
    history: &str,
) -> String {
    let sys = chief_system_prompt(state, docs, live_context);
    if history.is_empty() {
        format!("{sys}\n\n当前用户消息\n{user_msg}")
    } else {
        format!("{sys}\n\n最近对话\n{history}\n\n当前用户消息\n{user_msg}")
    }
}

fn agent_name(name: &str) -> String {
    let name = name.trim();
    match name.to_ascii_lowercase().as_str() {
        "codex" | "codex-cli" | "openai codex" => "codex".to_string(),
        "antigravity" | "agy" | "google antigravity" => "antigravity".to_string(),
        "pi" | "pi-agent" | "pi coding agent" => "pi".to_string(),
        "omp" | "custom:omp" | "oh-my-pi" | "oh my pi" => "custom:omp".to_string(),
        _ => name.to_string(),
    }
}

fn target_agent(target: &str, brain_agent: &str) -> String {
    if target.trim().is_empty() {
        agent_name(brain_agent)
    } else {
        agent_name(target)
    }
}

#[derive(Clone)]
enum PromptEvents {
    Brain(AppHandle),
    Swarm {
        chain: SwarmChain,
        agent_type: Option<String>,
        sender_name: String,
    },
}

impl PromptEvents {
    async fn is_active(&self) -> bool {
        match self {
            Self::Brain(_) => true,
            Self::Swarm {
                chain, agent_type, ..
            } => {
                let state = chain.app.state::<AppState>();
                let muse = state.muse_state.read().await;
                chain.is_active(&muse, agent_type.as_deref())
            }
        }
    }

    async fn emit_delta(&self, delta: &str, accumulated: &str) {
        match self {
            Self::Brain(app) => {
                let _ = app.emit(
                    "muse-brain-delta",
                    json!({ "delta": delta, "accumulated": accumulated }),
                );
            }
            Self::Swarm {
                chain,
                agent_type,
                sender_name,
            } => {
                let state = chain.app.state::<AppState>();
                let muse = state.muse_state.read().await;
                if chain.is_active(&muse, agent_type.as_deref()) {
                    let _ = chain.app.emit(
                        "swarm-delta",
                        json!({
                            "room_id": chain.room_id,
                            "agent_type": agent_type.as_deref().unwrap_or("chief"),
                            "sender_name": sender_name,
                            "accumulated": accumulated,
                        }),
                    );
                }
            }
        }
    }
}

// The panel generates stable keys for locking. Only Pi accepts an arbitrary
// caller-specified session ID. Other adapters need the native ID from a reply.
fn resume_session<'a>(agent: &str, key: Option<&'a str>) -> Option<&'a str> {
    key.map(str::trim).filter(|id| {
        !id.is_empty() && (agent.eq_ignore_ascii_case("pi")
            || !["swarm-", "muse-", "sched-", "hub-"].iter().any(|prefix| id.starts_with(prefix)))
    })
}

/// Run one agent turn via herdr `machine.exec` and surface the reply.
///
/// Model and thinking level ride the command line of every turn, so a picker
/// change is effective on the next message. Structured replies come from
/// `pi --mode json`; text-mode agents return their stdout.
#[allow(clippy::too_many_arguments)]
async fn agent_turn_reply(
    state: &AppState,
    agent: &str,
    cwd: Option<&str>,
    agent_session_id: Option<&str>,
    model: Option<&str>,
    thinking: Option<&str>,
    ephemeral: bool,
    prompt: &str,
    timeout_secs: u64,
    events: Option<PromptEvents>,
) -> Result<super::herdr::AgentTurnResult, String> {
    if prompt.trim().is_empty() {
        return Err("Agent 指令不能为空".to_string());
    }
    if let Some(events) = &events {
        if !events.is_active().await {
            return Err("Swarm 回复请求已取消".to_string());
        }
    }
    let _turn = keyed_lock(&PROMPT_LOCKS, format!("agent/{}", agent_session_id.unwrap_or(agent)))
        .await
        .lock_owned()
        .await;

    let result = super::herdr::agent_turn(
        state,
        agent,
        cwd,
        resume_session(agent, agent_session_id),
        model,
        thinking,
        ephemeral,
        prompt,
        timeout_secs,
        Some(&state.subagent_ext_path),
    )
    .await;

    match result {
        Ok(mut turn) => {
            if let Some(events) = &events {
                if events.is_active().await {
                    events.emit_delta(&turn.reply, &turn.reply).await;
                }
            }
            turn.reply = turn.reply.trim().to_string();
            Ok(turn)
        }
        Err(err) => Err(err),
    }
}

async fn keyed_lock(
    locks: &Mutex<HashMap<String, Weak<Mutex<()>>>>,
    key: String,
) -> Arc<Mutex<()>> {
    let mut locks = locks.lock().await;
    locks.retain(|_, lock| lock.strong_count() != 0);
    let entry = locks.entry(key).or_default();
    entry.upgrade().unwrap_or_else(|| {
        let lock = Arc::new(Mutex::new(()));
        *entry = Arc::downgrade(&lock);
        lock
    })
}

async fn resolve_magpie_model(
    http: &reqwest::Client,
    cfg: &HubConfig,
    preferred: &str,
) -> Result<String, String> {
    let trimmed = preferred.trim();
    if !trimmed.is_empty() {
        return Ok(trimmed.to_string());
    }
    let clean_base = cfg.magpie_url.trim().trim_end_matches('/');
    if clean_base.is_empty() {
        return Err("Magpie 服务地址不能为空".to_string());
    }
    let url = format!("{clean_base}/v1/models");
    let token = (!cfg.magpie_token.trim().is_empty()).then_some(cfg.magpie_token.as_str());
    let payload = get_magpie_json(http, &url, token).await?;
    normalize_models_payload(&payload)
        .into_iter()
        .next()
        .map(|m| m.id)
        .ok_or_else(|| "Magpie 暂无可用模型，请先检查 Magpie 供应商连接".to_string())
}

async fn stream_magpie_chat(
    http: &reqwest::Client,
    cfg: &HubConfig,
    preferred_model: &str,
    reasoning_effort: Option<&str>,
    messages: Vec<Value>,
    timeout_secs: u64,
    events: Option<PromptEvents>,
) -> Result<String, String> {
    let clean_base = cfg.magpie_url.trim().trim_end_matches('/');
    if clean_base.is_empty() {
        return Err("Magpie 服务地址不能为空".to_string());
    }
    let model = resolve_magpie_model(http, cfg, preferred_model).await?;
    let url = format!("{clean_base}/v1/chat/completions");
    let mut payload = serde_json::Map::new();
    payload.insert("model".to_string(), json!(model));
    payload.insert("messages".to_string(), json!(messages));
    payload.insert("stream".to_string(), json!(true));
    if let Some(effort) = reasoning_effort.map(str::trim).filter(|s| !s.is_empty()) {
        payload.insert("reasoning_effort".to_string(), json!(effort));
    }
    let mut req = http
        .post(&url)
        .timeout(Duration::from_secs(timeout_secs))
        .json(&Value::Object(payload));
    if !cfg.magpie_token.trim().is_empty() {
        req = req.bearer_auth(cfg.magpie_token.trim());
    }
    let mut resp = req
        .send()
        .await
        .map_err(|err| format!("连接 Magpie 模型接口失败: {err}"))?;
    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        let err_msg = serde_json::from_str::<Value>(&body)
            .ok()
            .and_then(|v| v["error"]["message"].as_str().map(str::to_string))
            .unwrap_or(body);
        return Err(format!("Magpie HTTP {status}: {err_msg}"));
    }

    let mut raw_buf = Vec::<u8>::new();
    let mut line_buf = String::new();
    let mut accumulated = String::new();

    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|err| format!("读取 Magpie 流失败: {err}"))?
    {
        raw_buf.extend_from_slice(&chunk);
        let text = String::from_utf8_lossy(&chunk);
        line_buf.push_str(&text);
        while let Some(pos) = line_buf.find('\n') {
            let line = line_buf[..pos].trim().to_string();
            line_buf.drain(..=pos);
            let Some(payload) = line.strip_prefix("data:").map(str::trim) else {
                continue;
            };
            if payload.is_empty() || payload == "[DONE]" {
                continue;
            }
            if let Ok(parsed) = serde_json::from_str::<Value>(payload) {
                let delta = parsed["choices"][0]["delta"]["content"]
                    .as_str()
                    .or_else(|| parsed["choices"][0]["message"]["content"].as_str())
                    .unwrap_or("");
                if !delta.is_empty() {
                    accumulated.push_str(delta);
                    if let Some(ev) = &events {
                        if ev.is_active().await {
                            ev.emit_delta(delta, &accumulated).await;
                        }
                    }
                }
            }
        }
    }

    if accumulated.trim().is_empty() {
        if let Ok(parsed) = serde_json::from_slice::<Value>(&raw_buf) {
            if let Some(txt) = parsed["choices"][0]["message"]["content"].as_str() {
                accumulated = txt.to_string();
            }
        }
    }
    Ok(accumulated)
}

async fn add_download(
    http: &reqwest::Client,
    cfg: &HubConfig,
    url: &str,
) -> Result<String, String> {
    let url = url.trim();
    if url.is_empty() {
        return Err("下载链接不能为空".to_string());
    }
    let mut options = serde_json::Map::new();
    if !cfg.aria2_download_dir.trim().is_empty() {
        options.insert("dir".to_string(), json!(cfg.aria2_download_dir.trim()));
    }
    if cfg.aria2_split > 0 {
        let split = cfg.aria2_split.min(64).to_string();
        options.insert("split".to_string(), json!(split));
        options.insert("max-connection-per-server".to_string(), json!(split));
    }
    let mut args = vec![json!([url])];
    if !options.is_empty() {
        args.push(Value::Object(options));
    }
    let params = Value::Array(build_rpc_params(&cfg.aria2_secret, args));
    let result = send_jsonrpc(http, &cfg.aria2_rpc_url, "aria2.addUri", params).await?;
    result
        .as_str()
        .filter(|gid| !gid.is_empty())
        .map(str::to_string)
        .ok_or_else(|| "aria2 未返回下载任务 ID".to_string())
}

#[tauri::command]
pub async fn muse_load_state(state: State<'_, AppState>) -> Result<MuseState, String> {
    Ok(state.muse_state.read().await.clone())
}

#[tauri::command]
pub async fn muse_update_profile(
    state: State<'_, AppState>,
    name: String,
    avatar: Option<String>,
) -> Result<MuseState, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("中枢名称不能为空".to_string());
    }
    edit_state(&state, |muse| {
        muse.chief_name = name.to_string();
        if let Some(avatar) = avatar {
            muse.chief_avatar = avatar.trim().to_string();
        }
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn muse_read_docs(state: State<'_, AppState>) -> Result<OrchestratorDocs, String> {
    read_orchestrator_docs(&state).await
}

#[tauri::command]
pub async fn muse_write_doc(
    state: State<'_, AppState>,
    doc_name: String,
    content: String,
) -> Result<OrchestratorDocs, String> {
    if !matches!(
        doc_name.as_str(),
        "SOUL.md" | "AGENTS.md" | "USER.md" | "MEMORY.md"
    ) {
        return Err("未知的中枢文档".to_string());
    }
    let muse = state.muse_state.write().await;
    let docs_dir = orchestrator_docs_dir(&state.muse_state_path);
    create_docs_dir(&docs_dir)?;
    let path = docs_dir.join(doc_name);
    write_atomic(&path, content.as_bytes())
        .map_err(|err| format!("保存 {} 失败: {err}", path.display()))?;
    ensure_orchestrator_docs_seeded(&docs_dir, &muse)
}

#[tauri::command]
pub async fn muse_set_brain(
    state: State<'_, AppState>,
    brain_model: Option<String>,
    brain_reasoning_effort: Option<String>,
    brain_agent: Option<String>,
    brain_terminal_id: Option<String>,
) -> Result<MuseState, String> {
    edit_state(&state, |muse| {
        if let Some(model) = brain_model {
            let trimmed = model.trim();
            if !trimmed.is_empty() {
                muse.brain_model = trimmed.to_string();
            }
        }
        if let Some(effort) = brain_reasoning_effort {
            let trimmed = effort.trim();
            muse.brain_reasoning_effort = (!trimmed.is_empty()).then(|| trimmed.to_string());
        }
        if let Some(agent) = brain_agent {
            muse.brain_agent = target_agent(&agent, "antigravity");
        }
        if let Some(cid) = brain_terminal_id {
            let t = cid.trim();
            muse.brain_terminal_id = (!t.is_empty()).then(|| t.to_string());
        }
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn muse_clear_chat(state: State<'_, AppState>) -> Result<MuseState, String> {
    edit_state(&state, |muse| {
        muse.messages.clear();
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn muse_ask_brain(
    app: AppHandle,
    state: State<'_, AppState>,
    message: String,
    live_context: Option<String>,
) -> Result<Value, String> {
    let message = message.trim();
    if message.is_empty() {
        return Err("消息不能为空".to_string());
    }
    let user = MuseMessage {
        id: muse_id(),
        role: "user".to_string(),
        content: message.to_string(),
        timestamp_ms: now_ms(),
        ..MuseMessage::default()
    };
    let (snapshot, history_msgs) = update_state(&state, |muse| {
        let history_msgs = muse
            .messages
            .iter()
            .rev()
            .filter(|previous| matches!(previous.role.as_str(), "user" | "muse"))
            .take(6)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .map(|previous| {
                let role = if previous.role == "user" {
                    "user"
                } else {
                    "assistant"
                };
                json!({ "role": role, "content": previous.content })
            })
            .collect::<Vec<_>>();
        muse.messages.push(user.clone());
        Ok(history_msgs)
    })
    .await?;

    let docs = read_orchestrator_docs(&state).await?;
    let cfg = state.config.read().await.clone();
    let live_context = live_context.as_deref().unwrap_or_default();
    let system_prompt = chief_system_prompt(&snapshot, &docs, live_context);

    let mut api_messages = Vec::with_capacity(history_msgs.len() + 2);
    api_messages.push(json!({ "role": "system", "content": system_prompt }));
    api_messages.extend(history_msgs);
    api_messages.push(json!({ "role": "user", "content": message }));

    let raw_reply = stream_magpie_chat(
        &state.http,
        &cfg,
        &snapshot.brain_model,
        snapshot.brain_reasoning_effort.as_deref(),
        api_messages,
        180,
        Some(PromptEvents::Brain(app.clone())),
    )
    .await?;

    if raw_reply.trim().is_empty() {
        return Err("Magpie 未返回有效回复正文".to_string());
    }

    let (content, plan) = extract_muse_plan(&raw_reply);
    let reply = MuseMessage {
        id: muse_id(),
        role: "muse".to_string(),
        content,
        plan,
        timestamp_ms: now_ms(),
        ..MuseMessage::default()
    };
    edit_state(&state, |muse| {
        if !muse.messages.iter().any(|entry| entry.id == user.id) {
            return Err("对话已清空".to_string());
        }
        muse.messages.push(reply.clone());
        Ok(())
    })
    .await?;
    let updated = emit_update(&app, &state).await;
    Ok(json!({ "state": updated, "message": reply }))
}

pub fn parse_swarm_mentions(text: &str, members: &[SwarmMember]) -> Vec<String> {
    let mention_char = |ch: char| ch.is_alphanumeric() || matches!(ch, '_' | '-');
    let mut mentions = Vec::new();
    let mut seen = HashSet::new();
    let names: Vec<_> = members
        .iter()
        .map(|member| member.display_name.to_lowercase())
        .collect();
    for after_at in text.split('@').skip(1) {
        let after_at = after_at.to_lowercase();
        let tail = after_at.strip_prefix("custom:").unwrap_or(&after_at);
        let tail_end = tail.find(|ch| !mention_char(ch)).unwrap_or(tail.len());
        let token = &after_at[..after_at.len() - tail.len() + tail_end];
        let all = matches!(token, "all" | "全体");
        let display_name = names
            .iter()
            .filter(|name| {
                !name.is_empty()
                    && after_at
                        .strip_prefix(name.as_str())
                        .is_some_and(|rest| !rest.starts_with(mention_char))
            })
            .max_by_key(|name| name.len());
        let token = display_name
            .filter(|name| name.len() > token.len())
            .map_or(token, String::as_str);
        for (member, name) in members.iter().zip(&names) {
            let key = member.agent_type.to_lowercase();
            let is_alias = match token {
                "codex" => key.contains("codex"),
                "antigravity" | "agy" => key.contains("antigravity") || key.contains("agy"),
                "pi" => key == "pi",
                "omp" | "custom:omp" => key.contains("omp"),
                _ => false,
            };
            if (all || is_alias || (!token.is_empty() && token == name)) && seen.insert(key) {
                mentions.push(member.agent_type.clone());
            }
        }
    }
    mentions
}

fn new_swarm_member(
    agent_type: &str,
    role: Option<&str>,
    model: Option<&str>,
) -> Result<SwarmMember, String> {
    let agent_type = agent_name(agent_type);
    if agent_type.is_empty() {
        return Err("成员类型不能为空".to_string());
    }
    let (display_name, default_role) = match agent_type.as_str() {
        "codex" => ("Codex", "后端、逻辑与测试"),
        "antigravity" => ("Antigravity", "前端、全栈与系统分析"),
        "pi" => ("Pi", "快速编码与脚本"),
        "custom:omp" => ("OMP", "轻量定制 Agent"),
        _ => (agent_type.as_str(), "群聊协作"),
    };
    Ok(SwarmMember {
        display_name: display_name.to_string(),
        role: role
            .map(str::trim)
            .filter(|role| !role.is_empty())
            .unwrap_or(default_role)
            .to_string(),
        model: model
            .map(str::trim)
            .filter(|m| !m.is_empty())
            .map(str::to_string),
        agent_type,
        ..SwarmMember::default()
    })
}

fn swarm_room_mut<'a>(muse: &'a mut MuseState, id: &str) -> Result<&'a mut SwarmRoom, String> {
    muse.swarm_rooms
        .iter_mut()
        .find(|room| room.id == id)
        .ok_or_else(|| "找不到 Swarm 群聊".to_string())
}

async fn edit_swarm_room(
    state: &AppState,
    id: &str,
    edit: impl FnOnce(&mut SwarmRoom) -> Result<(), String>,
) -> Result<MuseState, String> {
    edit_state(state, |muse| {
        let room = swarm_room_mut(muse, id)?;
        hive::require_regular(room)?;
        edit(room)?;
        room.updated_at_ms = now_ms();
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn swarm_create_room(
    state: State<'_, AppState>,
    title: String,
    members: Vec<String>,
    member_models: Option<HashMap<String, String>>,
    project_dir: Option<String>,
) -> Result<MuseState, String> {
    let title = title.trim();
    if title.is_empty() {
        return Err("群聊名称不能为空".to_string());
    }
    let project_dir = project_dir.unwrap_or_default().trim().to_string();
    let models_map = member_models.unwrap_or_default();
    let mut seen = HashSet::new();
    let members = members
        .iter()
        .map(|key| {
            let norm = agent_name(key);
            let model = models_map
                .get(key)
                .or_else(|| models_map.get(&norm))
                .map(String::as_str);
            new_swarm_member(key, None, model)
        })
        .collect::<Result<Vec<_>, _>>()?
        .into_iter()
        .filter(|member| seen.insert(member.agent_type.to_lowercase()))
        .collect();
    let now = now_ms();
    edit_state(&state, |muse| {
        muse.swarm_rooms.insert(
            0,
            SwarmRoom {
                id: muse_id(),
                title: title.to_string(),
                project_dir,
                members,
                created_at_ms: now,
                updated_at_ms: now,
                ..SwarmRoom::default()
            },
        );
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn swarm_delete_room(
    state: State<'_, AppState>,
    room_id: String,
) -> Result<MuseState, String> {
    edit_state(&state, |muse| {
        if muse.swarm_rooms.iter().any(|r| r.id == room_id && hive::busy(r)) {
            return Err("蜂巢正在运行，暂不能删除".into());
        }
        muse.swarm_rooms.retain(|room| room.id != room_id);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn swarm_add_member(
    state: State<'_, AppState>,
    room_id: String,
    agent_type: String,
    role: Option<String>,
    model: Option<String>,
) -> Result<MuseState, String> {
    let member = new_swarm_member(&agent_type, role.as_deref(), model.as_deref())?;
    edit_swarm_room(&state, &room_id, |room| {
        if room
            .members
            .iter()
            .any(|existing| existing.agent_type.eq_ignore_ascii_case(&member.agent_type))
        {
            return Err("该成员已在群聊中".to_string());
        }
        room.members.push(member);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn swarm_remove_member(
    state: State<'_, AppState>,
    room_id: String,
    agent_type: String,
) -> Result<MuseState, String> {
    let agent_type = agent_name(&agent_type);
    edit_swarm_room(&state, &room_id, |room| {
        room.members
            .retain(|member| !member.agent_type.eq_ignore_ascii_case(&agent_type));
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn swarm_set_member_model(
    state: State<'_, AppState>,
    room_id: String,
    agent_type: String,
    model: Option<String>,
) -> Result<MuseState, String> {
    let agent_type = agent_name(&agent_type);
    let clean_model = model
        .map(|m| m.trim().to_string())
        .filter(|m| !m.is_empty());
    edit_swarm_room(&state, &room_id, |room| {
        let member = swarm_member_mut(room, &agent_type)?;
        member.model = clean_model;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn swarm_set_member_reasoning(
    state: State<'_, AppState>,
    room_id: String,
    agent_type: String,
    reasoning_effort: Option<String>,
) -> Result<MuseState, String> {
    let agent_type = agent_name(&agent_type);
    let clean_effort = reasoning_effort
        .map(|e| e.trim().to_string())
        .filter(|e| !e.is_empty());
    edit_swarm_room(&state, &room_id, |room| {
        let member = swarm_member_mut(room, &agent_type)?;
        member.reasoning_effort = clean_effort;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn swarm_toggle_relay(
    state: State<'_, AppState>,
    room_id: String,
    enabled: bool,
) -> Result<MuseState, String> {
    edit_swarm_room(&state, &room_id, |room| {
        room.relay_enabled = enabled;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn swarm_set_project_dir(
    state: State<'_, AppState>,
    room_id: String,
    project_dir: String,
) -> Result<MuseState, String> {
    let clean_dir = project_dir.trim().to_string();
    edit_swarm_room(&state, &room_id, |room| {
        room.project_dir = clean_dir;
        for member in &mut room.members {
            member.agent_session_id = None;
        }
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn swarm_set_goal(
    state: State<'_, AppState>,
    room_id: String,
    goal: String,
) -> Result<MuseState, String> {
    let clean_goal = goal.trim().to_string();
    edit_swarm_room(&state, &room_id, |room| {
        room.goal = clean_goal;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn swarm_clear_room(
    state: State<'_, AppState>,
    room_id: String,
) -> Result<MuseState, String> {
    edit_swarm_room(&state, &room_id, |room| {
        room.messages.clear();
        for member in &mut room.members {
            member.agent_session_id = None;
            if member.status == "working" {
                member.status = "waiting".to_string();
            }
        }
        Ok(())
    })
    .await
}

fn swarm_member_mut<'a>(
    room: &'a mut SwarmRoom,
    agent_type: &str,
) -> Result<&'a mut SwarmMember, String> {
    room.members
        .iter_mut()
        .find(|member| member.agent_type.eq_ignore_ascii_case(agent_type))
        .ok_or_else(|| format!("Swarm 群聊中找不到成员 {agent_type}"))
}

fn swarm_prompt(
    room: &SwarmRoom,
    trigger: &SwarmMessage,
    speaker: &str,
    role: &str,
    live_context: &str,
    proactive_ping: bool,
) -> String {
    let roster = room
        .members
        .iter()
        .map(|member| {
            let model_note = member
                .model
                .as_deref()
                .map(|m| format!(" · 模型 `{m}`"))
                .unwrap_or_default();
            format!(
                "- {} (@{})：{}{}",
                member.display_name, member.agent_type, member.role, model_note
            )
        })
        .collect::<Vec<_>>()
        .join("\n");
    let recent = &room.messages[room.messages.len().saturating_sub(12)..];
    let board = recent
        .iter()
        .map(|message| {
            format!(
                "{}：{}",
                message.sender_name,
                excerpt(&message.content, 2000)
            )
        })
        .collect::<Vec<_>>()
        .join("\n");
    let ping = if proactive_ping {
        "\n这是主动发言请求。请查看最新群聊看板上下文，主动贡献一条简洁进度、见解或具体下一步。\n"
    } else {
        ""
    };
    let dir_note = if room.project_dir.trim().is_empty() {
        "未指定（使用默认工作区）".to_string()
    } else {
        room.project_dir.trim().to_string()
    };
    format!(
        "你是 {speaker}，负责{role}。你在 Swarm 多 Agent 群聊「{}」中协同工作。各 Agent 拥有独立对话上下文，成员间仅共享项目文件夹（{}）与群内消息板。用简洁中文回复；如需其他群成员接力，请在回复中使用 `@codex` / `@antigravity` / `@pi` / `@omp` 点名。\n\n群聊成员与模型配置\n{roster}\n\n最近看板消息\n{board}\n\n实时上下文\n{live_context}\n{ping}\n请回应触发本轮的看板消息\n{}：{}",
        room.title,
        dir_note,
        trigger.sender_name,
        trigger.content,
    )
}

#[derive(Clone)]
struct SwarmChain {
    app: AppHandle,
    room_id: String,
    anchor_id: String,
    trigger_id: String,
    live_context: String,
}

struct SwarmRelay {
    trigger_id: String,
    targets: Vec<String>,
}

impl SwarmChain {
    fn room<'a>(&self, muse: &'a MuseState) -> Option<&'a SwarmRoom> {
        muse.swarm_rooms.iter().find(|room| {
            room.id == self.room_id
                && room
                    .messages
                    .iter()
                    .any(|message| message.id == self.anchor_id)
        })
    }

    fn is_active(&self, muse: &MuseState, agent_type: Option<&str>) -> bool {
        self.room(muse).is_some_and(|room| {
            agent_type.is_none_or(|key| {
                room.members.iter().any(|member| {
                    member.agent_type.eq_ignore_ascii_case(key) && member.status == "working"
                })
            })
        })
    }

    async fn responder_lock(room_id: &str, agent_type: Option<&str>) -> Arc<Mutex<()>> {
        let responder = agent_type.map_or_else(
            || "chief".to_string(),
            |key| format!("agent/{}", key.to_lowercase()),
        );
        keyed_lock(&SWARM_LOCKS, format!("{room_id}/{responder}")).await
    }

    async fn respond(
        &self,
        agent_type: Option<String>,
        hop: u8,
    ) -> Result<Option<SwarmRelay>, String> {
        let _turn = Self::responder_lock(&self.room_id, agent_type.as_deref())
            .await
            .lock_owned()
            .await;
        let state = self.app.state::<AppState>();
        let (snapshot, claimed) = update_state(&state, |muse| {
            let Some(room) = self.room(muse) else {
                return Ok(false);
            };
            if hop > 0 && !room.relay_enabled {
                return Ok(false);
            }
            if let Some(key) = &agent_type {
                let room = swarm_room_mut(muse, &self.room_id)?;
                let Ok(member) = swarm_member_mut(room, key) else {
                    return Ok(false);
                };
                member.status = "working".to_string();
            }
            Ok(true)
        })
        .await?;
        if !claimed {
            return Ok(None);
        }
        emit_update(&self.app, &state).await;
        self.reply(&snapshot, agent_type, hop, false).await
    }

    async fn reply(
        &self,
        snapshot: &MuseState,
        agent_type: Option<String>,
        hop: u8,
        proactive_ping: bool,
    ) -> Result<Option<SwarmRelay>, String> {
        let Some(room) = self.room(snapshot) else {
            return Ok(None);
        };
        let Some(trigger) = room
            .messages
            .iter()
            .find(|message| message.id == self.trigger_id)
        else {
            return Ok(None);
        };
        let member = agent_type.as_deref().and_then(|key| {
            room.members
                .iter()
                .find(|member| member.agent_type.eq_ignore_ascii_case(key))
        });
        let state = self.app.state::<AppState>();
        let (reply, bound_session_id): (Result<String, String>, Option<String>) =
            if let Some(member) = member {
                let mut used_session: Option<String> = None;
                let res = async {
                    let working_dir = (!room.project_dir.trim().is_empty())
                        .then_some(room.project_dir.trim());
                    let agent_session_id = agent_turn_session_id_for_room(&self.room_id, &member.agent_type);
                    let session = member.agent_session_id.as_deref().unwrap_or(&agent_session_id);
                    let prompt = swarm_prompt(
                        room,
                        trigger,
                        &member.display_name,
                        &member.role,
                        &self.live_context,
                        proactive_ping,
                    );
                    let events = PromptEvents::Swarm {
                        chain: self.clone(),
                        agent_type: agent_type.clone(),
                        sender_name: member.display_name.clone(),
                    };
                    let reply = agent_turn_reply(
                        &state,
                        &member.agent_type,
                        working_dir,
                        Some(session),
                        member.model.as_deref(),
                        member.reasoning_effort.as_deref(),
                        false,
                        &prompt,
                        AGENT_TURN_TIMEOUT_SECS,
                        Some(events),
                    )
                    .await?;
                    if reply.reply.is_empty() {
                        return Err("Agent 未返回回复正文".to_string());
                    }
                    used_session = reply.agent_session_id;
                    Ok(reply.reply)
                }
                .await;
                (res, used_session)
            } else {
                let res = async {
                    let cfg = state.config.read().await.clone();
                    let prompt = swarm_prompt(
                        room,
                        trigger,
                        &snapshot.chief_name,
                        "群聊协调（可直接 @ 成员分工）",
                        &self.live_context,
                        proactive_ping,
                    );
                    let events = PromptEvents::Swarm {
                        chain: self.clone(),
                        agent_type: agent_type.clone(),
                        sender_name: snapshot.chief_name.clone(),
                    };
                    let reply = stream_magpie_chat(
                        &state.http,
                        &cfg,
                        &snapshot.brain_model,
                        snapshot.brain_reasoning_effort.as_deref(),
                        vec![json!({ "role": "user", "content": prompt })],
                        180,
                        Some(events),
                    )
                    .await?;
                    let content = reply.trim();
                    if content.is_empty() {
                        return Err("Magpie 未返回协调回复正文".to_string());
                    }
                    Ok(content.to_string())
                }
                .await;
                (res, None)
            };

        let sender_type = if member.is_some() { "agent" } else { "chief" };
        let sender_name = member
            .map(|m| m.display_name.as_str())
            .unwrap_or(snapshot.chief_name.as_str());

        let (_, relays) = update_state(&state, |muse| {
            if !self.is_active(muse, agent_type.as_deref()) {
                return Ok(None);
            }
            let room = swarm_room_mut(muse, &self.room_id)?;
            if let Some(key) = &agent_type {
                let m = swarm_member_mut(room, key)?;
                m.status = "waiting".to_string();
                if let Some(cid) = &bound_session_id {
                    m.agent_session_id = Some(cid.clone());
                }
            }
            let (message, relays) = match reply {
                Ok(content) => {
                    let mentions = parse_swarm_mentions(&content, &room.members);
                    let relays = if room.relay_enabled && hop < SWARM_MAX_HOP {
                        mentions.clone()
                    } else {
                        Vec::new()
                    };
                    (
                        SwarmMessage {
                            sender_type: sender_type.to_string(),
                            sender_name: sender_name.to_string(),
                            agent_type,
                            content,
                            mentions,
                            ..SwarmMessage::default()
                        },
                        relays,
                    )
                }
                Err(err) => (
                    SwarmMessage {
                        sender_name: "系统".to_string(),
                        content: format!("{sender_name} 回复失败：{err}"),
                        ..SwarmMessage::default()
                    },
                    Vec::new(),
                ),
            };
            let now = now_ms();
            let id = muse_id();
            let relay = (!relays.is_empty()).then(|| SwarmRelay {
                trigger_id: id.clone(),
                targets: relays,
            });
            room.messages.push(SwarmMessage {
                id,
                proactive: proactive_ping || hop > 0,
                timestamp_ms: now,
                ..message
            });
            room.updated_at_ms = now;
            Ok(relay)
        })
        .await?;
        emit_update(&self.app, &state).await;
        Ok(relays)
    }

    fn spawn_responder(
        &self,
        pending: &mut JoinSet<(u8, Result<Option<SwarmRelay>, String>)>,
        target: Option<String>,
        hop: u8,
    ) {
        let chain = self.clone();
        pending.spawn(async move { (hop, chain.respond(target, hop).await) });
    }

    async fn run(self, targets: Vec<Option<String>>, first_hop: u8, mut visited: HashSet<String>) {
        let mut pending = JoinSet::new();
        for target in targets {
            if target
                .as_ref()
                .is_none_or(|key| visited.insert(key.to_lowercase()))
            {
                self.spawn_responder(&mut pending, target, first_hop);
            }
        }
        while let Some(result) = pending.join_next().await {
            match result {
                Ok((hop, Ok(Some(relay)))) => {
                    let chain = Self {
                        trigger_id: relay.trigger_id,
                        ..self.clone()
                    };
                    for target in relay.targets {
                        if visited.insert(target.to_lowercase()) {
                            chain.spawn_responder(&mut pending, Some(target), hop + 1);
                        }
                    }
                }
                Ok((_, Ok(None))) => {}
                Ok((_, Err(err))) => eprintln!("保存 Swarm 回复失败: {err}"),
                Err(err) => eprintln!("Swarm 回复任务异常: {err}"),
            }
        }
    }
}

#[tauri::command]
pub async fn swarm_post_message(
    app: AppHandle,
    state: State<'_, AppState>,
    room_id: String,
    content: String,
    live_context: Option<String>,
) -> Result<MuseState, String> {
    let content = content.trim();
    if content.is_empty() {
        return Err("消息不能为空".to_string());
    }
    let anchor_id = muse_id();
    let (snapshot, targets) = update_state(&state, |muse| {
        let room = swarm_room_mut(muse, &room_id)?;
        hive::require_regular(room)?;
        let mentions = parse_swarm_mentions(content, &room.members);
        let targets = if mentions.is_empty() {
            vec![None]
        } else {
            mentions.iter().cloned().map(Some).collect()
        };
        let now = now_ms();
        room.messages.push(SwarmMessage {
            id: anchor_id.clone(),
            sender_type: "user".to_string(),
            sender_name: "用户".to_string(),
            content: content.to_string(),
            mentions,
            timestamp_ms: now,
            ..SwarmMessage::default()
        });
        room.updated_at_ms = now;
        Ok(targets)
    })
    .await?;
    emit_update(&app, &state).await;
    let chain = SwarmChain {
        app,
        room_id,
        trigger_id: anchor_id.clone(),
        anchor_id,
        live_context: live_context.unwrap_or_default(),
    };
    tauri::async_runtime::spawn(chain.run(targets, 0, HashSet::new()));
    Ok(snapshot)
}

#[tauri::command]
pub async fn swarm_proactive_ping(
    app: AppHandle,
    state: State<'_, AppState>,
    room_id: String,
    agent_type: String,
    live_context: Option<String>,
) -> Result<MuseState, String> {
    let agent_type = agent_name(&agent_type);
    let turn = SwarmChain::responder_lock(&room_id, Some(&agent_type))
        .await
        .try_lock_owned()
        .map_err(|_| "该成员正在回复".to_string())?;
    let anchor_id = muse_id();
    let (snapshot, key) = update_state(&state, |muse| {
        let room = swarm_room_mut(muse, &room_id)?;
        hive::require_regular(room)?;
        let member = swarm_member_mut(room, &agent_type)?;
        member.status = "working".to_string();
        let key = member.agent_type.clone();
        let content = format!("请 {} 主动发言。", member.display_name);
        let now = now_ms();
        room.messages.push(SwarmMessage {
            id: anchor_id.clone(),
            sender_name: "系统".to_string(),
            content,
            mentions: vec![key.clone()],
            timestamp_ms: now,
            ..SwarmMessage::default()
        });
        room.updated_at_ms = now;
        Ok(key)
    })
    .await?;
    emit_update(&app, &state).await;
    let chain = SwarmChain {
        app,
        room_id,
        trigger_id: anchor_id.clone(),
        anchor_id,
        live_context: live_context.unwrap_or_default(),
    };
    let claimed = snapshot.clone();
    tauri::async_runtime::spawn(async move {
        let visited = HashSet::from([key.to_lowercase()]);
        let result = chain.reply(&claimed, Some(key), 0, true).await;
        drop(turn);
        match result {
            Ok(Some(relay)) => {
                SwarmChain {
                    trigger_id: relay.trigger_id,
                    ..chain
                }
                .run(relay.targets.into_iter().map(Some).collect(), 1, visited)
                .await
            }
            Ok(None) => {}
            Err(err) => eprintln!("保存 Swarm 主动发言失败: {err}"),
        }
    });
    Ok(snapshot)
}

fn update_mission_status(mission: &mut MuseMission) {
    let status = if mission
        .steps
        .iter()
        .any(|step| matches!(step.status.as_str(), "pending" | "dispatched"))
    {
        "active"
    } else if mission.steps.iter().any(|step| step.status == "failed") {
        "partial_failed"
    } else {
        "completed"
    };
    mission.status = status.to_string();
    mission.updated_at_ms = now_ms();
}

fn sync_message_steps(messages: &mut [MuseMessage], mission: &MuseMission) {
    if let Some(plan) = messages
        .iter_mut()
        .find(|message| message.mission_id.as_deref() == Some(&mission.id))
        .and_then(|message| message.plan.as_mut())
    {
        plan.steps.clone_from(&mission.steps);
    }
}

fn store_step(
    muse: &mut MuseState,
    mission_id: &str,
    step_index: usize,
    step: MuseStep,
) -> Result<(), String> {
    let mission = muse
        .missions
        .iter_mut()
        .find(|mission| mission.id == mission_id)
        .ok_or_else(|| "找不到 Muse 任务".to_string())?;
    mission.steps[step_index] = step;
    update_mission_status(mission);
    sync_message_steps(&mut muse.messages, mission);
    Ok(())
}

fn draft_message<'a>(muse: &'a mut MuseState, message_id: &str) -> Result<&'a mut MuseMessage, String> {
    let message = muse
        .messages
        .iter_mut()
        .find(|message| message.id == message_id)
        .ok_or_else(|| "找不到 Muse 消息".to_string())?;
    match message.plan.as_ref().map(|plan| plan.status.as_str()) {
        Some("draft") => Ok(message),
        Some(_) => Err("该计划已处理".to_string()),
        None => Err("该消息没有调度计划".to_string()),
    }
}

fn new_memory(tag: String, content: String, pinned: bool) -> MuseMemory {
    MuseMemory {
        id: muse_id(),
        tag,
        content,
        pinned,
        created_at_ms: now_ms(),
    }
}

fn next_run(now: u64, interval_minutes: u64) -> u64 {
    now.saturating_add(interval_minutes.max(1).saturating_mul(60_000))
}

fn set_step_reference(step: &mut MuseStep, status: &str, result: Result<String, String>) {
    match result {
        Ok(id) => {
            step.status = status.to_string();
            step.ref_id = Some(id);
        }
        Err(err) => {
            step.status = "failed".to_string();
            step.error = Some(err);
        }
    }
}

fn spawn_agent_step(
    app: AppHandle,
    mission_id: String,
    step_index: usize,
    mut step: MuseStep,
    agent: String,
) {
    tokio::spawn(async move {
        let state = app.state::<AppState>();
        let session_id = format!("muse-{mission_id}-{step_index}");
        let result = agent_turn_reply(
            &state,
            &agent,
            None,
            Some(&session_id),
            None,
            None,
            false,
            &step.payload,
            560,
            None,
        )
        .await;
        match result {
            Ok(reply) => {
                step.status = "done".to_string();
                step.result = Some(reply.reply);
            }
            Err(err) => {
                step.status = "failed".to_string();
                step.error = Some(err);
            }
        }
        match edit_state(&state, |muse| store_step(muse, &mission_id, step_index, step)).await {
            Ok(_) => {
                emit_update(&app, &state).await;
            }
            Err(err) => eprintln!("保存 Muse 派发结果失败: {err}"),
        }
    });
}

#[tauri::command]
pub async fn muse_dispatch_plan(
    app: AppHandle,
    state: State<'_, AppState>,
    message_id: String,
    mut plan: MusePlan,
) -> Result<MuseState, String> {
    plan.status = "dispatched".to_string();
    for step in &mut plan.steps {
        if step.id.is_empty() {
            step.id = muse_id();
        }
        reset_step(step);
    }

    // Claim the draft before any external request so it can only be dispatched once.
    let mission_id = muse_id();
    let started = edit_state(&state, |muse| {
        let message = draft_message(muse, &message_id)?;
        message.mission_id = Some(mission_id.clone());
        message.plan = Some(plan.clone());

        let mut mission = MuseMission {
            id: mission_id.clone(),
            goal: plan.summary.clone(),
            steps: plan.steps.clone(),
            created_at_ms: now_ms(),
            ..MuseMission::default()
        };
        update_mission_status(&mut mission);
        muse.missions.insert(0, mission);
        Ok(())
    })
    .await?;
    let cfg = state.config.read().await.clone();
    for (index, mut step) in plan.steps.into_iter().enumerate().filter(|(_, step)| step.enabled) {
        match step.kind.as_str() {
            "memory" | "schedule" => {
                edit_state(&state, |muse| {
                    let id = if step.kind == "memory" {
                        let memory = new_memory(step.target.clone(), step.payload.clone(), false);
                        let id = memory.id.clone();
                        muse.memories.insert(0, memory);
                        id
                    } else {
                        let interval_minutes = step.interval_minutes.unwrap_or(60).max(1);
                        let schedule = MuseSchedule {
                            id: muse_id(),
                            name: step.title.clone(),
                            target: target_agent(&step.target, &started.brain_agent),
                            payload: step.payload.clone(),
                            interval_minutes,
                            next_run_ms: next_run(now_ms(), interval_minutes),
                            enabled: true,
                            ..MuseSchedule::default()
                        };
                        let id = schedule.id.clone();
                        muse.schedules.insert(0, schedule);
                        id
                    };
                    set_step_reference(&mut step, "done", Ok(id));
                    store_step(muse, &mission_id, index, step)
                })
                .await?;
            }
            "aria2" => {
                let result = add_download(&state.http, &cfg, &step.target).await;
                set_step_reference(&mut step, "done", result);
                edit_state(&state, |muse| store_step(muse, &mission_id, index, step)).await?;
            }
            "agent" => {
                let agent = target_agent(&step.target, &started.brain_agent);
                set_step_reference(&mut step, "dispatched", Ok(format!("muse-{mission_id}-{index}")));
                edit_state(&state, |muse| store_step(muse, &mission_id, index, step.clone())).await?;
                spawn_agent_step(app.clone(), mission_id.clone(), index, step, agent);
            }
            _ => {
                step.status = "failed".to_string();
                step.error = Some(format!("不支持的步骤类型: {}", step.kind));
                edit_state(&state, |muse| store_step(muse, &mission_id, index, step)).await?;
            }
        }
    }
    Ok(emit_update(&app, &state).await)
}

#[tauri::command]
pub async fn muse_cancel_plan(
    state: State<'_, AppState>,
    message_id: String,
) -> Result<MuseState, String> {
    edit_state(&state, |muse| {
        if let Some(plan) = &mut draft_message(muse, &message_id)?.plan {
            plan.status = "cancelled".to_string();
        }
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn muse_add_memory(
    state: State<'_, AppState>,
    tag: String,
    content: String,
    pinned: Option<bool>,
) -> Result<MuseState, String> {
    edit_state(&state, |muse| {
        muse.memories.insert(0, new_memory(tag, content, pinned.unwrap_or(false)));
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn muse_delete_memory(state: State<'_, AppState>, id: String) -> Result<MuseState, String> {
    edit_state(&state, |muse| {
        muse.memories.retain(|memory| memory.id != id);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn muse_toggle_memory_pin(
    state: State<'_, AppState>,
    id: String,
) -> Result<MuseState, String> {
    edit_state(&state, |muse| {
        let memory = muse
            .memories
            .iter_mut()
            .find(|memory| memory.id == id)
            .ok_or_else(|| "找不到 Muse 记忆".to_string())?;
        memory.pinned = !memory.pinned;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn muse_upsert_schedule(
    state: State<'_, AppState>,
    id: Option<String>,
    name: String,
    kind: String,
    target: String,
    payload: String,
    interval_minutes: u64,
    enabled: bool,
) -> Result<MuseState, String> {
    let kind = kind.trim().to_ascii_lowercase();
    if !matches!(kind.as_str(), "agent" | "aria2") {
        return Err("定时任务类型必须为 agent 或 aria2".to_string());
    }
    let interval_minutes = interval_minutes.max(1);
    edit_state(&state, |muse| {
        let target = if kind == "agent" {
            target_agent(&target, &muse.brain_agent)
        } else {
            target.trim().to_string()
        };
        let id = id.filter(|id| !id.trim().is_empty()).unwrap_or_else(muse_id);
        let existing = muse.schedules.iter_mut().find(|schedule| schedule.id == id);
        let mut schedule = MuseSchedule {
            id,
            name,
            kind,
            target,
            payload,
            interval_minutes,
            enabled,
            next_run_ms: next_run(now_ms(), interval_minutes),
            ..MuseSchedule::default()
        };
        if let Some(existing) = existing {
            schedule.last_run_ms = existing.last_run_ms;
            schedule.last_status = existing.last_status.take();
            *existing = schedule;
        } else {
            muse.schedules.insert(0, schedule);
        }
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn muse_delete_schedule(
    state: State<'_, AppState>,
    id: String,
) -> Result<MuseState, String> {
    edit_state(&state, |muse| {
        muse.schedules.retain(|schedule| schedule.id != id);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn muse_toggle_schedule(
    state: State<'_, AppState>,
    id: String,
    enabled: bool,
) -> Result<MuseState, String> {
    edit_state(&state, |muse| {
        let schedule = muse
            .schedules
            .iter_mut()
            .find(|schedule| schedule.id == id)
            .ok_or_else(|| "找不到 Muse 定时任务".to_string())?;
        if enabled && !schedule.enabled {
            schedule.next_run_ms = next_run(now_ms(), schedule.interval_minutes);
        }
        schedule.enabled = enabled;
        Ok(())
    })
    .await
}

async fn execute_schedule(
    _app: &AppHandle,
    state: &AppState,
    schedule: &MuseSchedule,
) -> Result<(), String> {
    match schedule.kind.as_str() {
        "agent" => {
            let session_id = format!("sched-{}", schedule.id);
            agent_turn_reply(
                state,
                &schedule.target,
                None,
                Some(&session_id),
                None,
                None,
                false,
                &schedule.payload,
                560,
                None,
            )
            .await?;
        }
        "aria2" => {
            let cfg = state.config.read().await.clone();
            add_download(&state.http, &cfg, &schedule.target).await?;
        }
        _ => return Err(format!("不支持的定时任务类型: {}", schedule.kind)),
    }
    Ok(())
}

async fn run_schedule(
    app: &AppHandle,
    state: &AppState,
    id: &str,
    manual: bool,
) -> Result<MuseState, String> {
    let (_, claimed) = update_state(state, |muse| {
        let Some(schedule) = muse.schedules.iter_mut().find(|schedule| schedule.id == id) else {
            return if manual { Err("找不到 Muse 定时任务".to_string()) } else { Ok(None) };
        };
        let now = now_ms();
        if schedule.last_status.as_deref() == Some(SCHEDULE_RUNNING)
            || (!manual && (!schedule.enabled || schedule.next_run_ms > now))
        {
            return Ok(None);
        }
        schedule.last_run_ms = Some(now);
        schedule.next_run_ms = next_run(now, schedule.interval_minutes);
        schedule.last_status = Some(SCHEDULE_RUNNING.to_string());
        Ok(Some(schedule.clone()))
    })
    .await?;
    let Some(claimed) = claimed else {
        return Ok(state.muse_state.read().await.clone());
    };

    let result = execute_schedule(app, state, &claimed).await;
    edit_state(state, |muse| {
        if let Some(schedule) = muse.schedules.iter_mut().find(|schedule| {
            schedule.id == id
                && schedule.last_run_ms == claimed.last_run_ms
                && schedule.last_status.as_deref() == Some(SCHEDULE_RUNNING)
        }) {
            schedule.last_status = Some(match result {
                Ok(()) => "执行成功".to_string(),
                Err(err) => format!("执行失败: {err}"),
            });
        }
        Ok(())
    })
    .await?;
    Ok(emit_update(app, state).await)
}

#[tauri::command]
pub async fn muse_run_schedule_now(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<MuseState, String> {
    run_schedule(&app, &state, &id, true).await
}

pub fn spawn_muse_scheduler_loop(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(30)).await;
            let state = app.state::<AppState>();
            let now = now_ms();
            let due: Vec<_> = state
                .muse_state
                .read()
                .await
                .schedules
                .iter()
                .filter(|schedule| {
                    schedule.enabled
                        && schedule.next_run_ms <= now
                        && schedule.last_status.as_deref() != Some(SCHEDULE_RUNNING)
                })
                .map(|schedule| schedule.id.clone())
                .collect();
            for id in due {
                let app = app.clone();
                tokio::spawn(async move {
                    let state = app.state::<AppState>();
                    if let Err(err) = run_schedule(&app, &state, &id, false).await {
                        eprintln!("运行 Muse 定时任务 {id} 失败: {err}");
                    }
                });
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_real_native_sessions_are_resumed() {
        for agent in ["claude", "omp", "codex", "dsh"] {
            for id in ["swarm-a-claude", "muse-3", "sched-2", "hub-start", ""] {
                assert_eq!(resume_session(agent, Some(id)), None);
            }
            assert_eq!(resume_session(agent, Some("session-1")), Some("session-1"));
        }
        assert_eq!(resume_session("pi", Some("swarm-a-pi")), Some("swarm-a-pi"));
    }

    #[test]
    fn extracts_muse_plan_block_and_cleans_markdown() {
        let markdown = r#"先下载数据。

```muse-plan
{"summary":"下载数据","status":"dispatched","steps":[{"title":"下载", "kind":" ARIA2 ", "target":"https://example.com/file","enabled":false,"status":"done","id":"injected","ref_id":"injected"}]}
```

完成后查看结果。"#;
        let (visible, plan) = extract_muse_plan(markdown);
        assert_eq!(visible, "先下载数据。\n\n完成后查看结果。");
        let plan = plan.unwrap();
        assert_eq!(plan.summary, "下载数据");
        assert_eq!(plan.status, "draft");
        let step = &plan.steps[0];
        assert!(step.id.starts_with("muse-"));
        assert!(step.enabled);
        assert_eq!(step.kind, "aria2");
        assert_eq!(step.status, "pending");
        assert!(step.ref_id.is_none());

        let generic = "回复\n\n```json\n{\"steps\": []}\n```";
        assert!(extract_muse_plan(generic).1.is_some());
        let preferred = format!("{generic}\n\n{markdown}");
        let (visible, plan) = extract_muse_plan(&preferred);
        assert!(visible.starts_with(generic));
        assert_eq!(plan.unwrap().summary, "下载数据");
    }

    #[test]
    fn returns_none_for_plain_chat_reply() {
        let plain = "   你好，有什么需要安排？\n\n";
        assert_eq!(extract_muse_plan(plain).0, "你好，有什么需要安排？");
        assert!(extract_muse_plan(plain).1.is_none());
        for invalid in [
            "```json\n{\"steps\": 5}\n```",
            "```muse-plan\ninvalid JSON\n```",
            "```muse-plan\n{\"steps\": []}",
        ] {
            let (visible, plan) = extract_muse_plan(invalid);
            assert_eq!(visible, invalid);
            assert!(plan.is_none());
        }
    }

    #[test]
    fn builds_prompt_with_memories_and_live_context() {
        let mut memories = vec![MuseMemory {
            tag: "偏好".to_string(),
            content: "按模块汇报".to_string(),
            pinned: true,
            ..MuseMemory::default()
        }];
        for i in 0..11 {
            memories.push(MuseMemory {
                tag: "研究".to_string(),
                content: format!("编号<{i}>"),
                created_at_ms: i,
                ..MuseMemory::default()
            });
        }
        let state = MuseState {
            chief_name: "星桥".to_string(),
            memories,
            ..MuseState::default()
        };
        let docs = OrchestratorDocs {
            soul_md: format!("{}{}", "先".repeat(2000), "超过上限"),
            agents_md: "负责后端".to_string(),
            user_md: "使用工作区".to_string(),
            ..OrchestratorDocs::default()
        };
        let prompt = build_muse_brain_prompt("请安排实验", &state, &docs, "aria2 速度 3 MB/s");
        assert!(prompt.contains("你是 星桥"));
        assert!(prompt.contains("SOUL.md\n先"));
        assert!(!prompt.contains("超过上限"));
        assert!(prompt.contains("AGENTS.md\n负责后端"));
        assert!(prompt.contains("USER.md\n使用工作区"));
        assert!(prompt.contains("[偏好] 按模块汇报"));
        assert!(prompt.contains("[研究] 编号<10>"));
        assert!(!prompt.contains("编号<0>"));
        assert!(prompt.contains("aria2 速度 3 MB/s"));
        assert!(prompt.contains("确认派发"));
        assert!(prompt.ends_with("请安排实验"));
    }

    #[test]
    fn parses_swarm_mentions_and_all() {
        let members = [
            ("desktop-codex", "后端"),
            ("google-agy", "Antigravity"),
            ("pi", "Pi"),
            ("custom:omp", "Oh My Pi"),
            ("pipeline", "Build"),
        ]
        .map(|(agent_type, display_name)| SwarmMember {
            agent_type: agent_type.to_string(),
            display_name: display_name.to_string(),
            ..SwarmMember::default()
        });
        assert_eq!(
            parse_swarm_mentions(
                "@oMp，@AGY @后端；@pi @Codex: @custom:OMP @unknown",
                &members
            ),
            ["custom:omp", "google-agy", "desktop-codex", "pi"]
        );
        assert_eq!(
            parse_swarm_mentions("@Oh My Pi @all @全体", &members),
            [
                "custom:omp",
                "desktop-codex",
                "google-agy",
                "pi",
                "pipeline"
            ]
        );
        assert_eq!(
            parse_swarm_mentions("@全体", &members),
            [
                "desktop-codex",
                "google-agy",
                "pi",
                "custom:omp",
                "pipeline"
            ]
        );
        assert_eq!(
            parse_swarm_mentions("@Codex:检查 @custom:OMP:跟进", &members),
            ["desktop-codex", "custom:omp"]
        );
        assert!(parse_swarm_mentions("@unknown @Oh My Piano", &members).is_empty());
    }

    #[test]
    fn seed_and_roundtrip_orchestrator_docs() {
        let docs_dir =
            std::env::temp_dir().join(format!("orchestrator-{}-{}", std::process::id(), muse_id()));
        let mut state = MuseState {
            memories: vec![
                new_memory("普通".to_string(), "日志条目".to_string(), false),
                new_memory("偏好".to_string(), "置顶条目".to_string(), true),
            ],
            ..MuseState::default()
        };
        let seeded = ensure_orchestrator_docs_seeded(&docs_dir, &state).unwrap();
        assert_eq!(seeded.docs_dir, docs_dir.to_string_lossy());
        assert!(seeded.soul_md.contains("结论先行"));
        assert!(seeded.agents_md.contains("Codex"));
        assert!(seeded.user_md.contains("常用环境"));
        assert!(seeded
            .memory_md
            .contains("## 置顶记忆\n\n- [偏好] 置顶条目\n"));
        assert!(seeded
            .memory_md
            .contains("## 记忆日志\n\n- [普通] 日志条目\n"));

        fs::write(docs_dir.join("SOUL.md"), "自定义人格\n").unwrap();
        fs::write(docs_dir.join("AGENTS.md"), "自定义成员\n").unwrap();
        fs::write(docs_dir.join("USER.md"), "自定义偏好\n").unwrap();
        fs::write(docs_dir.join("MEMORY.md"), "手动补充\n").unwrap();
        let edited = ensure_orchestrator_docs_seeded(&docs_dir, &state).unwrap();
        assert_eq!(edited.soul_md, "自定义人格\n");
        assert_eq!(edited.agents_md, "自定义成员\n");
        assert_eq!(edited.user_md, "自定义偏好\n");
        assert_eq!(edited.memory_md, "手动补充\n");

        state.memories.remove(0);
        state.memories[0].pinned = false;
        sync_memory_md(&docs_dir, &state.memories).unwrap();
        let updated = ensure_orchestrator_docs_seeded(&docs_dir, &state).unwrap();
        assert_eq!(updated.soul_md, edited.soul_md);
        assert!(updated
            .memory_md
            .contains("## 记忆日志\n\n- [偏好] 置顶条目\n"));
        assert!(!updated.memory_md.contains("日志条目"));

        for doc in ["SOUL.md", "AGENTS.md", "USER.md", "MEMORY.md"] {
            fs::remove_file(docs_dir.join(doc)).unwrap();
        }
        fs::remove_dir(docs_dir).unwrap();
    }

    #[test]
    fn swarm_prompt_isolates_chief_soul_and_memory_and_includes_models() {
        let room = SwarmRoom {
            id: "r1".to_string(),
            title: "联调群".to_string(),
            project_dir: "D:\\code\\panel".to_string(),
            members: vec![SwarmMember {
                agent_type: "codex".to_string(),
                display_name: "Codex".to_string(),
                role: "后端".to_string(),
                model: Some("gpt-6.2-sol".to_string()),
                reasoning_effort: None,
                agent_session_id: None,
                status: "waiting".to_string(),
            }],
            ..SwarmRoom::default()
        };
        let trigger = SwarmMessage {
            sender_name: "用户".to_string(),
            content: "@codex 检查接口".to_string(),
            ..SwarmMessage::default()
        };
        let prompt = super::swarm_prompt(&room, &trigger, "Codex", "后端", "Herdr 在线", true);
        assert!(prompt.contains("gpt-6.2-sol"));
        assert!(prompt.contains("D:\\code\\panel"));
        assert!(!prompt.contains("SOUL.md"));
        assert!(!prompt.contains("MEMORY.md"));
    }
}
