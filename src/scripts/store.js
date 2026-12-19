const LS_CONFIG_KEY = "hub_panel_config_v1";

export const DEFAULT_CONFIG = {
  herdr_hc_path: "",
  agent_disabled: [],
  custom_agents: [],
  magpie_url: "http://127.0.0.1:3425",
  magpie_token: "magpie",
  aria2_rpc_url: "http://127.0.0.1:6800/jsonrpc",
  aria2_secret: "",
  aria2_download_dir: "",
  aria2_split: 16,
  theme: "auto",
};

const listeners = new Set();

export const store = {
  config: { ...DEFAULT_CONFIG },
  activeView: "herdr",
  windowVisible: true,
  ui: {
    maximized: false,
    focused: true,
  },
  herdr: {
    online: false,
    error: "",
    failedChecks: 0,
    terminalError: "",
    heartbeatError: "",
    eventsError: "",
    sessions: [],
    agents: [],
    agentSessions: [],
    selectedSessionId: null,
    logsBySession: new Map(),
    wsStatus: "idle",
  },
  magpie: {
    online: false,
    error: "",
    items: [],
    models: [],
    modelsFetchedAtMs: 0,
    lowestRemainingPct: null,
    usage: null,
    history: [],
    fetchedAtMs: 0,
    showDisabled: false,
  },
  aria2: {
    online: false,
    error: "",
    stat: {
      download_speed: 0,
      upload_speed: 0,
      num_active: 0,
      num_waiting: 0,
      num_stopped: 0,
    },
    active: [],
    waiting: [],
    stopped: [],
    filter: "all",
  },
  muse: {
    chief_name: "中枢",
    chief_avatar: "assets/gijinka/agy.png",
    brain_model: "agy-cli/gemini-4-hydrogen",
    brain_reasoning_effort: null,
    brain_agent: "antigravity",
    brain_terminal_id: null,
    messages: [],
    missions: [],
    memories: [],
    schedules: [],
    swarm_rooms: [],
    docs: {
      soul_md: "",
      agents_md: "",
      user_md: "",
      memory_md: "",
      docs_dir: "",
    },
    streamingText: "",
    thinking: false,
    swarmStreaming: {},
    delegateFeed: [],
  },
};

export function subscribeStore(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notifyStore(topic = "all") {
  for (const fn of listeners) {
    try {
      fn(topic, store);
    } catch (err) {
      console.error("store listener error", err);
    }
  }
}

export function readLocalConfig() {
  try {
    const raw = localStorage.getItem(LS_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function writeLocalConfig(cfg) {
  try {
    localStorage.setItem(LS_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota errors in restricted WebView contexts
  }
}

export async function savePartialConfig(api, patch) {
  const next = { ...store.config, ...patch };
  const saved = await api.saveConfig(next);
  store.config = saved;
  writeLocalConfig(saved);
  notifyStore("config");
  return saved;
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

export function formatSpeed(bytesPerSec) {
  return `${formatBytes(bytesPerSec)}/s`;
}

export function formatTime(ms) {
  const d = new Date(ms || Date.now());
  return d.toTimeString().slice(0, 8);
}

export function formatCompactNumber(num) {
  const n = Number(num) || 0;
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
