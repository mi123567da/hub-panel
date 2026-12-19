import { api } from "../api.js";
import { escapeHtml as esc, formatTime } from "../store.js";

const LABELS = { group:"群聊", subagent:"子代理", execute: "主执行", verify: "独立复核", proposal: "独立提案", summary: "核对汇总", question: "定向答复" };
const STATUS = { recorded:"有记录", idle:"空闲", running:"进行中", completed:"已完成", pending: "等待", working: "进行中", done: "已回复", skipped: "已跳过", failed: "失败", interrupted: "已中断" };
const key = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
const roomUi = new Map();
const pending = step => ["pending", "working"].includes(step.status);
export function hiveBusy(room) { return Boolean(room.hive?.steps.some(pending)); }
export function hiveProgress(room) {
  const steps = room.hive.steps;
  return hiveBusy(room) ? steps.filter(x => x.status === "done").length + "/" + steps.length :
    steps.some(s => s.status !== "done") ? "待核对" : "已回报";
}

// Browser previews never dispatch. Directory and roles must be visible before
// the final click, including when the entry point was /swarm in a new chat.
export async function openHive({ folders, directory, initial = "", requireProject = false, resolveOrigin, onCreated }) {
  const existing = document.getElementById("hive-modal");
  if (existing?.open) return;
  existing?.remove();
  const modal = document.createElement("dialog");
  modal.id = "hive-modal";
  modal.className = "hub-modal hive-modal";
  modal.setAttribute("aria-labelledby", "hive-title");
  const paths = [...new Set([directory, ...folders.map(f => f.path)].filter(Boolean))];
  modal.innerHTML = `
    <div class="hub-modal-head"><h4 id="hive-title">多 Agent 协作 <small>/swarm</small></h4>
      <button type="button" class="icon-mini-btn" aria-label="关闭" data-close>✕</button>
    </div>
    <label>任务目标<textarea id="hive-goal" class="input" maxlength="4000" rows="3" placeholder="例如：检查草稿为什么会串到另一个会话，并给出修复建议"></textarea></label>
    <div class="hive-dir"><select class="input" id="hive-project" aria-label="工作目录">
      ${paths.length ? paths.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join("") : '<option value="">请选择项目目录</option>'}
    </select><button type="button" class="btn btn-sm" id="hive-pick">浏览…</button></div>
    <div class="hive-modes">
      <button type="button" class="btn" data-mode="parallel" aria-pressed="true">独立提案 → 汇总</button>
      <button type="button" class="btn" data-mode="review" aria-pressed="false">主执行 → 复核</button>
    </div>
    <div class="hive-assignments"></div>
    <button type="button" class="btn btn-sm" id="hive-add">＋ 添加成员</button>
    <p class="hive-caption" id="hive-detail"></p>
    <div role="alert"></div>
    <div class="hub-modal-foot"><button class="btn btn-sm" data-close>取消</button>
      <button type="button" class="btn btn-primary" id="hive-launch" disabled>开始协作</button>
    </div>`;
  document.body.append(modal);
  const q = sel => modal.querySelector(sel);
  const goal = q("#hive-goal"), dir = q("#hive-project"), launch = q("#hive-launch");
  const error = q("[role=alert]"), host = q(".hive-assignments");
  let mode = "parallel", submitting = false;
  if (requireProject && paths.length) {
    dir.add(new Option("临时对话不继承目录，请选择项目", ""), 0);
    dir.value = "";
  }
  goal.value = initial;
  modal.addEventListener("close", () => modal.remove());
  modal.addEventListener("cancel", e => { if (submitting) e.preventDefault(); });
  modal.querySelectorAll("[data-close]").forEach(btn => btn.onclick = () => { if (!submitting) modal.close(); });
  modal.showModal();
  goal.focus();
  q("#hive-pick").onclick = async () => {
    try {
      const path = await api.pickFolder(dir.value || null);
      if (path) {
        if (![...dir.options].some(o => o.value === path)) dir.add(new Option(path, path));
        dir.value = path;
      }
    } catch (e) { error.textContent = String(e); }
  };
  const ids = ["codex", "claude", "antigravity", "omp", "pi", "dsh"];
  let agents;
  try {
    const rows = await api.listAgents();
    agents = ids.map(id => rows.find(a => a.agent_type === id && !a.custom && a.enabled && a.available)).filter(Boolean);
  } catch (e) { error.textContent = String(e); return; }
  if (!modal.isConnected) return;
  if (agents.length < 2) {
    error.textContent = "本机至少要有两个可用且已启用的 Agent。";
    q("#hive-add").hidden = true;
    return;
  }
  const selections = agents.slice(0, 2).map(a => ({ agent: a.agent_type, brief: "" }));
  const visible = () => mode === "parallel" ? selections : selections.slice(0, 2);
  function render() {
    const parallel = mode === "parallel";
    q("#hive-add").hidden = !parallel || selections.length >= agents.length;
    modal.querySelectorAll("[data-mode]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
    host.innerHTML = visible().map((row, i) => {
      const role = parallel ? (i ? "提案" : "提案＋汇总") : (i ? "复核" : "主执行");
      return `<div class="hive-assignment">
        <span>${role}</span><select aria-label="成员 ${i+1}" class="input">${agents.map(a =>
          `<option value="${esc(a.agent_type)}" ${row.agent === a.agent_type ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>
        <input class="input" maxlength="400" aria-label="分工 ${i+1}" value="${esc(row.brief)}" placeholder="${parallel ? "关注方向（可选）" : i ? "验收要求（可选）" : "执行范围（可选）"}">
        ${i >= 2 ? '<button type="button" class="icon-mini-btn" aria-label="移除">×</button>' : ""}
      </div>`;
    }).join("");
    [...host.children].forEach((el, i) => {
      const select = el.querySelector("select");
      select.onchange = () => {
        const other = selections.findIndex(r => r.agent === select.value);
        if (other >= 0) selections[other].agent = selections[i].agent;
        selections[i].agent = select.value;
        render();
      };
      el.querySelector("input").oninput = e => { selections[i].brief = e.target.value; };
      const remove = el.querySelector("button");
      if (remove) remove.onclick = () => { selections.splice(i, 1); render(); };
    });
    q("#hive-detail").textContent = (parallel ?
      `共 ${selections.length + 1} 次调用。成员先独立分析，首位成员另开上下文核对汇总。` :
      "共 2 次调用。主执行可按目标修改项目，返回后由第二位成员复核。") +
      "使用各自默认模型与权限。共享工作目录，只发送本次任务与分工，结果返回当前对话。";
    launch.disabled = false;
  }
  modal.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => {mode = b.dataset.mode; render();});
  q("#hive-add").onclick = () => {
    const next = agents.find(a => !selections.some(s => s.agent === a.agent_type));
    if (next) selections.push({agent: next.agent_type, brief: ""});
    render();
  };
  render();
  const request = key();
  launch.onclick = async () => {
    if (submitting) return;
    if (!goal.value.trim() || !dir.value) { error.textContent = "请填写目标并选择项目目录。"; return; }
    submitting = true;
    error.textContent = "";
    const controls = modal.querySelectorAll("button, select, input, textarea");
    controls.forEach(el => el.disabled = true);
    try {
      const origin = await resolveOrigin(dir.value, goal.value.trim());
      const room = await api.hiveStart(request, goal.value.trim(), mode, visible(), dir.value, origin);
      if (!room?.hive) throw new Error("未确认协作结果，请刷新当前对话。");
      modal.close();
      onCreated(room);
    } catch (e) {
      error.textContent = String(e?.message || e);
      submitting = false;
      controls.forEach(el => el.disabled = false);
    }
  };
}

export function swarmCalls(rooms, origin) {
  return (rooms || []).filter(room => room.hive?.origin === origin);
}

export function swarmResult(room, markdown) {
  const messages = room.messages || [];
  const outputs = messages.filter(m => m.sender_type !== "system" && m.sender_type !== "user");
  const final = outputs.at(-1);
  const steps = room.hive.steps.map(step => {
    const reply = messages.find(m => m.id === step.reply_id);
    return `<details><summary>${esc(label(room,step.agent))} · ${esc(LABELS[step.kind] || step.kind)} · ${esc(STATUS[step.status] || step.status)}</summary>
      ${step.error ? esc(step.error) : reply && reply !== final ? markdown(reply.content) : ""}</details>`;
  }).join("");
  return `<section class="swarm-call" data-swarm-call="${esc(room.id)}">
    <header><strong>/swarm · ${esc(room.goal)}</strong>
      <button type="button" class="btn btn-sm" data-open-swarm-call="${esc(room.id)}">打开 Swarm</button></header>
    <details><summary>${room.members.length} 位成员 · ${esc(hiveProgress(room))}</summary>
      <div>${esc(room.project_dir)}</div>${steps}</details>
    ${final ? `<div class="md-body"><b>${esc(final.sender_name)}</b>${markdown(final.content)}</div>` : ""}
  </section>`;
}

function label(room, key) {
  return room.members.find(m => (m.key || m.agent_type) === key)?.display_name || key;
}
function stateTag(s) { return `<span class="hive-state" data-state="${esc(s.status)}">${esc(STATUS[s.status] || s.status)}</span>`; }
function nativeHtml(room, tab, avatar, stamp) {
  const rows = [...room.members];
  const board = tab === "board", flow = tab === "flow";
  if (board) rows.sort((a,b) => b.record.updated_at - a.record.updated_at);
  const tree = flow ? `<div class="hive-root">${esc(room.title)}</div>` : "";
  return tree + rows.map(m => {
    const time = stamp(m.record.updated_at);
    const details = [m.agent_type, m.model, m.parentName && "来自 "+m.parentName].filter(Boolean).join(" · ");
    const indent = flow ? Math.min(5,m.depth+1) : 0;
    return `<button type="button" class="hive-person hive-record" data-open-record="${esc(m.key)}" data-depth="${m.depth}"
      style="--depth:${indent}" title="${esc([m.display_name,m.role,details,time].filter(Boolean).join(" · "))}">
      <span>${avatar(m.agent_type)}<strong>${esc(m.display_name)}</strong>${stateTag(m)}</span>
      ${m.role ? `<span class="hive-task">${esc(m.role)}</span>` : ""}
      <small><span>${esc(details)}</span><time>${esc(time)}</time></small>
    </button>`;
  }).join("");
}
function membersHtml(room, avatar) {
  return room.members.map(m => {
    const steps = room.hive.steps.filter(s => s.agent === m.agent_type);
    const task = steps.find(pending) || steps.at(-1);
    return `<article class="hive-person"><div>${avatar(m.agent_type)}<strong>${esc(m.display_name)}</strong>
      <small>${esc(m.model || "CLI 默认模型")}</small>${stateTag(task)}</div>
      <p>${esc(m.role)}</p>
      <small>${steps.map(s => LABELS[s.kind]).join(" → ")}</small></article>`;
  }).join("");
}
function flowHtml(room) {
  if (room.hive.mode === "group") {
    return `<div class="hive-flow"><strong>${esc(room.title)}</strong><span aria-hidden="true">↓</span>
      <div class="hive-branches">${room.members.map(m=>`<div class="hive-node"><strong>${esc(m.display_name)}</strong>
        <small>${esc(m.role)}</small>${stateTag(m)}</div>`).join("")}</div></div>`;
  }
  const steps = room.hive.steps;
  const branch = steps.filter(s => ["execute", "proposal"].includes(s.kind));
  const node = s => `<button type="button" class="hive-node" data-reply="${esc(s.reply_id || "")}" ${s.reply_id ? "" : "disabled"}>
    <span>${esc(LABELS[s.kind])}</span><strong>${esc(label(room, s.agent))}</strong>${stateTag(s)}
    ${s.error ? `<small>${esc(s.error)}</small>` : ""}
    </button>`;
  return `<div class="hive-flow"><span>任务分派</span><span aria-hidden="true">↓</span>
    <div class="hive-branches">${branch.map(node).join("")}</div>
    <span aria-hidden="true">↓</span><span>${room.hive.mode === "parallel" ? "全部回报后" : "收到执行结果后"}</span>
    ${steps.filter(s => ["verify","summary"].includes(s.kind)).map(node).join("")}
    ${steps.some(s => s.kind === "question") ? '<span>后续点名</span><div class="hive-branches">' + steps.filter(s => s.kind === "question").map(node).join("") + '</div>' : ""}
    </div>`;
}
function boardHtml(room, md) {
  const messages = room.messages.map(m => {
    const step = room.hive.steps.find(s => s.reply_id === m.id);
    const to = m.sender_type === "system" ? "" : (m.mentions || []).map(k => label(room,k)).join("、");
    return `<article class="hive-event" data-id="${esc(m.id)}" data-type="${esc(m.sender_type)}">
      <header><strong>${esc(m.sender_name)}</strong>${to ? " → " + esc(to) : ""}
        ${step ? `<span class="tag">${esc(LABELS[step.kind])}</span>` : ""}
        <time>${esc(formatTime(m.timestamp_ms))}</time></header>
      ${m.sender_type === "agent" ? `<div class="md-body">${md(m.content)}</div>` : `<p>${esc(m.content)}</p>`}
      </article>`;
  }).join("");
  const notices = room.hive.steps.filter(s => s.error && s.status !== "failed").map(s =>
    `<p class="hive-warning">${esc(LABELS[s.kind])} · ${esc(s.error)}</p>`).join("");
  return messages + notices || '<p class="hive-caption">还没有群聊消息</p>';
}

export function renderHive(pane, room, { avatar, markdown, onUpdate, tab, readRecord, stamp }) {
  const native = room.hive.mode === "native";
  const projected = native || room.hive.mode === "group";
  const mode = {native:"子代理",group:"群聊",review:"执行复核",parallel:"独立提案"}[room.hive.mode] || "协作";
  let ui = roomUi.get(room.id);
  if (!ui) {ui = {tab:"board", text:"", target:"", sending:false, error:""}; roomUi.set(room.id,ui);}
  if (tab) ui.tab=tab;
  if (!tab && pane.querySelector(".hive-shell")?.dataset.room === room.id) {
    pane.__orchPaintSwarmFeed?.();
    return;
  }
  pane.innerHTML = `<div class="orch-shell hive-shell" data-room="${esc(room.id)}">
    <div class="hive-header">
      <div class="hive-tabs">${[["board","看板"],["members","成员"],["flow","任务流"]].map(([key, title]) =>
        `<button class="tab-btn" type="button" data-hive-tab="${key}">${title}</button>`).join("")}</div>
      <div class="hive-meta">${mode} <strong class="hive-progress"></strong></div>
    </div>
    <div class="hive-context"><span title="${esc(room.project_dir)}">${esc(room.project_dir)}</span><span class="hive-current"></span></div>
    <section class="hive-feed"></section>
    <form class="hive-compose" ${projected ? "hidden" : ""}>
      <textarea class="harness-textarea" rows="2" aria-label="蜂巢消息" maxlength="2000" placeholder="只记录到看板。要唤醒成员，请在下方点名。"></textarea>
      <div class="hive-toolbar"><select class="input" aria-label="发送给">
        <option value="">只记录 · 不调用模型</option>
        ${room.members.map(m => `<option value="${esc(m.agent_type)}">@${esc(m.display_name)}</option>`).join("")}
      </select><span role="alert"></span><button class="btn btn-sm btn-primary">记录</button></div>
    </form></div>`;
  const q = sel => pane.querySelector(sel), feed = q(".hive-feed"), form=q(".hive-compose");
  const input = form.querySelector("textarea"), recipient = form.querySelector("select"), send = form.querySelector("button");
  input.value = ui.text;
  recipient.value = ui.target;
  let current = room, previous = "", lastTab = "", reading = "", backTop = 0;
  function back() {
    const key=reading;
    reading="";
    previous="";
    paint();
    feed.scrollTop=backTop;
    [...feed.querySelectorAll("[data-open-record]")].find(el=>el.dataset.openRecord===key)?.focus({preventScroll:true});
  }
  function controls() {
    if (projected || !form.isConnected) return;
    if (input.value !== ui.text) input.value = ui.text;
    if (recipient.value !== ui.target) recipient.value = ui.target;
    const active = hiveBusy(current);
    recipient.disabled = ui.sending || active;
    send.disabled = ui.sending || (active && !!ui.target);
    send.textContent = ui.target ? "点名发送" : "记录";
    input.placeholder = ui.target ? "向指定成员提问，附带本群目标及最近的回复…" : "只记录到看板。要唤醒成员，请在下方点名。";
    form.querySelector("[role=alert]").textContent = ui.error;
  }
  function paint() {
    if (!feed.isConnected) return;
    current = onUpdate() || current;
    const steps = current.hive.steps;
    const signature = JSON.stringify([ui.tab, current.messages.length, current.messages.at(-1)?.id,
      steps.map(s => [s.status,s.error,s.reply_id]),
      current.members.map(m=>[m.key,m.display_name,m.role,m.status,m.model,m.parent,m.depth,m.record?.updated_at])]);
    controls();
    if (signature === previous) return;
    previous = signature;
    q(".hive-progress").textContent = projected ? current.members.length + " 位成员" : hiveProgress(current);
    q(".hive-current").textContent = steps.filter(s => s.status === "working")
      .map(s => label(current,s.agent) + " · " + LABELS[s.kind]).join("  /  ");
    pane.querySelectorAll("[data-hive-tab]").forEach(b => b.classList.toggle("is-active", b.dataset.hiveTab === ui.tab));
    if (reading && current.members.some(m=>m.key===reading)) return;
    reading="";
    const nearEnd = feed.scrollHeight - feed.clientHeight - feed.scrollTop < 60;
    const top = feed.scrollTop;
    feed.innerHTML = native ? nativeHtml(current,ui.tab,avatar,stamp) : ui.tab === "board" ? boardHtml(current,markdown) :
      ui.tab === "members" ? membersHtml(current, avatar) : flowHtml(current);
    feed.scrollTop = !native && ui.tab === "board" && (nearEnd || lastTab !== ui.tab) ? feed.scrollHeight : (lastTab === ui.tab ? top : 0);
    lastTab = ui.tab;
  }
  pane.__orchPaintSwarmFeed = paint;
  pane.querySelectorAll("[data-hive-tab]").forEach(b => b.onclick = () => {ui.tab=b.dataset.hiveTab; if (reading) {reading="";previous="";} paint();});
  feed.onclick = e => {
    if (reading && e.target.closest("[data-back]")) return back();
    const key = e.target.closest("[data-open-record]")?.dataset.openRecord;
    if (native && key) {
      const member = current.members.find(m=>m.key===key);
      if (!member) return;
      reading=key;
      backTop=feed.scrollTop;
      readRecord(feed,member);
      feed.querySelector("[data-back]")?.focus({preventScroll:true});
      return;
    }
    const id = e.target.closest("[data-reply]")?.dataset.reply;
    if (!id) return;
    ui.tab="board"; paint();
    [...feed.children].find(c => c.dataset.id === id)?.scrollIntoView({block:"center"});
  };
  input.oninput = () => { ui.text=input.value; };
  recipient.onchange = () => {ui.target=recipient.value; controls();};
  input.onkeydown = e => {
    if (e.key==="Enter" && (e.ctrlKey || e.metaKey) && !e.isComposing && !e.repeat) {e.preventDefault();form.requestSubmit();}
  };
  form.onsubmit = async e => {
    e.preventDefault();
    if (projected || ui.sending || !ui.text.trim() || send.disabled) return;
    const raw=ui.text, target=ui.target;
    if (ui.retry?.raw !== raw || ui.retry?.target !== target) ui.retry={raw,target,key:key()};
    ui.sending=true; ui.error=""; controls();
    try {
      const next = await api.hiveMessage(room.id,ui.retry.key,raw.trim(),target || null);
      if (!next?.hive) throw new Error("未确认消息状态，请先刷新");
      ui.retry=null;
      if (ui.text === raw) ui.text="";
      ui.target=""; ui.tab="board";
      onUpdate(next);
    } catch (e) { ui.error=String(e?.message || e); }
    finally {
      ui.sending=false;
      if (form.isConnected) { input.value=ui.text; recipient.value=ui.target; paint(); }
      else if (pane.querySelector(".hive-shell")?.dataset.room === room.id) pane.__orchPaintSwarmFeed?.();
    }
  };
  paint();
}

