const options = {
  sendKey: ["发送快捷键", {ctrl:"Ctrl + Enter", enter:"Enter"}],
  busy: ["回复中默认操作", {queue:"排队", steer:"插话"}],
  codex: ["Codex 对话权限", {inherit:"跟随 CLI", readonly:"只读", ask:"严格审批", auto:"按需审批", yolo:"YOLO"}],
  claude: ["Claude Code 对话权限", {inherit:"跟随 CLI", default:"标准", acceptEdits:"自动编辑", auto:"自动审核", plan:"计划", dontAsk:"不询问并拒绝", bypassPermissions:"YOLO"}],
  commands: ["命令与工具详情", {collapsed:"默认折叠", expanded:"默认展开"}],
  citations: ["记忆引用", {collapsed:"默认折叠", expanded:"默认展开", hidden:"隐藏"}],
  attachments: ["消息附件", {preview:"图片缩略图", compact:"仅文件名"}],
};
const hints = {
  sendKey: "Shift + Enter 始终换行。适用于普通对话和群聊。",
  busy: "插话仅支持运行中的 Codex 纯文本，其余消息排队。Alt + Enter 可直接插话。",
  claude: {
    inherit:"使用 Claude Code 本机权限配置。",
    default:"使用标准权限规则，需要授权时询问。",
    acceptEdits:"自动允许工作区编辑和部分文件操作，其他操作仍可能询问。",
    auto:"由 Claude Code 自动审核操作，需本机版本、模型和账号支持。",
    plan:"先分析并制定计划。",
    dontAsk:"自动拒绝需要询问的操作，已允许的操作照常执行。",
    bypassPermissions:"跳过常规权限检查，可能修改或删除工作区外的文件。",
  },
  codex: {
    inherit:"沿用本机 CLI 的审批策略与沙箱。需要审批时由你决定。",
    readonly:"只读沙箱，禁止提权。无法写入项目。",
    ask:"工作区内可写，执行不受信任的命令前请求审批。",
    auto:"工作区内可写，需要额外权限时请求审批。",
    yolo:"不等待审批，允许完全访问本机。仅用于可信任务。",
  },
};

export function isSendKey(e) {
  return e.key === "Enter" && !e.shiftKey && !e.altKey && !e.isComposing && e.keyCode !== 229 &&
    (chatDisplay.sendKey === "enter" || e.ctrlKey || e.metaKey);
}

const key = "herdr.chatDisplay";
let saved;
try { saved = JSON.parse(localStorage.getItem(key)); } catch { /* Use defaults. */ }
export const chatDisplay = {};
for (const [name, [, choices]] of Object.entries(options)) {
  chatDisplay[name] = Object.hasOwn(choices, saved?.[name]) ? saved[name] : Object.keys(choices)[0];
}

let status;
function saveChoice(name, value) {
  if (chatDisplay[name] === value) return;
  if (value === "bypassPermissions" && !window.confirm("Claude Code 将跳过常规权限检查，可能修改或删除工作区外的文件。此设置重启后保留。确定启用？")) return;
  if (name === "codex" && value === "yolo" && !window.confirm(
    "启用 YOLO 后，普通 Codex 对话将跳过命令审批并获得完整文件和网络访问权限，可能修改或删除工作区以外的文件。此选择将在重启后保留。确定启用？"
  )) return;
  chatDisplay[name] = value;
  applyDisplay(name);
  try {
    localStorage.setItem(key, JSON.stringify(chatDisplay));
    if (status) status.textContent = "已保存到本机";
  } catch {
    if (status) status.textContent = "保存失败，仅本次生效";
  }
  window.dispatchEvent(new Event("chat-display-saved"));
}

export function paintAccess(access, agent) {
  access.hidden = !["claude","codex"].includes(agent);
  if (access.hidden) return;
  if (access.dataset.agent !== agent) {
    access.dataset.agent = agent;
    const [label, choices] = options[agent];
    access.setAttribute("aria-label", label);
    access.replaceChildren(...Object.entries(choices).map(([value, title]) => new Option(title, value)));
    access.onchange = () => {
      saveChoice(agent, access.value);
      access.value = chatDisplay[agent];
    };
  }
  access.value = access.dataset.mode = chatDisplay[agent];
  access.title = hints[agent][access.value];
}

export function initChatDisplay(host) {
  status = host.querySelector("small");
  for (const [name, [label, choices]] of Object.entries(options)) {
    const row = document.createElement("div");
    row.className = "chat-display-row";
    row.textContent = label;
    const group = document.createElement("div");
    group.className = "theme-segmented";
    group.dataset.chatDisplay = name;
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", label);
    const hint = document.createElement("small");
    const paint = () => {
      hint.textContent = typeof hints[name] === "object" ? hints[name][chatDisplay[name]] + " 仅影响普通对话，下一次发送生效。" : hints[name] || "";
      hint.classList.toggle("is-danger", ["yolo","bypassPermissions"].includes(chatDisplay[name]));
      for (const button of group.children) {
        const active = button.value === chatDisplay[name];
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-pressed", String(active));
      }
    };
    for (const [value, title] of Object.entries(choices)) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "theme-seg-btn";
      button.textContent = title;
      button.value = value;
      button.onclick = () => {
        saveChoice(name, value);
      };
      group.append(button);
    }
    window.addEventListener("chat-display-saved", paint);
    paint();
    row.append(group);
    host.append(row);
    if (hints[name]) host.append(hint);
  }
}

function applyDisplay(name) {
  if (name === "attachments") {
    document.documentElement.dataset.chatAttachments = chatDisplay.attachments;
    return;
  }
  if (["busy","codex","claude","sendKey"].includes(name)) {
    window.dispatchEvent(new Event("chat-access-changed"));
    return;
  }
  const selector = name === "commands" ? ".tl-command-group, .tl-tool-node" : ".mem-sources";
  for (const node of document.querySelectorAll("#herdr-chat-pane :is(" + selector + ")")) {
    node.hidden = chatDisplay[name] === "hidden";
    node.open = chatDisplay[name] === "expanded";
  }
}
applyDisplay("attachments");
