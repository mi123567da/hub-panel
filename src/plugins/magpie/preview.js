// Local browser preview only. Never connects to the native service.
const mockState={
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
};

export function preview(cmd,args) {
  switch(cmd) {
    case "quotas": {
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
    case "history":
      return { items: [], rows: mockState.historyRows, raw: mockState.historyRows };
    case "test":
    case "models":
      return structuredClone(mockState.magpieModels);
    default: throw Error("预览不支持此命令");
  }
}
