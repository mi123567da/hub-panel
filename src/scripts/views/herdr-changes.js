import { escapeHtml } from "../store.js";

// File-change evidence is limited to successfully completed, structured
// operations. A path in an assistant message, shell command, or diff-looking
// prose is not evidence of an edit. These cards never open paths or run URLs.
const direct = new Map([
  ["write", "写入"], ["write_file", "写入"], ["edit", "修改"],
  ["edit_file", "修改"], ["multiedit", "修改"], ["notebookedit", "修改"],
]);
const patch = new Map([["add", "新增"], ["update", "修改"], ["delete", "删除"]]);
const safePath = p => typeof p === "string" && p.length <= 4096 && p.trim() &&
  !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(p);

function escapeDiff(diff) {
  const preview = diff.slice(0, 24000).split("\n").map((line) => {
    const side = line.startsWith("+") ? "added" : line.startsWith("-") ? "removed" : "context";
    return `<span class="diff-${side}">${escapeHtml(line)}</span>`;
  }).join("\n");
  return '<details class="herdr-diff"><summary>查看差异</summary><pre>' + preview
    + (diff.length > 24000 ? "\n…差异预览已截断" : "") + "</pre></details>";
}

function card(kind, path, move, diff) {
  if (!kind || !safePath(path)) return "";
  const target = safePath(move) ? move : null;
  return `<div class="herdr-file-change">
    <div><small>${kind}</small>
      <span class="herdr-change-path" dir="ltr">${escapeHtml(path)}${target ? " → " + escapeHtml(target) : ""}</span>
      ${kind === "删除" ? "" : '<button type="button" class="btn btn-sm" data-open-change hidden>预览</button>'}
      <button type="button" class="btn btn-sm" data-copy-change="${escapeHtml(target || path)}">复制路径</button>
    </div>${typeof diff === "string" && diff ? escapeDiff(diff) : ""}
  </div>`;
}

export function changeCards(tools) {
  const cards = [];
  for (const t of tools || []) {
    if (!t || t.is_error || t.isError || (t.phase ? t.phase !== "end" : t.is_error !== false)) continue;
    const name = String(t.toolName || t.name || "").toLowerCase();
    let args = t.args || t.input;
    if (typeof args === "string") {
      try { args = JSON.parse(args); } catch { continue; }
    }
    if (name === "apply_patch") {
      const files = t.files || args?.files;
      if (!Array.isArray(files)) continue;
      for (const f of files) {
        const result = card(patch.get(f?.kind), f?.path, f?.move_path, f?.diff);
        if (result) cards.push(result);
      }
    } else if (direct.has(name)) {
      const result = card(direct.get(name), args?.file_path || args?.path || args?.notebook_path);
      if (result) cards.push(result);
    }
  }
  return cards.length ? `<section class="herdr-changes" aria-label="已完成的文件操作">${cards.join("")}</section>` : "";
}

// Displayed paths may be absolute or outside the workspace. For preview, only
// offer paths that can be expressed as a clean project-relative path. The
// native project viewer is still responsible for validating its directory grant.
export function changeRelativePath(cwd, path) {
  if (!safePath(cwd) || !safePath(path)) return null;
  const win = /^[a-z]:[\\/]/i.test(cwd);
  if (!win || /[:*?"<>|]/.test(cwd.slice(2))) return null;
  const root = cwd.replace(/\\/g, "/").replace(/\/+$/, "");
  if (!root || /^[a-z]:$/i.test(root)) return null;
  let rel = path.replace(/\\/g, "/").replace(/^\.\//, "");
  const prefix = root + "/";
  if (rel.toLowerCase().startsWith(prefix.toLowerCase())) {
    rel = rel.slice(prefix.length);
  }
  if (/[:*?"<>|]/.test(rel) || rel.split("/").some(s => !s || s === "." || s === ".." || /[. ]$/.test(s))) return null;
  return rel;
}

export function prepareChangeButtons(root, cwd) {
  for (const el of root.querySelectorAll("[data-open-change]")) {
    const path = el.nextElementSibling?.dataset.copyChange;
    el.hidden = !changeRelativePath(cwd, path);
  }
}
