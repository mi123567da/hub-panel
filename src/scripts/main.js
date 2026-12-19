import { initChatDisplay } from "./chat-display.js";
import { api, isTauriEnv } from "./api.js";
import {
  DEFAULT_CONFIG,
  escapeHtml,
  formatSpeed,
  notifyStore,
  savePartialConfig,
  store,
  subscribeStore,
  writeLocalConfig,
} from "./store.js";
import { renderHighlightedMatch } from "./ui-utils.js";
import { initAria2View } from "./views/aria2.js";
import { initHerdrView, isShellSession } from "./views/herdr.js";
import { initMagpieView } from "./views/magpie.js";

const THEME_ORDER = ["auto", "light", "dark"];
const THEME_META = {
  auto: {
    label: "主题：跟随系统",
    svg: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="4" width="18" height="12" rx="2"/><line x1="8" y1="20" x2="16" y2="20"/><line x1="12" y1="16" x2="12" y2="20"/></svg>`,
  },
  light: {
    label: "主题：浅色瓷白",
    svg: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`,
  },
  dark: {
    label: "主题：深色曜石",
    svg: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`,
  },
};

// Suppress the WebView's native context menu; right-click is handled by
// the app's own menus. Editable fields keep the native copy/paste menu.
document.addEventListener(
  "contextmenu",
  (e) => {
    if (e.target instanceof Element && e.target.closest("input, textarea, [contenteditable]")) return;
    e.preventDefault();
  },
  true
);

function initSettingsView(container, onSaved, onThemePick) {
  container.innerHTML = `
    <div class="view-header">
      <div class="view-title-group">
        <span class="view-title">设置</span>
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        <span id="settings-save-tip" style="font-size:12px;color:var(--success);"></span>
        <button class="btn btn-sm" id="settings-reset-btn">恢复默认端口</button>
        <button class="btn btn-sm btn-primary" id="settings-save-btn">保存并立即刷新</button>
      </div>
    </div>

    <div class="view-scroll">
      <div class="card" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
        <div>
          <div class="quota-provider" style="font-size:14px;">外观主题</div>
          <div class="account-note" style="padding:2px 0 0;">瓷白蓝金（浅色）/ 深海曜石（暗色），同步切换 Windows 原生窗口材质</div>
        </div>
        <div class="theme-segmented" id="settings-theme-seg" role="group" aria-label="外观主题">
          <button type="button" class="theme-seg-btn" data-theme-opt="auto">跟随系统</button>
          <button type="button" class="theme-seg-btn" data-theme-opt="light">浅色瓷白</button>
          <button type="button" class="theme-seg-btn" data-theme-opt="dark">深色曜石</button>
        </div>
      </div>

      <section id="settings-chat-display" class="card">
        <div class="quota-card-head"><span class="quota-account">聊天与权限</span><small>更改后自动保存到本机</small></div>
      </section>
      <form id="settings-form" class="settings-grid">
        <div class="card">
          <div class="quota-card-head">
            <span class="quota-account">Herdr Core</span>
            <span class="tag">本地 hc · 自动探测</span>
          </div>
          <div class="form-field">
            <label for="cfg-herdr-hc-path">hc 可执行文件路径（留空自动探测）</label>
            <input class="input input-mono" id="cfg-herdr-hc-path" name="herdr_hc_path" type="text" placeholder="例如 C:\\Users\\you\\AppData\\Local\\Programs\\herdr-core\\hc.exe" />
          </div>
        </div>

        <div class="card">
          <div class="quota-card-head">
            <span class="quota-account">Magpie Gateway</span>
            <span class="tag">默认 :3425</span>
          </div>
          <div class="form-field">
            <label for="cfg-magpie-url">服务地址 (Base URL)</label>
            <input class="input input-mono" id="cfg-magpie-url" name="magpie_url" type="url" />
          </div>
          <div class="form-field">
            <label for="cfg-magpie-token">API Token</label>
            <input class="input input-mono" id="cfg-magpie-token" name="magpie_token" type="password" placeholder="默认 magpie" />
          </div>
        </div>

        <div class="card">
          <div class="quota-card-head">
            <span class="quota-account">aria2 JSON-RPC</span>
            <span class="tag">默认 :6800</span>
          </div>
          <div class="form-field">
            <label for="cfg-aria2-url">RPC 地址</label>
            <input class="input input-mono" id="cfg-aria2-url" name="aria2_rpc_url" type="url" />
          </div>
          <div class="form-field">
            <label for="cfg-aria2-secret">rpc-secret（仅由 Rust 后端注入）</label>
            <input class="input input-mono" id="cfg-aria2-secret" name="aria2_secret" type="password" placeholder="留空表示未启用 secret" />
          </div>
        </div>

        <div class="card" style="grid-column: 1 / -1;">
          <div class="quota-card-head">
            <span class="quota-account">Agent 接入管理</span>
            <span class="tag">启用 / 停用</span>
          </div>
          <div id="settings-agents-list" class="agent-manage-list">
            <div class="account-note">加载中...</div>
          </div>
          <div class="agent-custom-form">
            <input class="input input-sm" id="settings-agent-name" type="text" placeholder="自定义 Agent 名称" />
            <input class="input input-sm input-mono" id="settings-agent-cmd" type="text" placeholder="可执行命令或完整路径，如 my-cli 或 C:\path\cli.exe" />
            <button class="btn btn-sm btn-primary" type="button" id="settings-agent-add">添加自定义 Agent</button>
          </div>
        </div>
      </form>
    </div>
  `;

  initChatDisplay(container.querySelector("#settings-chat-display"));
  const form = container.querySelector("#settings-form");
  const saveBtn = container.querySelector("#settings-save-btn");
  const resetBtn = container.querySelector("#settings-reset-btn");
  const tipEl = container.querySelector("#settings-save-tip");
  const themeSeg = container.querySelector("#settings-theme-seg");
  const agentsListEl = container.querySelector("#settings-agents-list");

  async function loadAgents() {
    if (!agentsListEl) return;
    let rows = [];
    try {
      rows = await api.listAgents();
    } catch (err) {
      agentsListEl.innerHTML = `<div class="account-note">读取 Agent 列表失败：${escapeHtml(String(err?.message || err))}</div>`;
      return;
    }
    if (!Array.isArray(rows) || !rows.length) {
      agentsListEl.innerHTML = `<div class="account-note">没有可管理的 Agent</div>`;
      return;
    }
    agentsListEl.innerHTML = rows
      .map((row) => {
        const id = String(row.agent_type || "");
        const name = row.name || id;
        const enabled = row.enabled !== false;
        const available = row.available !== false;
        const modelText = row.configured_model
          ? `配置模型 ${row.configured_model}${row.configured_thinking ? ` · ${row.configured_thinking}` : ""}`
          : "未读取到配置模型";
        const exec = row.executable || "未检测到可执行文件";
        const custom = row.custom === true;
        const iconUrl =
          {
            pi: "assets/agents/pi.webp",
            codex: "assets/agents/codex.png",
            antigravity: "assets/agents/antigravity.webp",
            omp: "assets/agents/omp.png",
            claude: "assets/agents/claude.webp",
            dsh: "assets/agents/deepseek.webp",
          }[id] || "";
        return `
          <div class="agent-manage-row" data-agent-row="${escapeHtml(id)}">
            <div class="agent-manage-main">
              <div class="agent-manage-title">
                ${iconUrl ? `<img class="agent-avatar-img agent-manage-icon" src="${iconUrl}" alt="" />` : ""}
                <strong>${escapeHtml(name)}</strong>
                <span class="tag">${escapeHtml(id)}</span>
                ${custom ? `<span class="tag">自定义</span>` : ""}
                ${available ? "" : `<span class="tag btn-danger">未安装</span>`}
              </div>
              <div class="agent-manage-meta" title="${escapeHtml(`${exec} · ${modelText}`)}">${escapeHtml(exec)} · ${escapeHtml(modelText)}</div>
            </div>
            <div class="agent-manage-actions">
              <label class="agent-manage-toggle">
                <input type="checkbox" data-agent-toggle="${escapeHtml(id)}" ${enabled ? "checked" : ""} />
                <span>${enabled ? "已启用" : "已停用"}</span>
              </label>
              ${custom ? `<button class="btn btn-sm btn-danger" type="button" data-agent-remove="${escapeHtml(id)}">删除</button>` : ""}
            </div>
          </div>`;
      })
      .join("");
  }

  agentsListEl?.addEventListener("click", async (e) => {
    const delBtn = e.target.closest("[data-agent-remove]");
    if (!delBtn) return;
    const agentId = delBtn.dataset.agentRemove;
    delBtn.disabled = true;
    try {
      await api.removeCustomAgent(agentId);
      try { store.config = await api.loadConfig(); } catch {}
      await loadAgents();
      await onSaved?.();
    } catch (err) {
      if (tipEl) {
        tipEl.style.color = "var(--danger)";
        tipEl.textContent = `删除失败: ${String(err?.message || err)}`;
      }
      delBtn.disabled = false;
    }
  });

  const agentNameEl = container.querySelector("#settings-agent-name");
  const agentCmdEl = container.querySelector("#settings-agent-cmd");
  const agentAddBtn = container.querySelector("#settings-agent-add");
  agentAddBtn?.addEventListener("click", async () => {
    const name = String(agentNameEl?.value || "").trim();
    const command = String(agentCmdEl?.value || "").trim();
    if (!name || !command) {
      if (tipEl) {
        tipEl.style.color = "var(--danger)";
        tipEl.textContent = "请填写名称和命令";
      }
      return;
    }
    agentAddBtn.disabled = true;
    try {
      await api.addCustomAgent(name, command);
      if (agentNameEl) agentNameEl.value = "";
      if (agentCmdEl) agentCmdEl.value = "";
      try { store.config = await api.loadConfig(); } catch {}
      await loadAgents();
      await onSaved?.();
    } catch (err) {
      if (tipEl) {
        tipEl.style.color = "var(--danger)";
        tipEl.textContent = `添加失败: ${String(err?.message || err)}`;
      }
    } finally {
      agentAddBtn.disabled = false;
    }
  });

  agentsListEl?.addEventListener("change", async (e) => {
    const input = e.target.closest("[data-agent-toggle]");
    if (!input) return;
    const agentId = input.dataset.agentToggle;
    const enabled = Boolean(input.checked);
    input.disabled = true;
    try {
      await api.setAgentEnabled(agentId, enabled);
      const disabled = new Set(Array.isArray(store.config.agent_disabled) ? store.config.agent_disabled : []);
      if (enabled) disabled.delete(agentId);
      else disabled.add(agentId);
      store.config.agent_disabled = Array.from(disabled);
      try { store.config = await api.loadConfig(); } catch {}
      await onSaved?.();
    } catch (err) {
      input.checked = !enabled;
      if (tipEl) {
        tipEl.style.color = "var(--danger)";
        tipEl.textContent = `切换失败: ${String(err?.message || err)}`;
      }
    } finally {
      input.disabled = false;
      await loadAgents();
    }
  });

  loadAgents();

  function syncThemeSeg(mode) {
    const cur = THEME_ORDER.includes(mode) ? mode : "auto";
    for (const btn of themeSeg.querySelectorAll("[data-theme-opt]")) {
      btn.classList.toggle("is-active", btn.dataset.themeOpt === cur);
    }
  }

  themeSeg.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-theme-opt]");
    if (!btn) return;
    onThemePick?.(btn.dataset.themeOpt);
  });

  function syncForm(cfg) {
    form.herdr_hc_path.value = cfg.herdr_hc_path || "";
    form.magpie_url.value = cfg.magpie_url || "";
    form.magpie_token.value = cfg.magpie_token || "";
    form.aria2_rpc_url.value = cfg.aria2_rpc_url || "";
    form.aria2_secret.value = cfg.aria2_secret || "";
    syncThemeSeg(cfg.theme);
  }

  async function save() {
    const next = {
      ...store.config,
      herdr_hc_path: form.herdr_hc_path.value.trim(),
      magpie_url: form.magpie_url.value.trim() || DEFAULT_CONFIG.magpie_url,
      magpie_token: form.magpie_token.value.trim(),
      aria2_rpc_url: form.aria2_rpc_url.value.trim() || DEFAULT_CONFIG.aria2_rpc_url,
      aria2_secret: form.aria2_secret.value.trim(),
    };
    saveBtn.disabled = true;
    tipEl.textContent = "";
    try {
      const saved = await api.saveConfig(next);
      store.config = saved;
      writeLocalConfig(saved);
      notifyStore("config");
      tipEl.style.color = "var(--success)";
      tipEl.textContent = "配置已持久化";
      await onSaved();
    } catch (err) {
      tipEl.style.color = "var(--danger)";
      tipEl.innerHTML = escapeHtml(String(err?.message || err));
    } finally {
      saveBtn.disabled = false;
    }
  }

  saveBtn.addEventListener("click", save);
  resetBtn.addEventListener("click", () => {
    syncForm(DEFAULT_CONFIG);
    tipEl.style.color = "var(--text-secondary)";
    tipEl.textContent = "已填入默认值，请点击保存";
  });

  return { syncForm, syncThemeSeg, loadAgents };
}

function initQuickSearch({ switchView, openHerdrSession, openChief, openSwarmRoom, quickEntries }) {
  const backdrop = document.createElement("div");
  backdrop.className = "hub-search-backdrop is-hidden";
  backdrop.innerHTML = `
    <div class="hub-search-modal" role="dialog" aria-modal="true" aria-label="快速搜索">
      <div class="hub-search-head">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="11" cy="11" r="7" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
        <input class="hub-search-input" id="hub-search-input" type="text" placeholder="搜索对话、文件夹、终端、账号或下载，输入 > 查找命令" aria-label="快速搜索" />
        <span class="hub-search-kbd">Esc</span>
      </div>
      <div class="hub-search-list" id="hub-search-list"></div>
    </div>
  `;
  document.body.appendChild(backdrop);

  const input = backdrop.querySelector("#hub-search-input");
  const listEl = backdrop.querySelector("#hub-search-list");
  let activeIndex = 0;
  let currentEntries = [];
  let prevFocus = null;

  function collectEntries(query) {
    const q = query.trim().toLowerCase();
    const out = quickEntries(query.trim()).map(item => ({...item,run:() => {switchView("herdr"); item.run();}}));
    if (q.startsWith(">")) return out;
    const searchBody = q && out.pop();

    for (const s of store.herdr.sessions) {
      const hay = `${s.title} ${s.agent} ${s.project || ""} ${s.model || ""}`.toLowerCase();
      if (!q || hay.includes(q)) {
        out.push({
          kind: "Herdr 终端",
          title: s.title,
          sub: `${s.agent}${s.project ? ` · ${s.project}` : ""}`,
          run: () => {
            switchView("herdr");
            openHerdrSession(s.id);
          },
        });
      }
    }

    for (const item of store.magpie.items) {
      const hay = `${item.display_name} ${item.provider} ${item.account} ${item.plan || ""}`.toLowerCase();
      if (!q || hay.includes(q)) {
        out.push({
          kind: "Magpie 额度",
          title: `${item.display_name || item.provider} · ${item.account}`,
          sub: item.min_remaining_pct != null ? `最低剩余 ${item.min_remaining_pct.toFixed(0)}%` : item.status,
          run: () => switchView("magpie"),
        });
      }
    }

    for (const room of store.muse.swarm_rooms || []) {
      if (room.hive?.origin) continue;
      const hay = `${room.title} ${(room.members || []).map((m) => m.display_name).join(" ")}`.toLowerCase();
      if (!q || hay.includes(q)) {
        out.push({
          kind: room.hive ? "旧版协作记录" : "群聊",
          title: room.title,
          sub: `${(room.members || []).length} 位成员 · ${(room.messages || []).length} 条消息`,
          run: () => {
            switchView("herdr");
            openSwarmRoom?.(room.id);
          },
        });
      }
    }

    for (const mis of store.muse.missions) {
      const hay = `${mis.goal} ${mis.status}`.toLowerCase();
      if (!q || hay.includes(q)) {
        out.push({
          kind: `${store.muse.chief_name || "中枢"} 调度`,
          title: mis.goal,
          sub: `${mis.status} · ${(mis.steps || []).length} 步`,
          run: () => {
            switchView("herdr");
            openChief?.();
          },
        });
      }
    }

    for (const mem of store.muse.memories) {
      const hay = `${mem.tag} ${mem.content}`.toLowerCase();
      if (!q || hay.includes(q)) {
        out.push({
          kind: "长期记忆",
          title: `[${mem.tag}] ${mem.content.slice(0, 42)}`,
          sub: mem.pinned ? "已置顶" : "长期记忆",
          run: () => {
            switchView("herdr");
            openChief?.();
          },
        });
      }
    }

    const tasks = [...store.aria2.active, ...store.aria2.waiting, ...store.aria2.stopped];
    for (const t of tasks) {
      const hay = `${t.name} ${t.status} ${t.dir || ""}`.toLowerCase();
      if (!q || hay.includes(q)) {
        out.push({
          kind: "aria2 下载",
          title: t.name,
          sub: `${t.status} · ${Number(t.progress_pct || 0).toFixed(1)}%`,
          run: () => switchView("aria2"),
        });
      }
    }

    if (searchBody) out.splice(Math.min(6,out.length),0,searchBody);
    return out.slice(0, 64);
  }

  function renderList() {
    const q = input.value;
    currentEntries = collectEntries(q);
    if (activeIndex >= currentEntries.length) activeIndex = Math.max(0, currentEntries.length - 1);

    if (!currentEntries.length) {
      listEl.innerHTML = `<div class="empty-state" style="margin:6px;">无匹配结果</div>`;
      return;
    }

    listEl.innerHTML = currentEntries
      .map(
        (entry, idx) => `
      <button type="button" class="hub-search-row ${idx === activeIndex ? "is-active" : ""}" data-search-idx="${idx}">
        <span class="hub-search-row-main">
          <span class="hub-search-title">${renderHighlightedMatch(entry.title, q)}</span>
          <span class="hub-search-sub">${renderHighlightedMatch(entry.sub, q)}</span>
        </span>
        <span class="tag">${escapeHtml(entry.kind)}</span>
      </button>`
      )
      .join("");
    listEl.querySelector(".is-active")?.scrollIntoView({block:"nearest"});
  }

  function open(commands = false) {
    input.value = commands ? ">" : "";
    prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    activeIndex = 0;
    backdrop.classList.remove("is-hidden");
    renderList();
    requestAnimationFrame(() => {
      input.focus();
      if (commands) input.setSelectionRange(1,1);
      else input.select();
    });
  }

  function close() {
    if (backdrop.classList.contains("is-hidden")) return;
    backdrop.classList.add("is-hidden");
    if (prevFocus && document.contains(prevFocus)) prevFocus.focus({ preventScroll: true });
    prevFocus = null;
  }

  function runSelected() {
    const item = currentEntries[activeIndex];
    if (!item) return;
    close();
    item.run();
  }

  input.addEventListener("input", () => {
    activeIndex = 0;
    renderList();
  });

  input.addEventListener("keydown", (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (currentEntries.length) {
        activeIndex = (activeIndex + 1) % currentEntries.length;
        renderList();
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (currentEntries.length) {
        activeIndex = (activeIndex - 1 + currentEntries.length) % currentEntries.length;
        renderList();
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      runSelected();
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  });

  listEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-search-idx]");
    if (!btn) return;
    activeIndex = Number(btn.dataset.searchIdx);
    runSelected();
  });

  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) close();
  });

  window.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.isComposing || e.altKey || document.querySelector('dialog[open],.hub-modal-backdrop:not(.is-hidden)')) return;
    const commandMenu = e.shiftKey && e.key.toLowerCase() === "p";
    if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "k" || commandMenu)) {
      e.preventDefault();
      if (backdrop.classList.contains("is-hidden")) open(commandMenu);
      else close();
    }
  });

  return { open, close };
}

function updateTopBar() {
  const topAgentEl = document.getElementById("top-agent-count");
  const topQuotaEl = document.getElementById("top-quota-pct");
  const topAria2El = document.getElementById("top-aria2-speed");
  const quotaChip = document.getElementById("metric-quota");

  if (store.herdr.error) {
    topAgentEl.textContent = "离线";
  } else if (store.herdr.failedChecks) {
    topAgentEl.textContent = "重连中";
  } else if (store.herdr.online) {
    const agentSessions = store.herdr.sessions.filter((s) => !isShellSession(s));
    const activeAgents = agentSessions.filter(
      (s) =>
        s.is_live ||
        ["running", "active", "working", "busy", "prompting", "connected"].includes(String(s.status).toLowerCase())
    ).length;
    topAgentEl.textContent = store.herdr.terminalError ? "待更新" : `${activeAgents}/${agentSessions.length}`;
  } else {
    topAgentEl.textContent = "连接中";
  }

  if (store.magpie.online && store.magpie.lowestRemainingPct !== null) {
    const pct = store.magpie.lowestRemainingPct;
    topQuotaEl.textContent = `${pct.toFixed(0)}%`;
    quotaChip.classList.toggle("is-danger", pct <= 10);
    quotaChip.classList.toggle("is-warn", pct > 10 && pct <= 25);
  } else {
    topQuotaEl.textContent = store.magpie.online ? "--" : "离线";
    quotaChip.classList.remove("is-danger", "is-warn");
  }

  if (store.aria2.online) {
    topAria2El.textContent = formatSpeed(store.aria2.stat.download_speed);
  } else {
    topAria2El.textContent = "离线";
  }
}

async function bootstrap() {
  if (!isTauriEnv()) {
    const mockBadge = document.getElementById("mock-badge");
    mockBadge.style.display = "inline-flex";
  }

  try {
    store.config = await api.loadConfig();
    writeLocalConfig(store.config);
  } catch {
    // Keep defaults if config load fails
  }

  const views = {
    herdr: document.getElementById("view-herdr"),
    magpie: document.getElementById("view-magpie"),
    aria2: document.getElementById("view-aria2"),
    settings: document.getElementById("view-settings"),
  };

  const aria2Ctrl = initAria2View(views.aria2);
  const herdrCtrl = initHerdrView(views.herdr, {
    openMagpie: () => switchView("magpie"),
    openAria2: () => switchView("aria2"),
    refreshAria2: () => aria2Ctrl.refresh(),
    openSettings: () => switchView("settings"),
  });
  const magpieCtrl = initMagpieView(views.magpie, {
    startAgentChat: (agentType) => {
      switchView("herdr");
      herdrCtrl.switchToNewChat(agentType);
    },
  });

  const themeBtn = document.getElementById("btn-theme-toggle");
  const systemDarkQuery =
    typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;

  function applyTheme(mode) {
    const resolved = THEME_ORDER.includes(mode) ? mode : "auto";
    document.documentElement.dataset.theme = resolved;
    const isDark = resolved === "dark" || (resolved === "auto" && Boolean(systemDarkQuery?.matches));
    api.setNativeTheme(isDark);
    const meta = THEME_META[resolved] || THEME_META.auto;
    themeBtn.innerHTML = meta.svg;
    themeBtn.title = meta.label;
    themeBtn.setAttribute("aria-label", meta.label);
    settingsCtrl?.syncThemeSeg?.(resolved);
  }

  async function setThemePreference(mode) {
    const next = THEME_ORDER.includes(mode) ? mode : "auto";
    applyTheme(next);
    await savePartialConfig(api, { theme: next }).catch(() => {});
  }

  const settingsCtrl = initSettingsView(views.settings, refreshAll, setThemePreference);
  settingsCtrl.syncForm(store.config);
  applyTheme(store.config.theme || "auto");

  systemDarkQuery?.addEventListener("change", () => {
    if ((store.config.theme || "auto") === "auto") {
      applyTheme("auto");
    }
  });

  themeBtn.addEventListener("click", () => {
    const cur = THEME_ORDER.includes(store.config.theme) ? store.config.theme : "auto";
    const next = THEME_ORDER[(THEME_ORDER.indexOf(cur) + 1) % THEME_ORDER.length];
    setThemePreference(next);
  });

  subscribeStore((topic) => {
    if (topic === "config") {
      settingsCtrl.syncForm(store.config);
      applyTheme(store.config.theme || "auto");
    }
    updateTopBar();
  });

  function switchView(name) {
    store.activeView = name;
    for (const [key, el] of Object.entries(views)) {
      el.classList.toggle("is-hidden", key !== name);
    }
    for (const btn of document.querySelectorAll(".rail-btn[data-view]")) {
      btn.classList.toggle("is-active", btn.dataset.view === name);
    }
    if (name === "settings") settingsCtrl?.loadAgents?.();
    if (name === "herdr") herdrCtrl.renderConversation();
  }

  const quickSearch = initQuickSearch({
    switchView,
    openHerdrSession: (sid) => herdrCtrl.selectSession(sid),
    quickEntries: herdrCtrl.quickEntries,
    openChief: () => herdrCtrl.openChief(),
    openSwarmRoom: (rid) => herdrCtrl.openSwarmRoom(rid),
  });
  document.getElementById("btn-quick-search").addEventListener("click", () => quickSearch.open());

  const maxBtn = document.getElementById("btn-win-max");
  const topbarActions = document.querySelector(".topbar-actions");
  function applyWindowState(ws) {
    if (!ws) return;
    store.ui.maximized = Boolean(ws.maximized);
    store.ui.focused = ws.focused !== false;
    maxBtn.dataset.maximized = store.ui.maximized ? "true" : "false";
    topbarActions.dataset.focused = store.ui.focused ? "true" : "false";
  }
  api.getWindowState().then(applyWindowState);
  await api.listen("hub-window-state", ({ payload }) => applyWindowState(payload));

  document.querySelector(".rail").addEventListener("click", (e) => {
    if (e.target.closest("[data-open-swarm]")) {
      switchView("herdr");
      herdrCtrl.openSwarmPanel();
      return;
    }
    const btn = e.target.closest(".rail-btn[data-view]");
    if (!btn) return;
    switchView(btn.dataset.view);
  });

  const refreshBtn = document.getElementById("btn-refresh-all");
  let refreshCount = 0;
  async function refreshAll() {
    refreshCount += 1;
    refreshBtn.classList.add("is-spinning");
    try {
      await Promise.allSettled([
        () => herdrCtrl.refresh(),
        () => magpieCtrl.refresh(),
        () => aria2Ctrl.refresh(),
      ].map(run => Promise.resolve().then(run)));
    } finally {
      if (--refreshCount === 0) refreshBtn.classList.remove("is-spinning");
    }
  }

  refreshBtn.addEventListener("click", refreshAll);
  document.getElementById("btn-win-min").addEventListener("click", () => api.windowMinimize());
  document.getElementById("btn-win-max").addEventListener("click", () => api.windowToggleMaximize());
  document.getElementById("btn-win-close").addEventListener("click", () => api.windowCloseToTray());

  // Each service schedules its next poll only after the previous one settles.
  // A generation invalidates callbacks from before the window was hidden.
  const pollJobs = [
    { delay: () => store.aria2.stat.num_active > 0 ? 1200 : 2500, run: () => aria2Ctrl.refresh() },
    { delay: () => 30000, run: () => magpieCtrl.refresh() },
    { delay: () => 5000, run: () => herdrCtrl.refresh({ automatic: true }) },
  ];
  const pollTimers = new Map();
  const runningPolls = new Set();
  let pollingVisible = null;
  let pollGeneration = 0;

  function schedulePoll(job, generation) {
    if (!pollingVisible || generation !== pollGeneration) return;
    const timer = setTimeout(async () => {
      if (!pollingVisible || generation !== pollGeneration) return;
      pollTimers.delete(job);
      if (!runningPolls.has(job)) {
        runningPolls.add(job);
        try {
          await job.run();
        } catch (error) {
          console.warn("Panel background refresh failed", error);
        } finally {
          runningPolls.delete(job);
        }
      }
      schedulePoll(job, generation);
    }, job.delay());
    pollTimers.set(job, timer);
  }

  async function syncPollers() {
    const visible = store.windowVisible && !document.hidden;
    if (visible === pollingVisible) return;
    pollingVisible = visible;
    const generation = ++pollGeneration;
    for (const timer of pollTimers.values()) clearTimeout(timer);
    pollTimers.clear();
    if (!visible) return;
    await refreshAll();
    for (const job of pollJobs) schedulePoll(job, generation);
  }

  await api.listen("hub-window-visibility", ({ payload }) => {
    store.windowVisible = Boolean(payload);
    void syncPollers();
  });
  document.addEventListener("visibilitychange", () => void syncPollers());
  await syncPollers();
}

bootstrap();
