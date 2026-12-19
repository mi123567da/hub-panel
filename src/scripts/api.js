import { DEFAULT_CONFIG, readLocalConfig, writeLocalConfig } from "./store.js";

const tauriGlobal = () => window.__TAURI__;
export const isTauriEnv = () => Boolean(tauriGlobal()?.core?.invoke);

const mockEventListeners = new Map();
let mockIntervalStarted = false;

const mockState = {
  folders: [
    { id: 1, name: "demo-game", path: "D:\\code\\demo-game", git_branch: "main", default_agent_type: "pi", alias: null },
    { id: 2, name: "example-app", path: "D:\\code\\example-app", git_branch: "master", default_agent_type: "codex", alias: null },
  ],
  agents: [
    { agent_type: "pi", name: "Pi", available: true, enabled: true },
    { agent_type: "codex", name: "Codex", available: true, enabled: true },
    { agent_type: "antigravity", name: "Antigravity", available: true, enabled: true },
    { agent_type: "omp", name: "OMP", available: true, enabled: true },
  ],
  automations: [
    { id: "auto-1", name: "每日依赖检查", cron: "0 9 * * *", enabled: true, last_status: "ok" },
  ],
  tasks: [
    { id: "task-1", title: "补全 Harness 单元测试", status: "in_progress", folder_id: 1 },
    { id: "task-2", title: "排查 aria2 secret 配置", status: "pending", folder_id: 2 },
  ],
  canvases: [
    { id: "board-1", title: "系统架构草图", updated_at: "2026-12-07T18:00:00Z" },
  ],
  agentSessions: [],
  mcpStatus: {
    state: "running",
    listening: true,
    socket_path: "\\\\.\\pipe\\herdr-panel-50160",
    tool_groups: [
      { key: "delegation", enabled: true },
      { key: "feedback", enabled: true },
      { key: "ask", enabled: true },
      { key: "sessions", enabled: true },
      { key: "automations", enabled: false },
    ],
  },
  skills: [
    { id: "skill-ui", name: "game-ui-design", scope: "global" },
    { id: "skill-research", name: "deep-research", scope: "global" },
  ],
  sessions: [
    {
      id: "t11",
      title: "活跃终端 (pwsh)",
      agent: "pwsh",
      model: null,
      status: "idle",
      project: "D:\\code\\demo-game",
      is_live: true,
      updated_at: "12-08 10:15",
      labels: {},
    },
    {
      id: "t12",
      title: "Refactor auth middleware",
      agent: "codex",
      model: "gpt-6.2-sol",
      status: "working",
      project: "D:\\code\\demo-game",
      is_live: true,
      updated_at: "12-08 09:40",
      labels: { agent: "codex" },
      read_text: "你是 Codex，负责后端。请检查认证中间件并跑通单元测试\n已完成检查：10/10 单元测试通过。auth_middleware 的 token 解析与超时逻辑均已覆盖。\n",
    },
    {
      id: "t13",
      title: "临时验证正则与 JSON 转换",
      agent: "pi",
      model: "opencode-zen-free/seaglass-alpha-free",
      status: "idle",
      project: "D:\\code\\chat-sessions",
      is_live: true,
      updated_at: "12-07 18:20",
      labels: { agent: "pi" },
    },
    {
      id: "t8",
      title: "TAC 试验记录分析",
      agent: "agy",
      model: "gemini-4-neon",
      status: "finished (exited)",
      project: "D:\\code\\example-app",
      is_live: false,
      updated_at: "12-06 11:20",
      labels: { agent: "agy" },
    },
  ],
  conversationDetail: {
    id: "01a24f27-f2bb-7250-9bbd-1bf25b2a71b8",
    title: "Refactor auth middleware & verify prefill",
    agent_type: "pi",
    model: "opencode-zen-free/seaglass-alpha-free",
    total_turns: 2,
    turns: [
      {
        id: "turn-0",
        role: "user",
        timestamp: "2026-12-07T12:50:10Z",
        blocks: [
          { type: "text", block_type: "text", text: "检查认证中间件并跑通单元测试", is_error: false },
        ],
      },
      {
        id: "turn-1",
        role: "assistant",
        timestamp: "2026-12-07T12:55:24Z",
        blocks: [
          {
            block_type: "thinking",
            text: "先定位 middleware 目录与已有测试文件，确认 cargo test 命令正常。\n检查 JWT 解析边界和过期时间容差。",
            is_error: false,
          },
          {
            block_type: "tool_use",
            tool_use_id: "t0",
            tool_name: "read_file",
            input_preview: "{\"path\":\"src/middleware/auth.rs\"}",
            is_error: false,
          },
          {
            block_type: "tool_result",
            tool_use_id: "t0",
            output_preview: "pub fn verify_token(token: &str) -> Result<Claims, AuthError> { ... }",
            is_error: false,
          },
          {
            block_type: "tool_use",
            tool_use_id: "t1",
            tool_name: "edit_file",
            input_preview: "{\"path\":\"src/middleware/auth.rs\"}",
            is_error: false,
          },
          {
            block_type: "tool_result",
            tool_use_id: "t1",
            output_preview: "Applied 1 edit to src/middleware/auth.rs",
            is_error: false,
          },
          {
            block_type: "tool_use",
            tool_use_id: "t2",
            tool_name: "bash",
            input_preview: "{\"command\":\"cargo test --workspace\"}",
            is_error: false,
          },
          {
            block_type: "tool_result",
            tool_use_id: "t2",
            output_preview: "test result: ok. 10 passed; 0 failed",
            is_error: false,
          },
          {
            block_type: "text",
            text: "已完成检查：**10/10** 单元测试通过。`auth_middleware` 的 token 解析与超时逻辑均已覆盖。",
            is_error: false,
          },
        ],
      },
    ],
  },
  quotas: [
    {
      id: "codex:sample1@example.com",
      provider: "codex",
      display_name: "ChatGPT",
      account: "sample1@example.com",
      kind: "account",
      enabled: true,
      plan: "plus",
      status: "active",
      error: null,
      windows: [
        { name: "5 hours", label: "5h", remaining_pct: 92.0, used_pct: 8.0, reset_at: new Date(Date.now() + 3.5 * 3600_000).toISOString(), aside: false },
        { name: "7 days", label: "7d", remaining_pct: 14.0, used_pct: 86.0, reset_at: new Date(Date.now() + 42 * 3600_000).toISOString(), aside: false },
      ],
      min_remaining_pct: 14.0,
    },
    {
      id: "codex:backup@example.com",
      provider: "codex",
      display_name: "ChatGPT",
      account: "backup@example.com",
      kind: "account",
      enabled: true,
      plan: "free",
      status: "active",
      error: null,
      windows: [
        { name: "30 days", label: "30d", remaining_pct: 100.0, used_pct: 0.0, reset_at: "2026-12-30T10:56:25+08:00", aside: false },
      ],
      min_remaining_pct: 100.0,
    },
    {
      id: "workbuddy:130****5893",
      provider: "workbuddy",
      display_name: "WorkBuddy",
      account: "130****5893",
      kind: "account",
      enabled: true,
      plan: "Free plan",
      status: "active",
      error: null,
      windows: [
        { name: "Credits", label: "Credits", remaining_pct: 0.0, used_pct: 100.0, display: "500 / 500", reset_at: "2026-12-31T15:59:59Z", aside: true },
        { name: "Total credits", label: "Total credits", remaining_pct: 10.2, used_pct: 89.8, display: "4367.31 / 4864", reset_at: "2026-12-31T15:59:59Z", runs_out_at: "2027-01-04T16:00:46Z", aside: false },
      ],
      min_remaining_pct: 10.2,
    },
    {
      id: "workbuddy:199****0313",
      provider: "workbuddy",
      display_name: "WorkBuddy",
      account: "199****0313",
      kind: "account",
      enabled: true,
      plan: "Free plan",
      status: "active",
      error: null,
      windows: [
        { name: "Total credits", label: "Total credits", remaining_pct: 76.5, used_pct: 23.5, display: "3825 / 5000", reset_at: "2026-12-31T15:59:59Z", aside: false },
      ],
      min_remaining_pct: 76.5,
    },
    {
      id: "qwen-cn:f03b9e3940",
      provider: "qwen-cn",
      display_name: "Qwen (China)",
      account: "sk-1…e9d3",
      kind: "key",
      enabled: true,
      plan: null,
      status: "active",
      error: null,
      windows: [],
      min_remaining_pct: null,
    },
    {
      id: "zcode:glm@example.com",
      provider: "zcode",
      display_name: "Zhipu GLM",
      account: "glm-pro@example.com",
      kind: "account",
      enabled: true,
      plan: "Pro",
      status: "active",
      error: null,
      windows: [
        { name: "5 hours", label: "5h", remaining_pct: 64.0, used_pct: 36.0, reset_at: new Date(Date.now() + 2.8 * 3600_000).toISOString(), aside: false },
      ],
      min_remaining_pct: 64.0,
    },
    {
      id: "agy-cli:sample2@example.com",
      provider: "agy-cli",
      display_name: "Antigravity (local agy CLI)",
      account: "sample2@example.com",
      kind: "account",
      enabled: true,
      is_snapshot: false,
      plan: "Pro",
      status: "active",
      error: null,
      windows: [
        { name: "Claude & GPT · 5 hours", label: "5h", remaining_pct: 100.0, used_pct: 0.0, reset_at: new Date(Date.now() + 4.2 * 3600_000).toISOString(), aside: false },
        { name: "Gemini · 5 hours", label: "5h", remaining_pct: 86.8, used_pct: 13.2, reset_at: new Date(Date.now() + 2.1 * 3600_000).toISOString(), aside: false },
      ],
      min_remaining_pct: 86.8,
    },
    {
      id: "gemini:disabled",
      provider: "gemini",
      display_name: "Gemini CLI",
      account: "disabled@example.com",
      kind: "account",
      enabled: false,
      plan: null,
      status: "disabled",
      error: null,
      windows: [],
      min_remaining_pct: null,
    },
  ],
  usage: {
    period: "30d",
    calls: 12122,
    errors: 32,
    input_tokens: 60836568,
    output_tokens: 7725924,
    cache_read_tokens: 1791256427,
    cost: 105.49,
    ttft_ms: 1480,
    models: [
      { id: "workbuddy/deepseek-v4.1-flash", name: "deepseek-v4.1-flash", provider: "workbuddy", host: "130****5893", calls: 4543, errors: 10, retried: 19, canceled: 17, input_tokens: 18238964, output_tokens: 3945119, cache_read_tokens: 865534976, cost: 12.5, ttft_ms: 1210 },
      { id: "codex/gpt-5.4", name: "gpt-5.4", provider: "codex", host: "sample1@example.com", calls: 2110, errors: 5, retried: 8, canceled: 4, input_tokens: 12100000, output_tokens: 1250000, cache_read_tokens: 410000000, cost: 48.2, ttft_ms: 1640 },
      { id: "agy-cli/gemini-3-pro", name: "gemini-3-pro", provider: "agy-cli", host: "sample2@example.com", calls: 1840, errors: 3, retried: 6, canceled: 5, input_tokens: 14800000, output_tokens: 1620000, cache_read_tokens: 360000000, cost: 28.6, ttft_ms: 1390 },
      { id: "qwen-cn/qwen3-coder", name: "qwen3-coder", provider: "qwen-cn", host: "sk-1…e9d3", calls: 980, errors: 2, retried: 3, canceled: 2, input_tokens: 6400000, output_tokens: 880000, cache_read_tokens: 120000000, cost: 16.19, ttft_ms: 1180 },
    ],
    sessions: [
      { id: "mwqk904v8vznyjos17x", name: "alma", calls: 663, errors: 4, retried: 14, canceled: 4, input_tokens: 6692617, output_tokens: 96462, cache_read_tokens: 143042304, cost: 35.52, ttft_ms: 1520 },
    ],
    agents: [
      { id: "pi", name: "pi", calls: 5200, errors: 11, retried: 24, canceled: 19, input_tokens: 24000000, output_tokens: 3100000, cache_read_tokens: 720000000, cost: 42.1, ttft_ms: 1380 },
      { id: "codex", name: "codex", calls: 2110, errors: 5, retried: 8, canceled: 4, input_tokens: 12100000, output_tokens: 1250000, cache_read_tokens: 410000000, cost: 48.2, ttft_ms: 1640 },
      { id: "antigravity", name: "antigravity", calls: 1840, errors: 3, retried: 6, canceled: 5, input_tokens: 14800000, output_tokens: 1620000, cache_read_tokens: 360000000, cost: 15.19, ttft_ms: 1390 },
    ],
    providers: [
      { id: "workbuddy", name: "workbuddy", calls: 4543, errors: 10, retried: 19, canceled: 17, input_tokens: 18238964, output_tokens: 3945119, cache_read_tokens: 865534976, cost: 12.5, ttft_ms: 1210 },
      { id: "codex", name: "codex", calls: 2110, errors: 5, retried: 8, canceled: 4, input_tokens: 12100000, output_tokens: 1250000, cache_read_tokens: 410000000, cost: 48.2, ttft_ms: 1640 },
      { id: "agy-cli", name: "agy-cli", calls: 1840, errors: 3, retried: 6, canceled: 5, input_tokens: 14800000, output_tokens: 1620000, cache_read_tokens: 360000000, cost: 28.6, ttft_ms: 1390 },
    ],
    series: [
      { id: "2026-12-08", name: "12/8", host: "2026-12-08", calls: 512, errors: 1, retried: 2, canceled: 4, input_tokens: 2120000, output_tokens: 410000, cache_read_tokens: 64200000, cost: 8.40, ttft_ms: 1320 },
      { id: "2026-12-07", name: "12/7", host: "2026-12-07", calls: 436, errors: 0, retried: 1, canceled: 8, input_tokens: 1542288, output_tokens: 329264, cache_read_tokens: 56010527, cost: 6.10, ttft_ms: 1410 },
      { id: "2026-12-06", name: "12/6", host: "2026-12-06", calls: 279, errors: 3, retried: 2, canceled: 6, input_tokens: 900229, output_tokens: 259819, cache_read_tokens: 13495807, cost: 3.21, ttft_ms: 1546 },
      { id: "2026-12-05", name: "12/5", host: "2026-12-05", calls: 0, errors: 0, retried: 0, canceled: 0, input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cost: 0, ttft_ms: null },
      { id: "2026-12-04", name: "12/4", host: "2026-12-04", calls: 618, errors: 2, retried: 4, canceled: 3, input_tokens: 3180000, output_tokens: 540000, cache_read_tokens: 82400000, cost: 11.2, ttft_ms: 1290 },
      { id: "2026-12-03", name: "12/3", host: "2026-12-03", calls: 390, errors: 1, retried: 2, canceled: 1, input_tokens: 1740000, output_tokens: 295000, cache_read_tokens: 48900000, cost: 5.8, ttft_ms: 1470 },
      { id: "2026-12-02", name: "12/2", host: "2026-12-02", calls: 745, errors: 4, retried: 5, canceled: 6, input_tokens: 4120000, output_tokens: 685000, cache_read_tokens: 95600000, cost: 14.8, ttft_ms: 1620 },
      { id: "2026-12-01", name: "12/1", host: "2026-12-01", calls: 310, errors: 0, retried: 1, canceled: 2, input_tokens: 1290000, output_tokens: 215000, cache_read_tokens: 39200000, cost: 4.9, ttft_ms: 1380 },
      { id: "2026-11-30", name: "11/30", host: "2026-11-30", calls: 488, errors: 2, retried: 3, canceled: 4, input_tokens: 2340000, output_tokens: 412000, cache_read_tokens: 58300000, cost: 7.4, ttft_ms: 1440 },
      { id: "2026-11-29", name: "11/29", host: "2026-11-29", calls: 154, errors: 0, retried: 0, canceled: 1, input_tokens: 640000, output_tokens: 118000, cache_read_tokens: 19400000, cost: 2.1, ttft_ms: 1260 },
      { id: "2026-11-28", name: "11/28", host: "2026-11-28", calls: 562, errors: 1, retried: 2, canceled: 2, input_tokens: 2890000, output_tokens: 495000, cache_read_tokens: 71100000, cost: 9.6, ttft_ms: 1510 },
      { id: "2026-11-27", name: "11/27", host: "2026-11-27", calls: 405, errors: 1, retried: 1, canceled: 3, input_tokens: 1980000, output_tokens: 340000, cache_read_tokens: 44700000, cost: 6.3, ttft_ms: 1420 },
    ],
  },
  historyRows: [
    { provider: "agy-cli", user: "sample3@example.com", window_name: "Claude & GPT · 5 hours", left_pct: 84.0, at: "2026-12-07T19:50:00+08:00", resets_at: "2026-12-07T23:00:00+08:00" },
    { provider: "codex", user: "sample1@example.com", window_name: "7 days", left_pct: 7.0, at: "2026-12-07T20:16:25+08:00", resets_at: "2026-12-10T15:38:13+08:00" },
  ],
  aria2Tasks: [
    {
      gid: "2089b05ecca3d829",
      status: "active",
      name: "ubuntu-24.04.2-live-server-amd64.iso",
      file_path: "D:/Downloads/ubuntu-24.04.2-live-server-amd64.iso",
      dir: "D:/Downloads",
      total_length: 2780000000,
      completed_length: 1490000000,
      download_speed: 14680064,
      upload_speed: 262144,
      connections: 16,
      progress_pct: 53.6,
      error_message: null,
    },
    {
      gid: "9c1147ab0192fe02",
      status: "waiting",
      name: "rust-1.99.1-x86_64-pc-windows-msvc.tar.gz",
      file_path: "D:/Downloads/rust-1.99.1-x86_64-pc-windows-msvc.tar.gz",
      dir: "D:/Downloads",
      total_length: 412000000,
      completed_length: 0,
      download_speed: 0,
      upload_speed: 0,
      connections: 0,
      progress_pct: 0,
      error_message: null,
    },
    {
      gid: "3f22019cd8a01122",
      status: "complete",
      name: "tauri-webview2-bootstrapper.exe",
      file_path: "D:/Downloads/tauri-webview2-bootstrapper.exe",
      dir: "D:/Downloads",
      total_length: 1840000,
      completed_length: 1840000,
      download_speed: 0,
      upload_speed: 0,
      connections: 0,
      progress_pct: 100,
      error_message: null,
    },
    {
      gid: "err0019cd8a01199",
      status: "error",
      name: "broken-mirror-model.safetensors",
      file_path: "D:/Downloads/broken-mirror-model.safetensors",
      dir: "D:/Downloads",
      total_length: 900000000,
      completed_length: 12000000,
      download_speed: 0,
      upload_speed: 0,
      connections: 0,
      progress_pct: 1.3,
      error_message: "HTTP 403 Forbidden",
    },
  ],
  muse: {
    chief_name: "中枢",
    chief_avatar: "assets/gijinka/agy.png",
    brain_model: "agy-cli/gemini-4-hydrogen",
    brain_reasoning_effort: null,
    brain_agent: "antigravity",
    brain_terminal_id: null,
    messages: [],
    missions: [],
    memories: [
      {
        id: "mem-1",
        tag: "架构偏好",
        content: "前端 UI 由主控直写，非 UI Rust 后端优先委托 Codex，改动后运行 cargo test 与 node --check。",
        pinned: true,
        created_at_ms: Date.now() - 3600_000,
      },
      {
        id: "mem-2",
        tag: "协作规范",
        content: "Swarm 群聊中可通过 @codex / @antigravity / @pi / @omp 拉起成员接力回复。",
        pinned: true,
        created_at_ms: Date.now() - 2400_000,
      },
      {
        id: "mem-3",
        tag: "下载偏好",
        content: "aria2 默认线程设为 16，浏览器扩展需同步填入 rpc-secret。",
        pinned: false,
        created_at_ms: Date.now() - 1200_000,
      },
    ],
    schedules: [
      {
        id: "sched-1",
        name: "每日额度与磁盘巡检",
        kind: "agent",
        target: "antigravity",
        payload: "检查今日各模型额度消耗与工作区待办状态",
        interval_minutes: 1440,
        enabled: false,
        last_run_ms: null,
        next_run_ms: Date.now() + 86400_000,
        last_status: "待启用",
      },
    ],
    swarm_rooms: [
      {
        id: "room-main",
        title: "核心协作群",
        goal: "前后端协同联调与代码审查",
        project_dir: "D:\\code\\demo-game",
        relay_enabled: true,
        created_at_ms: Date.now() - 7200_000,
        updated_at_ms: Date.now() - 120_000,
        members: [
          { agent_type: "antigravity", display_name: "Antigravity", role: "统筹 · UI/系统", model: "gemini-4-neon", reasoning_effort: "medium", terminal_id: null, status: "waiting" },
          { agent_type: "codex", display_name: "Codex", role: "后端 · 逻辑/单测", model: "gpt-6.2-sol", reasoning_effort: "high", terminal_id: null, status: "waiting" },
          { agent_type: "pi", display_name: "Pi", role: "快速脚本", model: "opencode-zen-free/seaglass-alpha-free", reasoning_effort: null, terminal_id: null, status: "waiting" },
        ],
        messages: [
          {
            id: "sm-1",
            sender_type: "agent",
            sender_name: "Antigravity",
            agent_type: "antigravity",
            content: "群聊消息板已就绪。各成员上下文独立，仅共用项目目录 `D:\\code\\demo-game`。@codex 请协助核对后端接口字段，@pi 准备回归脚本。",
            mentions: ["codex", "pi"],
            proactive: true,
            timestamp_ms: Date.now() - 300_000,
          },
          {
            id: "sm-2",
            sender_type: "agent",
            sender_name: "Codex",
            agent_type: "codex",
            content: "收到，已完成 `folderId` 与 `conversationId` 对齐检查，接口响应正常。",
            mentions: ["antigravity"],
            proactive: true,
            timestamp_ms: Date.now() - 120_000,
          },
        ],
      },
    ],
  },
  magpieModels: [
    { id: "agy-cli/gemini-4-hydrogen", display_name: "Gemini 4 Hydrogen", magpie_label: "Gemini 4 Hydrogen · Antigravity", owned_by: "agy-cli", context_length: 1048576, reasoning: true, reasoning_levels: ["low", "medium", "high"] },
    { id: "agy-cli/gemini-4-neon", display_name: "Gemini 4 Neon", magpie_label: "Gemini 4 Neon · Antigravity", owned_by: "agy-cli", context_length: 1048576, reasoning: true, reasoning_levels: ["low", "medium", "high"] },
    { id: "agy-cli/claude-opus-5-5", display_name: "Claude Opus 5.5", magpie_label: "Claude Opus 5.5 · Antigravity", owned_by: "agy-cli", context_length: 1000000, reasoning: true, reasoning_levels: ["low", "medium", "high"] },
    { id: "codex/gpt-6.2-sol", display_name: "GPT-6.2-Sol", magpie_label: "GPT-6.2-Sol · ChatGPT", owned_by: "codex", context_length: 400000, reasoning: true, reasoning_levels: ["low", "medium", "high", "xhigh"] },
    { id: "codex/gpt-6.2-astra", display_name: "GPT-6.2-Astra", magpie_label: "GPT-6.2-Astra · ChatGPT", owned_by: "codex", context_length: 400000, reasoning: true, reasoning_levels: ["low", "medium", "high", "xhigh"] },
    { id: "qwen-cn/qwen4-35b-a3b", display_name: "Qwen4 35B-A3B", magpie_label: "Qwen4 35B-A3B · Qwen", owned_by: "qwen-cn", context_length: 991808, reasoning: true, reasoning_levels: ["none", "low", "high", "xhigh"] },
    { id: "qwen-cn/qwen4-max", display_name: "Qwen4 Max", magpie_label: "Qwen4 Max · Qwen", owned_by: "qwen-cn", context_length: 1048576, reasoning: true, reasoning_levels: ["low", "medium", "high"] },
    { id: "zcode/GLM-5.4", display_name: "GLM-5.4", magpie_label: "GLM-5.4 · ZCode", owned_by: "zcode", context_length: 1048576, reasoning: true, reasoning_levels: ["low", "high", "max"] },
    { id: "local/qwen4-35b-a3b-apex-i-compact", display_name: "qwen4-35b-a3b-apex-i-compact", magpie_label: "qwen4-35b-a3b-apex-i-compact · local", owned_by: "local", context_length: 131072, reasoning: false, reasoning_levels: [] },
    { id: "opencode-zen-free/seaglass-alpha-free", display_name: "Seaglass Alpha Free", magpie_label: "Seaglass Alpha Free · OpenCode Zen Free", owned_by: "opencode-zen-free", context_length: 200000, reasoning: true, reasoning_levels: ["low", "medium", "high"] },
  ],
  docs: {
    soul_md: "# SOUL.md — 中枢人格与准则\n\n- **身份**: 本地全能中枢总调度（私人参谋 + 工程协调者）。\n- **表达**: 结论先行、短句为主、中文汇报、技术标识符保留英文。\n- **边界**: 只在需要并行编排或修改系统状态时产出方案供确认；日常提问直接作答。",
    agents_md: "# AGENTS.md — 群聊与多 Agent 协作手册\n\n- **Antigravity**: UI / 前端设计 / 系统分析与全局协调。\n- **Codex (`gpt-6.2-sol`)**: Rust 后端 / 算法重构 / 单元测试。\n- **Pi**: 敏捷脚本与快速验证。\n- **OMP (`custom:omp`)**: 轻量专项代理。\n\n在 Swarm 群聊中使用 `@agent` 点名即可拉起对应成员接力回复。",
    user_md: "# USER.md — 操作者档案\n\n- 偏好简洁中文汇报。\n- 下载工具: aria2 (:6800)，网关: Magpie (:3425)，控制面: Herdr。",
    memory_md: "# MEMORY.md — 自动同步长期记忆\n\n- [架构偏好] (置顶) 前端 UI 由主控直写，非 UI Rust 后端优先委托 Codex。\n",
    docs_dir: "Mock:/AppData/local.hub.panel/orchestrator",
  },
};

function emitMock(eventName, payload) {
  const set = mockEventListeners.get(eventName);
  if (!set) return;
  for (const cb of set) {
    cb({ payload });
  }
}

function ensureMockTicker() {
  if (mockIntervalStarted) return;
  mockIntervalStarted = true;
  setInterval(() => {
    for (const task of mockState.aria2Tasks) {
      if (task.status === "active") {
        task.completed_length = Math.min(
          task.total_length,
          task.completed_length + task.download_speed * 1.5
        );
        task.progress_pct =
          task.total_length > 0 ? (task.completed_length / task.total_length) * 100 : 0;
        if (task.completed_length >= task.total_length) {
          task.status = "complete";
          task.download_speed = 0;
        }
      }
    }
  }, 1500);
}

async function invokeCmd(cmd, args = {}) {
  if (isTauriEnv()) {
    return tauriGlobal().core.invoke(cmd, args);
  }
  if (["herdr_stage_attachment", "herdr_read_attachment", "herdr_save_attachment", "herdr_put_attachment"].includes(cmd) ||
      (["herdr_agent_send", "herdr_continue_agent_session"].includes(cmd) && args.attachments?.length)) {
    throw new Error("浏览器预览不能上传或读取本机附件，请使用 Panel 桌面客户端。");
  }
  ensureMockTicker();
  switch (cmd) {
    case "herdr_approvals_pending":
      return [];
    case "herdr_approval_resolve":
      throw new Error("浏览器预览没有连接本地审批通道。");
    case "hub_focus_window":
      return null;
    case "hub_copy_text":
      return null;
    case "hub_get_window_state":
      return { maximized: false, focused: true };
    case "hub_pick_folder":
      return args.defaultDir ? String(args.defaultDir).trim() : "D:\\code\\selected-folder";
    case "hub_set_theme":
      return null;
    case "hub_load_config":
      return readLocalConfig();
    case "hub_save_config": {
      const merged = { ...DEFAULT_CONFIG, ...args.config };
      writeLocalConfig(merged);
      return merged;
    }
    case "magpie_get_quotas": {
      const lowest = mockState.quotas.reduce((min, item) => {
        if (item.enabled === false || item.error || item.min_remaining_pct === null || item.min_remaining_pct === undefined) {
          return min;
        }
        return min === null ? item.min_remaining_pct : Math.min(min, item.min_remaining_pct);
      }, null);
      return {
        items: mockState.quotas,
        lowest_remaining_pct: lowest,
        usage: mockState.usage,
        fetched_at_ms: Date.now(),
      };
    }
    case "magpie_get_history":
      return { items: [], rows: mockState.historyRows, raw: mockState.historyRows };
    case "magpie_list_models":
      return structuredClone(mockState.magpieModels);
    case "aria2_get_overview": {
      const active = mockState.aria2Tasks.filter((t) => t.status === "active");
      const waiting = mockState.aria2Tasks.filter((t) => t.status === "waiting" || t.status === "paused");
      const stopped = mockState.aria2Tasks.filter((t) => t.status === "complete" || t.status === "removed" || t.status === "error");
      const dl = active.reduce((acc, t) => acc + t.download_speed, 0);
      const ul = active.reduce((acc, t) => acc + t.upload_speed, 0);
      return {
        stat: {
          download_speed: dl,
          upload_speed: ul,
          num_active: active.length,
          num_waiting: waiting.length,
          num_stopped: stopped.length,
        },
        active,
        waiting,
        stopped,
      };
    }
    case "aria2_add_uri": {
      const uri = String(args.uri || "").trim();
      if (!uri) throw new Error("下载链接不能为空");
      const gid = Math.random().toString(16).slice(2, 18);
      const seg = uri.split("?")[0].split("/").filter(Boolean).pop() || `download-${gid.slice(0, 6)}`;
      const dir = args.dir || "D:/Downloads";
      mockState.aria2Tasks.unshift({
        gid,
        status: "active",
        name: seg,
        file_path: `${dir}/${seg}`,
        dir,
        total_length: 524288000,
        completed_length: 10485760,
        download_speed: 6291456,
        upload_speed: 65536,
        connections: Number(args.split || 8),
        progress_pct: 2.0,
        error_message: null,
      });
      return gid;
    }
    case "aria2_set_global_options":
      return "OK";
    case "aria2_open_file":
    case "aria2_reveal_in_folder":
      throw new Error("浏览器预览模式无法调用系统打开文件，请在 Tauri 客户端中使用。");
    case "aria2_control": {
      const { action, gid } = args;
      const idx = mockState.aria2Tasks.findIndex((t) => t.gid === gid);
      if (action === "pauseAll") {
        for (const t of mockState.aria2Tasks) {
          if (t.status === "active") {
            t.status = "paused";
            t.download_speed = 0;
          }
        }
        return "OK";
      }
      if (idx === -1) return "OK";
      const task = mockState.aria2Tasks[idx];
      if (action === "pause") {
        task.status = "paused";
        task.download_speed = 0;
      } else if (action === "unpause") {
        task.status = "active";
        task.download_speed = 8388608;
      } else if (action === "remove" || action === "removeDownloadResult") {
        mockState.aria2Tasks.splice(idx, 1);
      }
      return gid;
    }
    case "herdr_agent_list":
      return mockState.agentSessions;
    case "herdr_agent_create": {
      const now = Date.now();
      const session = {
        id: `chat-${now % 100000}`,
        agent: String(args.agent || "pi"),
        cwd: String(args.cwd || "D:\\code\\mock"),
        agent_session_id: `hub-${now % 1000000}`,
        model: args.model ?? null,
        thinking: args.thinking ?? null,
        title: args.title || `${args.agent} · mock`,
        created_ms: now,
        updated_ms: now,
      };
      mockState.agentSessions.unshift(session);
      return session;
    }
    case "herdr_agent_delete":
      mockState.agentSessions = mockState.agentSessions.filter((s) => s.id !== args.id);
      return null;
    case "herdr_agent_rename": {
      const s = mockState.agentSessions.find((x) => x.id === args.id);
      if (s) s.title = String(args.title || s.title);
      return null;
    }
    case "herdr_agent_send": {
      const sid = args.sessionId;
      const sess = mockState.agentSessions.find((x) => x.id === sid);
      if (sess) { sess.model = args.model ?? sess.model; sess.thinking = args.thinking ?? sess.thinking; sess.updated_ms = Date.now(); }
      setTimeout(() => {
        emitMock("herdr-log", {
          session_id: sid,
          seq: null,
          kind: "prompt",
          content: String(args.prompt || ""),
          timestamp_ms: Date.now(),
        });
        emitMock("herdr-log", {
          session_id: sid,
          seq: null,
          kind: "assistant",
          content: `[Mock] 已收到：${String(args.prompt || "").slice(0, 40)}（模型 ${args.model || sess?.model || "默认"} / 思考 ${args.thinking || sess?.thinking || "默认"}）`,
          timestamp_ms: Date.now(),
          raw: { agent_meta: { model: args.model || "magpie/workbuddy/minimax-m3.1-flash", thinking: args.thinking || "low", cost: 0.0002, tools: [] } },
        });
      }, 400);
      return { reply: `[Mock] 已收到：${String(args.prompt || "").slice(0, 40)}`, actual_model: args.model || "magpie/workbuddy/minimax-m3.1-flash", actual_thinking: args.thinking || "low", cost_usd: 0.0002, tools: [], mode: "json" };
    }
    case "herdr_agent_slash_commands":
      return [
        { cmd: "/model", desc: "切换模型（面板处理）", panel: true },
        { cmd: "/thinking", desc: "设置思考强度（面板处理）", panel: true },
        { cmd: "/new", desc: "新建会话（面板处理）", panel: true },
        { cmd: "/compact", desc: "压缩当前上下文", panel: false, usage: "/compact [instructions]" },
        { cmd: "/session", desc: "查看当前会话统计", panel: false },
        { cmd: "/copy", desc: "复制上一条助手消息", panel: false },
        { cmd: "/export", desc: "导出会话", panel: false, usage: "/export [path]" },
        { cmd: "/name", desc: "设置会话显示名", panel: false, usage: "/name [name]" },
      ];
    case "herdr_agent_catalog": {
      const lv = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
      return {
        models: [
          { id: "magpie/workbuddy/minimax-m3.1-flash", label: "minimax-m3.1-flash", sub: "magpie · 1M", thinking: lv.slice(2) },
          { id: "magpie/workbuddy/minimax-m4", label: "minimax-m4", sub: "magpie · 1M", thinking: lv.slice(2) },
          { id: "magpie/workbuddy/deepseek-v4.1-flash", label: "deepseek-v4.1-flash", sub: "magpie · 300K", thinking: lv.slice(1) },
          { id: "magpie/codex/gpt-6.2-sol", label: "gpt-6.2-sol", sub: "magpie · 500K", thinking: lv.slice(3) },
          { id: "magpie/agy-cli/gemini-4-hydrogen", label: "gemini-4-hydrogen", sub: "magpie · 1M", thinking: lv.slice(3) },
          { id: "magpie/doubao-glm-5-3", label: "glm-5-3", sub: "magpie · 300K", thinking: lv.slice(3) },
        ],
        thinking_embedded: false,
        source: "pi --list-models (mock)",
      };
    }
    case "herdr_open_agent_native":
      throw new Error("浏览器预览模式无法唤起本地终端，请在 Tauri 桌面客户端中点击打开。");
    case "herdr_status":
      return {
        online: true,
        version: "0.1.21-mock",
        core_name: "mock-core",
        live: mockState.sessions.filter((s) => s.is_live).length,
        finished: 0,
      };
    case "herdr_list_terminals":
      return mockState.sessions;
    case "herdr_get_transcript":
      return { available: false, agent: "pi", activity: "", reason: "mock 预览无转录" };
    case "herdr_activity_scan":
      return [];
    case "herdr_list_agent_sessions":
    case "herdr_message_pages":
      return [];
    case "herdr_agent_history_delete":
      return null;
    case "herdr_list_agents":
      return [
        { agent_type: "pi", name: "Pi", available: true, enabled: true, executable: "pi", configured_model: "magpie/workbuddy/deepseek-v4.1-flash", configured_thinking: "max" },
        { agent_type: "codex", name: "Codex", available: true, enabled: true, executable: "codex", configured_model: "gpt-6.3-astra", configured_thinking: "high" },
        { agent_type: "antigravity", name: "Antigravity", available: true, enabled: true, executable: "agy", configured_model: "Gemini 4 Hydrogen (Low)", configured_thinking: null },
        { agent_type: "omp", name: "OMP", available: true, enabled: true, executable: "omp", configured_model: "magpie/workbuddy/glm-5.3-flash", configured_thinking: "high" },
        { agent_type: "claude", name: "Claude", available: true, enabled: true, executable: "claude", configured_model: null, configured_thinking: null },
        { agent_type: "dsh", name: "DSH", available: true, enabled: true, executable: "dsh", configured_model: null, configured_thinking: null },
      ];
    case "herdr_set_agent_enabled":
      return { ok: true, agent: args.agent, enabled: args.enabled };
    case "herdr_add_custom_agent":
      return { ok: true, id: String(args.name || "custom").toLowerCase().replace(/[^a-z0-9]+/g, "-") };
    case "herdr_remove_custom_agent":
      return { ok: true };
    case "herdr_get_agent_session":
      return { available: false, reason: "mock 预览无转录" };
    case "herdr_get_chat_transcript":
      return { available: false, reason: "mock 预览无转录" };
    case "herdr_continue_agent_session":
      return { reply: "mock 回复", agent_session_id: "mock", mode: "text" };
    case "herdr_get_conversation": {
      const term = mockState.sessions.find((s) => s.id === args.terminal) || {};
      const text =
        term.read_text || `Mock 终端 ${term.id || "?"} 的屏幕+历史输出。\nPS D:\\>`;
      return {
        id: term.id || "t0",
        title: term.title || "Mock 终端",
        agent_type: term.agent || "agent",
        model: term.model ?? null,
        total_turns: 1,
        turns: [
          {
            id: "turn-0",
            role: "assistant",
            timestamp: term.updated_at ?? null,
            blocks: [
              {
                block_type: "text",
                text,
                tool_use_id: null,
                tool_name: null,
                input_preview: null,
                output_preview: null,
                is_error: false,
              },
            ],
          },
        ],
      };
    }
    case "herdr_subscribe_stream": {
      const sid = args.terminal;
      setTimeout(() => {
        emitMock("herdr-log", {
          session_id: sid,
          seq: 1,
          kind: "connected",
          content: `[Mock] 已连接 herdr 终端 ${sid}`,
          timestamp_ms: Date.now(),
        });
        emitMock("herdr-log", {
          session_id: sid,
          seq: 2,
          kind: "assistant",
          content: "running cargo check --workspace (0 warnings)",
          timestamp_ms: Date.now(),
        });
      }, 150);
      return null;
    }
    case "herdr_unsubscribe_stream":
      return null;
    case "herdr_send_prompt": {
      const sid = args.terminal;
      const prompt = args.prompt;
      setTimeout(() => {
        emitMock("herdr-log", {
          session_id: sid,
          seq: Date.now(),
          kind: "assistant",
          content: `[Mock Agent 响应] 已收到指令: ${prompt}`,
          timestamp_ms: Date.now(),
        });
      }, 300);
      return { status: "working", turn: 1, wait: null };
    }
    case "herdr_run_agent": {
      const agent = String(args.agentType || "agent");
      const address = `t${(Date.now() % 90) + 10}`;
      mockState.sessions.unshift({
        id: address,
        title: `活跃终端 (${agent})`,
        agent,
        model: null,
        status: "live",
        project: args.workingDir || "D:\\code\\mock",
        is_live: true,
        updated_at: "刚刚",
        labels: { agent },
      });
      return { address };
    }
    case "herdr_running_turns":
      return [];
    case "herdr_cancel_turn":
      throw new Error("没有可停止的本地任务");
    case "herdr_interrupt":
    case "herdr_kill":
      return { ok: true };
    case "herdr_open_native":
      throw new Error("浏览器预览模式无法唤起本地终端，请在 Tauri 桌面客户端中点击打开。");
    case "herdr_rpc":
      return { ok: true };
    case "herdr_create_project": {
      const parent = String(args.parentDir || "").trim();
      const name = String(args.name || "").trim();
      if (!parent) throw new Error("父目录路径不能为空");
      if (!name || name === "." || name === ".." || /[\\/:*?"<>|]/.test(name)) {
        throw new Error("项目名称包含非法字符");
      }
      const sep = parent.includes("/") && !parent.includes("\\") ? "/" : "\\";
      const fullPath = `${parent.replace(/[\\/]+$/, "")}${sep}${name}`;
      if (mockState.folders.some((f) => String(f.path || "").toLowerCase() === fullPath.toLowerCase())) {
        throw new Error(`目标目录已存在: ${fullPath}`);
      }
      const initGit = args.initGit ?? true;
      return {
        path: fullPath,
        name,
        git_initialized: Boolean(initGit),
        git_branch: initGit ? "main" : null,
      };
    }
    case "herdr_ensure_temp_chat_dir":
      return "D:\\code\\chat-sessions";
    case "muse_load_state":
      return structuredClone(mockState.muse);
    case "muse_set_brain":
      if (args.brainModel && String(args.brainModel).trim()) {
        mockState.muse.brain_model = String(args.brainModel).trim();
      }
      if (args.brainReasoningEffort !== undefined && args.brainReasoningEffort !== null) {
        const clean = String(args.brainReasoningEffort).trim();
        mockState.muse.brain_reasoning_effort = clean || null;
      }
      if (args.brainAgent) mockState.muse.brain_agent = args.brainAgent;
      if (args.brainTerminalId !== undefined) mockState.muse.brain_terminal_id = args.brainTerminalId || null;
      return structuredClone(mockState.muse);
    case "muse_clear_chat":
      mockState.muse.messages = [];
      return structuredClone(mockState.muse);
    case "muse_ask_brain": {
      const userMsg = {
        id: `m-u-${Date.now()}`,
        role: "user",
        content: String(args.message || ""),
        plan: null,
        mission_id: null,
        timestamp_ms: Date.now(),
      };
      mockState.muse.messages.push(userMsg);
      const replyMsg = {
        id: `m-b-${Date.now() + 1}`,
        role: "muse",
        content: `已收到你的目标：**${userMsg.content}**。\n\n以下是我为你拆解好的执行草案，你可以勾选、改派 Agent 或编辑指令后点击 **「确认派发」**：`,
        plan: {
          summary: userMsg.content.slice(0, 60),
          status: "draft",
          steps: [
            {
              id: `st-${Date.now()}-1`,
              title: "由 Codex 执行代码检查或实现",
              kind: "agent",
              target: "codex",
              payload: `针对目标「${userMsg.content}」检查相关代码并给出改动方案`,
              interval_minutes: null,
              enabled: true,
              status: "pending",
              ref_id: null,
              result: null,
              error: null,
            },
            {
              id: `st-${Date.now()}-2`,
              title: "记录本次核心偏好",
              kind: "memory",
              target: "任务偏好",
              payload: `曾统筹目标：${userMsg.content.slice(0, 80)}`,
              interval_minutes: null,
              enabled: false,
              status: "pending",
              ref_id: null,
              result: null,
              error: null,
            },
          ],
        },
        mission_id: null,
        timestamp_ms: Date.now() + 1,
      };
      mockState.muse.messages.push(replyMsg);
      emitMock("hub-muse-updated", mockState.muse);
      return {
        state: structuredClone(mockState.muse),
        message: structuredClone(replyMsg),
        connection_id: mockState.muse.brain_terminal_id,
      };
    }
    case "muse_dispatch_plan": {
      const plan = structuredClone(args.plan || { summary: "", steps: [], status: "dispatched" });
      plan.status = "dispatched";
      for (const step of plan.steps) {
        if (!step.enabled) {
          step.status = "skipped";
          continue;
        }
        if (step.kind === "memory") {
          const mem = {
            id: `mem-${Date.now()}`,
            tag: step.target || "记忆",
            content: step.payload || "",
            pinned: false,
            created_at_ms: Date.now(),
          };
          mockState.muse.memories.unshift(mem);
          step.status = "done";
          step.ref_id = mem.id;
        } else if (step.kind === "schedule") {
          const sched = {
            id: `sched-${Date.now()}`,
            name: step.title || "定时任务",
            kind: "agent",
            target: step.target || mockState.muse.brain_agent,
            payload: step.payload || "",
            interval_minutes: Math.max(1, Number(step.interval_minutes) || 60),
            enabled: true,
            last_run_ms: null,
            next_run_ms: Date.now() + Math.max(1, Number(step.interval_minutes) || 60) * 60_000,
            last_status: "已调度",
          };
          mockState.muse.schedules.unshift(sched);
          step.status = "done";
          step.ref_id = sched.id;
        } else {
          step.status = step.kind === "aria2" ? "done" : "dispatched";
          step.ref_id = mockState.sessions.find((s) => s.is_live && s.agent === step.target)?.id || "cdx-live-0001";
        }
      }
      const msg = mockState.muse.messages.find((m) => m.id === args.messageId);
      if (msg) msg.plan = plan;
      mockState.muse.missions.unshift({
        id: `mis-${Date.now()}`,
        goal: plan.summary || "Muse 调度任务",
        status: "active",
        steps: plan.steps,
        created_at_ms: Date.now(),
        updated_at_ms: Date.now(),
      });
      emitMock("hub-muse-updated", mockState.muse);
      return structuredClone(mockState.muse);
    }
    case "muse_cancel_plan": {
      const msg = mockState.muse.messages.find((m) => m.id === args.messageId);
      if (msg?.plan) msg.plan.status = "cancelled";
      return structuredClone(mockState.muse);
    }
    case "muse_add_memory": {
      mockState.muse.memories.unshift({
        id: `mem-${Date.now()}`,
        tag: args.tag || "笔记",
        content: args.content || "",
        pinned: Boolean(args.pinned),
        created_at_ms: Date.now(),
      });
      return structuredClone(mockState.muse);
    }
    case "muse_delete_memory": {
      mockState.muse.memories = mockState.muse.memories.filter((m) => m.id !== args.id);
      return structuredClone(mockState.muse);
    }
    case "muse_toggle_memory_pin": {
      const mem = mockState.muse.memories.find((m) => m.id === args.id);
      if (mem) mem.pinned = !mem.pinned;
      return structuredClone(mockState.muse);
    }
    case "muse_upsert_schedule": {
      const idx = args.id ? mockState.muse.schedules.findIndex((s) => s.id === args.id) : -1;
      const item = {
        id: args.id || `sched-${Date.now()}`,
        name: args.name || "定时任务",
        kind: args.kind || "agent",
        target: args.target || "antigravity",
        payload: args.payload || "",
        interval_minutes: Math.max(1, Number(args.intervalMinutes) || 60),
        enabled: args.enabled !== false,
        last_run_ms: null,
        next_run_ms: Date.now() + Math.max(1, Number(args.intervalMinutes) || 60) * 60_000,
        last_status: "已创建",
      };
      if (idx >= 0) mockState.muse.schedules[idx] = item;
      else mockState.muse.schedules.unshift(item);
      return structuredClone(mockState.muse);
    }
    case "muse_delete_schedule": {
      mockState.muse.schedules = mockState.muse.schedules.filter((s) => s.id !== args.id);
      return structuredClone(mockState.muse);
    }
    case "muse_toggle_schedule": {
      const s = mockState.muse.schedules.find((x) => x.id === args.id);
      if (s) s.enabled = Boolean(args.enabled);
      return structuredClone(mockState.muse);
    }
    case "muse_run_schedule_now": {
      const s = mockState.muse.schedules.find((x) => x.id === args.id);
      if (s) {
        s.last_run_ms = Date.now();
        s.last_status = "已触发 (Mock)";
      }
      return structuredClone(mockState.muse);
    }
    case "muse_update_profile": {
      if (args.name && String(args.name).trim()) mockState.muse.chief_name = String(args.name).trim();
      if (args.avatar !== undefined && args.avatar !== null) mockState.muse.chief_avatar = String(args.avatar).trim();
      return structuredClone(mockState.muse);
    }
    case "muse_read_docs":
      return structuredClone(mockState.docs);
    case "muse_write_doc": {
      const map = { "SOUL.md": "soul_md", "AGENTS.md": "agents_md", "USER.md": "user_md", "MEMORY.md": "memory_md" };
      const k = map[args.docName];
      if (k) mockState.docs[k] = String(args.content ?? "");
      return structuredClone(mockState.docs);
    }
    case "hive_start":
    case "hive_message":
      throw new Error("浏览器预览不执行任务，请使用桌面版面板。");
    case "swarm_create_room": {
      const labels = { antigravity: "Antigravity", codex: "Codex", pi: "Pi", "custom:omp": "OMP", omp: "OMP" };
      const modelMap = args.memberModels || {};
      const room = {
        id: `room-${Date.now()}`,
        title: String(args.title || "新协作群").trim(),
        goal: "",
        project_dir: String(args.projectDir || mockState.folders[0]?.path || "").trim(),
        relay_enabled: true,
        created_at_ms: Date.now(),
        updated_at_ms: Date.now(),
        members: (args.members || ["antigravity", "codex"]).map((m) => ({
          agent_type: m,
          display_name: labels[m] || m,
          role: "群聊成员",
          model: modelMap[m] || null,
          reasoning_effort: null,
          terminal_id: null,
          status: "waiting",
        })),
        messages: [],
      };
      mockState.muse.swarm_rooms.unshift(room);
      return structuredClone(mockState.muse);
    }
    case "swarm_delete_room": {
      mockState.muse.swarm_rooms = mockState.muse.swarm_rooms.filter((r) => r.id !== args.roomId);
      return structuredClone(mockState.muse);
    }
    case "swarm_add_member": {
      const r = mockState.muse.swarm_rooms.find((x) => x.id === args.roomId);
      const labels = { antigravity: "Antigravity", codex: "Codex", pi: "Pi", "custom:omp": "OMP", omp: "OMP" };
      if (r && !r.members.some((m) => m.agent_type === args.agentType)) {
        r.members.push({
          agent_type: args.agentType,
          display_name: labels[args.agentType] || args.agentType,
          role: args.role || "群聊成员",
          model: args.model || null,
          reasoning_effort: null,
          terminal_id: null,
          status: "waiting",
        });
      }
      return structuredClone(mockState.muse);
    }
    case "swarm_remove_member": {
      const r = mockState.muse.swarm_rooms.find((x) => x.id === args.roomId);
      if (r) r.members = r.members.filter((m) => m.agent_type !== args.agentType);
      return structuredClone(mockState.muse);
    }
    case "swarm_set_member_model": {
      const r = mockState.muse.swarm_rooms.find((x) => x.id === args.roomId);
      const m = r?.members.find((x) => x.agent_type === args.agentType);
      if (m) m.model = args.model ? String(args.model).trim() : null;
      return structuredClone(mockState.muse);
    }
    case "swarm_set_member_reasoning": {
      const r = mockState.muse.swarm_rooms.find((x) => x.id === args.roomId);
      const m = r?.members.find((x) => x.agent_type === args.agentType);
      if (m) {
        const clean = args.reasoningEffort != null ? String(args.reasoningEffort).trim() : "";
        m.reasoning_effort = clean || null;
      }
      return structuredClone(mockState.muse);
    }
    case "swarm_set_project_dir": {
      const r = mockState.muse.swarm_rooms.find((x) => x.id === args.roomId);
      if (r) {
        r.project_dir = String(args.projectDir || "").trim();
        for (const m of r.members) m.terminal_id = null;
      }
      return structuredClone(mockState.muse);
    }
    case "swarm_set_goal": {
      const r = mockState.muse.swarm_rooms.find((x) => x.id === args.roomId);
      if (r) {
        r.goal = String(args.goal || "").trim();
        r.updated_at_ms = Date.now();
      }
      return structuredClone(mockState.muse);
    }
    case "swarm_toggle_relay": {
      const r = mockState.muse.swarm_rooms.find((x) => x.id === args.roomId);
      if (r) r.relay_enabled = Boolean(args.enabled);
      return structuredClone(mockState.muse);
    }
    case "swarm_clear_room": {
      const r = mockState.muse.swarm_rooms.find((x) => x.id === args.roomId);
      if (r) {
        r.messages = [];
        for (const m of r.members) m.terminal_id = null;
      }
      return structuredClone(mockState.muse);
    }
    case "swarm_post_message": {
      const r = mockState.muse.swarm_rooms.find((x) => x.id === args.roomId);
      if (r) {
        const content = String(args.content || "");
        r.messages.push({
          id: `sm-u-${Date.now()}`,
          sender_type: "user",
          sender_name: "你",
          agent_type: null,
          content,
          mentions: [],
          proactive: false,
          timestamp_ms: Date.now(),
        });
        const first = r.members.find((m) => content.toLowerCase().includes(`@${m.display_name.toLowerCase()}`)) || r.members[0];
        if (first) {
          r.messages.push({
            id: `sm-a-${Date.now() + 1}`,
            sender_type: "agent",
            sender_name: first.display_name,
            agent_type: first.agent_type,
            content: `[Mock · ${first.model || "默认模型"}] 在独立上下文中收到「${content.slice(0, 48)}」。${r.relay_enabled && r.members.length > 1 ? `@${r.members[1].display_name} 也来看看这部分细节！` : ""}`,
            mentions: [],
            proactive: false,
            timestamp_ms: Date.now() + 10,
          });
          if (r.relay_enabled && r.members.length > 1) {
            const second = r.members[1];
            r.messages.push({
              id: `sm-r-${Date.now() + 2}`,
              sender_type: "agent",
              sender_name: second.display_name,
              agent_type: second.agent_type,
              content: `[Mock 主动接力 · ${second.model || "默认模型"}] @${first.display_name} 收到，我已在共享目录检查并准备补充验证。`,
              mentions: [first.agent_type],
              proactive: true,
              timestamp_ms: Date.now() + 30,
            });
          }
        }
        r.updated_at_ms = Date.now();
      }
      return structuredClone(mockState.muse);
    }
    case "swarm_proactive_ping": {
      const r = mockState.muse.swarm_rooms.find((x) => x.id === args.roomId);
      const m = r?.members.find((x) => x.agent_type === args.agentType);
      if (r && m) {
        r.messages.push({
          id: `sm-p-${Date.now()}`,
          sender_type: "agent",
          sender_name: m.display_name,
          agent_type: m.agent_type,
          content: `[主动发言 · ${m.display_name} / ${m.model || "默认模型"}] 已检查共享目录 \`${r.project_dir || "默认工作区"}\` 中的进度与看板上下文，独立上下文就绪，可随时协作。`,
          mentions: [],
          proactive: true,
          timestamp_ms: Date.now(),
        });
      }
      return structuredClone(mockState.muse);
    }
    default:
      throw new Error(`未知命令: ${cmd}`);
  }
}

export const api = {
  pendingApprovals: () => invokeCmd("herdr_approvals_pending"),
  resolveApproval: (sessionId, key, allow, session = false) => invokeCmd("herdr_approval_resolve", { sessionId, key, allow, session }),
  loadConfig: () => invokeCmd("hub_load_config"),
  copyText: (text) => invokeCmd("hub_copy_text", { text }),
  saveConfig: (config) => invokeCmd("hub_save_config", { config }),
  getMagpieQuotas: (baseUrl, token) =>
    invokeCmd("magpie_get_quotas", { baseUrl, token }),
  getMagpieHistory: (baseUrl, token) =>
    invokeCmd("magpie_get_history", { baseUrl, token }),
  magpieListModels: (baseUrl = null, token = null) =>
    invokeCmd("magpie_list_models", { baseUrl, token }),
  getAria2Overview: (rpcUrl, secret) =>
    invokeCmd("aria2_get_overview", { rpcUrl, secret }),
  addAria2Uri: (rpcUrl, secret, uri, dir = null, split = null) =>
    invokeCmd("aria2_add_uri", { rpcUrl, secret, uri, dir, split }),
  setAria2GlobalOptions: (rpcUrl, secret, dir = null, split = null) =>
    invokeCmd("aria2_set_global_options", { rpcUrl, secret, dir, split }),
  openAria2File: (path) => invokeCmd("aria2_open_file", { path }),
  revealAria2InFolder: (path) => invokeCmd("aria2_reveal_in_folder", { path }),
  controlAria2: (rpcUrl, secret, action, gid = "") =>
    invokeCmd("aria2_control", { rpcUrl, secret, action, gid }),
  herdrAgentList: () => invokeCmd("herdr_agent_list"),
  herdrAgentFork: (sessionId, title) => invokeCmd("herdr_agent_fork", { sessionId, title }),
  listAgents: () => invokeCmd("herdr_list_agents"),
  setAgentEnabled: (agent, enabled) => invokeCmd("herdr_set_agent_enabled", { agent, enabled }),
  addCustomAgent: (name, command) => invokeCmd("herdr_add_custom_agent", { name, command }),
  removeCustomAgent: (agent) => invokeCmd("herdr_remove_custom_agent", { agent }),
  herdrAgentCreate: (agent, cwd, title = null, model = null, thinking = null) =>
    invokeCmd("herdr_agent_create", { agent, cwd, title, model, thinking }),
  herdrAgentDelete: (id) => invokeCmd("herdr_agent_delete", { id }),
  herdrAgentHistoryDelete: (path) => invokeCmd("herdr_agent_history_delete", { path }),
  herdrAgentRename: (id, title) => invokeCmd("herdr_agent_rename", { id, title }),
  stageAttachment: (name, data) => invokeCmd("herdr_stage_attachment", { name, data }),
  readAttachment: (id) => invokeCmd("herdr_read_attachment", { id }),
  saveAttachment: (id) => invokeCmd("herdr_save_attachment", { id }),
  putAttachment: (terminal, id) => invokeCmd("herdr_put_attachment", { terminal, id }),
  herdrAgentSend: (sessionId, prompt, model = null, thinking = null, attachments = null, approvalMode = null) =>
    invokeCmd("herdr_agent_send", { sessionId, prompt, model, thinking, attachments, approvalMode }),
  herdrAgentCatalog: (agent) => invokeCmd("herdr_agent_catalog", { agent }),
  herdrAgentSlashCommands: (agent) => invokeCmd("herdr_agent_slash_commands", { agent }),
  herdrOpenAgentNative: (session) => invokeCmd("herdr_open_agent_native", { session }),
  herdrStatus: () => invokeCmd("herdr_status"),
  listHerdrTerminals: (all = false) => invokeCmd("herdr_list_terminals", { all }),
  getHerdrConversation: (terminal) => invokeCmd("herdr_get_conversation", { terminal }),
  getHerdrTranscript: (terminal) => invokeCmd("herdr_get_transcript", { terminal }),
  scanHerdrActivity: () => invokeCmd("herdr_activity_scan"),
  listAgentSessions: (agent = null, limit = 0) => invokeCmd("herdr_list_agent_sessions", { agent, limit }),
  herdrMessagePages: (requests, query = null) => invokeCmd("herdr_message_pages", { requests, query }),
  getAgentSession: (path, limit = null, snapshotEnd = null) => invokeCmd("herdr_get_agent_session", { path, limit, snapshotEnd }),
  getChatTranscript: (sessionId, limit = null, snapshotEnd = null) => invokeCmd("herdr_get_chat_transcript", { sessionId, limit, snapshotEnd }),
  continueAgentSession: (path, prompt, model = null, thinking = null, attachments = null, approvalMode = null) =>
    invokeCmd("herdr_continue_agent_session", { path, prompt, model, thinking, attachments, approvalMode }),
  sendHerdrPrompt: (terminal, prompt, wait = false, timeoutSecs = null) =>
    invokeCmd("herdr_send_prompt", { terminal, prompt, wait, timeoutSecs }),
  runHerdrAgent: (agentType, workingDir = null, model = null, wait = false) =>
    invokeCmd("herdr_run_agent", { agentType, workingDir, model, wait }),
  runningHerdrTurns: () => invokeCmd("herdr_running_turns"),
  steerHerdrTurn: (sessionId, runId, text) => invokeCmd("herdr_steer_turn", { sessionId, runId, text }),
  cancelHerdrTurn: (sessionId, runId) => invokeCmd("herdr_cancel_turn", { sessionId, runId }),
  interruptHerdr: (terminal) => invokeCmd("herdr_interrupt", { terminal }),
  killHerdr: (terminal) => invokeCmd("herdr_kill", { terminal }),
  subscribeHerdrStream: (terminal) => invokeCmd("herdr_subscribe_stream", { terminal }),
  unsubscribeHerdrStream: () => invokeCmd("herdr_unsubscribe_stream"),
  openHerdrNative: (terminal) => invokeCmd("herdr_open_native", { terminal }),
  createProject: ({ parentDir, name, initGit = true, createReadme = true }) =>
    invokeCmd("herdr_create_project", { parentDir, name, initGit, createReadme }),
  pickFolder: (defaultDir = null) => invokeCmd("hub_pick_folder", { defaultDir }),
  projectFilesPick: (project) => invokeCmd("project_files_pick", { project }),
  projectFilesList: (token, relative) => invokeCmd("project_files_list", { token, relative }),
  projectFilesPreview: (token, relative) => invokeCmd("project_files_preview", { token, relative }),
  projectFilesRevoke: (token) => invokeCmd("project_files_revoke", { token }),
  ensureTempChatDir: () => invokeCmd("herdr_ensure_temp_chat_dir"),
  museLoadState: () => invokeCmd("muse_load_state"),
  museSetBrain: (brainModel = null, brainReasoningEffort = null, brainAgent = null, brainTerminalId = null) =>
    invokeCmd("muse_set_brain", { brainModel, brainReasoningEffort, brainAgent, brainTerminalId }),
  museClearChat: () => invokeCmd("muse_clear_chat"),
  museAskBrain: (message, liveContext = null) =>
    invokeCmd("muse_ask_brain", { message, liveContext }),
  museDispatchPlan: (messageId, plan) =>
    invokeCmd("muse_dispatch_plan", { messageId, plan }),
  museCancelPlan: (messageId) =>
    invokeCmd("muse_cancel_plan", { messageId }),
  museAddMemory: (tag, content, pinned = false) =>
    invokeCmd("muse_add_memory", { tag, content, pinned }),
  museDeleteMemory: (id) =>
    invokeCmd("muse_delete_memory", { id }),
  museToggleMemoryPin: (id) =>
    invokeCmd("muse_toggle_memory_pin", { id }),
  museUpsertSchedule: ({ id = null, name, kind = "agent", target, payload, intervalMinutes = 60, enabled = true }) =>
    invokeCmd("muse_upsert_schedule", { id, name, kind, target, payload, intervalMinutes, enabled }),
  museDeleteSchedule: (id) =>
    invokeCmd("muse_delete_schedule", { id }),
  museToggleSchedule: (id, enabled) =>
    invokeCmd("muse_toggle_schedule", { id, enabled }),
  museRunScheduleNow: (id) =>
    invokeCmd("muse_run_schedule_now", { id }),
  museUpdateProfile: (name, avatar = null) =>
    invokeCmd("muse_update_profile", { name, avatar }),
  museReadDocs: () => invokeCmd("muse_read_docs"),
  museWriteDoc: (docName, content) =>
    invokeCmd("muse_write_doc", { docName, content }),
  hiveStart: (requestId, goal, mode, members, projectDir, origin) =>
    invokeCmd("hive_start", { requestId, goal, mode, members, projectDir, origin }),
  hiveMessage: (roomId, requestId, content, target) =>
    invokeCmd("hive_message", { roomId, requestId, content, target }),
  swarmCreateRoom: (title, members = [], memberModels = null, projectDir = null) =>
    invokeCmd("swarm_create_room", { title, members, memberModels, projectDir }),
  swarmDeleteRoom: (roomId) =>
    invokeCmd("swarm_delete_room", { roomId }),
  swarmAddMember: (roomId, agentType, role = null, model = null) =>
    invokeCmd("swarm_add_member", { roomId, agentType, role, model }),
  swarmRemoveMember: (roomId, agentType) =>
    invokeCmd("swarm_remove_member", { roomId, agentType }),
  swarmSetMemberModel: (roomId, agentType, model = null) =>
    invokeCmd("swarm_set_member_model", { roomId, agentType, model }),
  swarmSetMemberReasoning: (roomId, agentType, reasoningEffort = null) =>
    invokeCmd("swarm_set_member_reasoning", { roomId, agentType, reasoningEffort }),
  swarmSetProjectDir: (roomId, projectDir) =>
    invokeCmd("swarm_set_project_dir", { roomId, projectDir }),
  swarmSetGoal: (roomId, goal) =>
    invokeCmd("swarm_set_goal", { roomId, goal }),
  swarmToggleRelay: (roomId, enabled) =>
    invokeCmd("swarm_toggle_relay", { roomId, enabled }),
  swarmClearRoom: (roomId) =>
    invokeCmd("swarm_clear_room", { roomId }),
  swarmPostMessage: (roomId, content, liveContext = null) =>
    invokeCmd("swarm_post_message", { roomId, content, liveContext }),
  swarmProactivePing: (roomId, agentType, liveContext = null) =>
    invokeCmd("swarm_proactive_ping", { roomId, agentType, liveContext }),

  async listen(eventName, handler) {
    if (isTauriEnv() && tauriGlobal().event?.listen) {
      return tauriGlobal().event.listen(eventName, handler);
    }
    let set = mockEventListeners.get(eventName);
    if (!set) {
      set = new Set();
      mockEventListeners.set(eventName, set);
    }
    set.add(handler);
    return () => set.delete(handler);
  },

  async windowMinimize() {
    if (isTauriEnv() && tauriGlobal().window?.getCurrentWindow) {
      await tauriGlobal().window.getCurrentWindow().minimize();
    }
  },
  async windowToggleMaximize() {
    if (isTauriEnv() && tauriGlobal().window?.getCurrentWindow) {
      await tauriGlobal().window.getCurrentWindow().toggleMaximize();
    }
  },
  async windowCloseToTray() {
    if (isTauriEnv() && tauriGlobal().window?.getCurrentWindow) {
      await tauriGlobal().window.getCurrentWindow().close();
    }
  },
  async focusWindow() {
    if (isTauriEnv()) {
      await invokeCmd("hub_focus_window").catch(() => {});
    }
  },
  async getWindowState() {
    return invokeCmd("hub_get_window_state").catch(() => ({ maximized: false, focused: true }));
  },
  async setNativeTheme(dark) {
    return invokeCmd("hub_set_theme", { dark: Boolean(dark) }).catch(() => {});
  },
};
