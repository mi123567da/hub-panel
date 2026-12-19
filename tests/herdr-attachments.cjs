// Offline Edge fixture. Exercises the actual Panel entry point and CSP, with
// local synthetic files and isolated transport stubs. No paid API or live shell.
const { chromium } = require("playwright");
const path = require("node:path");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const image = { name: "截图 1.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") };
const text = { name: "测试备注.txt", mimeType: "text/plain", buffer: Buffer.from('<img src=x onerror="window.injected=true">\n项目说明') };

async function run() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 680 } });
    page.setDefaultTimeout(5500);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const root = path.resolve(__dirname, "../src");
    const csp = JSON.parse(fs.readFileSync(path.join(root, "../src-tauri/tauri.conf.json"), "utf8")).app.security.csp;
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      const file = path.resolve(root, "." + url.pathname);
      return url.hostname === "panel.test" && file.startsWith(root + path.sep)
        ? route.fulfill({ path: file, headers: { "Content-Security-Policy": csp } }) : route.abort();
    });
    await page.goto("http://panel.test/index.html");
    await page.evaluate(async () => {
      const { api } = await import("/scripts/api.js");
      Object.defineProperty(navigator, "clipboard", {value:{writeText:async text => { window.copied = text; }}});
      const cwd = "D:/fixture";
      const now = Date.now;
      Date.now = () => now() + 20000; // Force a refresh of the initially empty history scan.
      const sessions = ["chat-a", "chat-b", "chat-old"].map((id, i) => ({
        id, title: id, agent: ["codex", "claude", "pi"][i], cwd,
      }));
      window.events = { staged: [], sent: [], saved: [], put: [], input: [], read: [] };
      const cache = new Map();
      const mockSend = async (sid, prompt, model, thinking, ids) => {
        events.sent.push({ sid, prompt, ids });
        if (window.failOnce) { window.failOnce = false; throw Error("fixture failure"); }
        return { reply: "已收到。", tools: [] };
      };
      window.webPreviewRejected = await api.stageAttachment("a.txt", "aGk=").then(() => false, e => String(e).includes("桌面"));
      Object.assign(api, {
        herdrAgentList: async () => structuredClone(sessions),
        listAgentSessions: async () => [{
          id:"codex:D:/fixture/archive.jsonl", path:"D:/fixture/archive.jsonl", cwd, agent:"codex",
          title:"历史会话", session_id:"past-attachment-id", updated_at:Date.now(),
        }],
        getAgentSession: async () => ({ available:true, detail:{ turns:[{
          id:"past-1", role:"user", blocks:[{block_type:"text", text:"以前的问题"}],
        }]}}),
        getChatTranscript: async id => {
          if (id !== "chat-old") return null;
          const { name, size, mime, id: key } = Array.from(cache.values())[0];
          const receipt = "[Panel附件:" + key + "] " + JSON.stringify({ name, size, mime, source:"image", path:"C:/outside" });
          const second = "f".repeat(64);
          cache.set(second, {...cache.get(key), id:second});
          const tags = [key,second].map((id,i) =>
            '<image name=[Image #' + (i+1) + '] path="C:/fixture/chat-attachments/' + id + '/' + name + '">\n</image>');
          return { available: true, detail: { turns: [{
            id:"turn1", role:"user", blocks:[{block_type:"text",text:["历史消息",receipt,receipt.replace(key,second),...tags].join("\n")}],
          }, {
            id:"turn2", role:"assistant", blocks:[{block_type:"text",text:"**已处理**\n<oai-mem-citation>\n<citation_entries>\nMEMORY.md:12-14|note=[source <img onerror=boom()>]\nnotes.md:1-2|note=[second]\n</citation_entries>\n<rollout_ids>\ntest-id\n</rollout_ids>\n</oai-mem-citation>"}],
          }] } };
        },
        herdrAgentCreate: async agent => {
          const s = {id: "chat-fresh", title:"新会话", agent, cwd};
          sessions.push(s);
          return s;
        },
        herdrAgentSend: mockSend,
        continueAgentSession: mockSend,
        listHerdrTerminals: async () => [{ id: "t-upload", title: "传文件", is_live: true, agent:"omp" }],
        getHerdrTranscript: async () => ({ available:true, detail:{turns:[]} }),
        subscribeHerdrStream: async () => {},
        sendHerdrPrompt: async (sid, prompt) => events.input.push({sid, prompt}),
        stageAttachment: async (name, data) => {
          if (window.pauseStage) {
            window.pauseStage = false;
            await new Promise(resolve => { window.resumeStage = resolve; });
          }
          events.staged.push({ name, data });
          const id = events.staged.length.toString(16).padStart(64, "0");
          const info = { id, name, size: atob(data).length, mime: name.endsWith(".png") ? "image/png" : "text/plain", path: "D:/fixture/" + name };
          cache.set(id, { ...info, data });
          return info;
        },
        readAttachment: async id => { events.read.push(id); return cache.get(id); },
        saveAttachment: async id => { events.saved.push(id); return "Downloads/" + cache.get(id).name; },
        putAttachment: async (terminal, id) => {
          events.put.push({ terminal, id });
          if (window.failPut) { window.failPut = false; throw Error("terminal unavailable"); }
          return { path: "/work/fixture/" + cache.get(id).name, bytes: cache.get(id).size };
        },
        copyText: async s => { window.copied = s; },
      });
    });
    assert(await page.evaluate(() => window.webPreviewRejected));
    const q = selector => page.locator(selector);
    const chat = q("#herdr-composer-wrap");
    const fresh = q("#new-chat-form");
    const pick = host => host.locator("[data-attachment-picker]");
    const chips = host => host.locator("[data-attachment-preview]");
    const input = q("#herdr-prompt-input");
    const pane = q("#herdr-chat-pane");
    const send = async () => input.press("Control+Enter");
    const a = q('.conv-row[data-sid="chat-a"]');
    const b = q('.conv-row[data-sid="chat-b"]');
    const shot = async suffix => {
      if (process.env.PANEL_ATTACHMENTS_SHOT) {
        await page.screenshot({ path: process.env.PANEL_ATTACHMENTS_SHOT + "-" + suffix + ".png" });
      }
    };
    await q("#herdr-refresh-btn").click();
    await q("[data-subview=new_chat]").click();
    await q("[data-pick-agent=codex]").click();
    const chooser = page.waitForEvent("filechooser");
    await fresh.locator("[data-attachment-add]").click();
    await (await chooser).setFiles([image, text]);
    assert.equal(await chips(fresh).count(), 2);
    assert.equal(await fresh.locator(".panel-file-status").textContent(), "");
    assert(!(await fresh.locator(".panel-file-status").isVisible()));
    assert.deepEqual(await fresh.locator(".panel-file-label").allTextContents(), ["截图 1.png", "测试备注.txt"]);
    assert.equal(await fresh.locator(".panel-file-card small").count(), 0);
    assert.equal(await page.evaluate(() => events.staged.length), 0);
    await fresh.locator(".panel-file-icon img").waitFor();
    const demoImage = (await q(".new-chat-stage .new-chat-box").screenshot()).toString("base64");
    await chips(fresh).last().click();
    assert.equal(await q(".panel-file-body pre").textContent(), text.buffer.toString());
    assert.equal(await q(".panel-file-body img").count(), 0);
    assert(!await page.evaluate(() => window.injected));
    await page.keyboard.press("Escape");
    await fresh.locator("[data-attachment-remove]").last().click();
    assert.equal(await chips(fresh).count(), 1);
    await q("[data-pick-agent=antigravity]").click();
    assert(await fresh.locator("[data-attachment-add]").isDisabled());
    await q("#new-chat-prompt").fill("不要偷偷漏发附件");
    await q("#new-chat-prompt").press("Control+Enter");
    assert.match(await fresh.locator(".panel-file-status").textContent(), /不支持附件/);
    assert.equal(await page.evaluate(() => events.sent.length), 0);
    await q("[data-pick-agent=codex]").click();
    await q("#new-chat-prompt").fill("/swarm test");
    await q("#new-chat-prompt").press("Control+Enter");
    assert.match(await fresh.locator(".panel-file-status").textContent(), /蜂巢/);
    assert.equal(await page.evaluate(() => events.sent.length), 0);
    await q("#new-chat-prompt").fill("");
    await q("#new-chat-prompt").press("Control+Enter");
    await page.waitForFunction(() => events.sent.length === 1);
    const first = await page.evaluate(() => events);
    assert.equal(first.staged[0].data, png);
    assert.equal(first.sent[0].sid, "chat-fresh");
    assert.equal(first.sent[0].prompt, "请查看附件。");
    assert.equal(first.sent[0].ids.length, 1);
    await chips(pane).first().click();
    await q(".panel-file-view img").waitFor();
    await q(".panel-file-view button").filter({ hasText:"保存到下载" }).click();
    assert.deepEqual(await page.evaluate(() => events.saved), first.sent[0].ids);
    await page.keyboard.press("Escape");
    await q('.conv-row[data-sid="chat-old"]').click();
    await chips(pane).nth(1).waitFor();
    assert.equal(await chips(pane).count(),2);
    await pane.locator(".panel-file-icon img").nth(1).waitFor();
    assert.equal(await pane.locator("details.mem-sources li").count(),2);
    assert.equal(await pane.locator(".mem-sources[open]").count(),0);
    await q('[data-view="settings"]').click();
    await q('[data-chat-display="citations"] [value="hidden"]').click();
    await q('[data-chat-display="attachments"] [value="compact"]').click();
    await q('[data-view="herdr"]').click();
    assert(await pane.locator(".mem-sources").isHidden());
    assert(await pane.locator(".panel-file-icon").first().isHidden());
    assert(await pane.locator(".panel-file-label").first().isVisible());
    await q('[data-view="settings"]').click();
    await q('[data-chat-display="citations"] [value="collapsed"]').click();
    await q('[data-chat-display="attachments"] [value="preview"]').click();
    await q('[data-view="herdr"]').click();
    assert.equal(await pane.locator(".mem-sources img").count(),0);
    assert.doesNotMatch(await pane.innerText(), /Panel附件|rollout_ids|test-id|oai-mem-citation|<image/);
    await pane.locator(".mem-sources summary").click();
    assert.match(await pane.innerText(),/MEMORY.md:12-14/);
    await pane.locator(".turn-assistant [data-msg-copy]").click();
    assert.equal(await page.evaluate(() => window.copied),"**已处理**");
    await pane.locator(".turn-user [data-msg-copy]").click();
    assert.equal(await page.evaluate(() => window.copied),"历史消息");
    assert.equal(await pane.locator(".turn-user-body").first().textContent(), "历史消息");
    await chips(pane).first().click();
    await q(".panel-file-view button").filter({hasText: "复制路径"}).click();
    assert.equal(await page.evaluate(() => window.copied), "D:/fixture/截图 1.png");
    await page.keyboard.press("Escape");
    await a.click();
    await pick(chat).setInputFiles({ name:"empty.md", mimeType:"text/plain", buffer:Buffer.alloc(0) });
    assert.match(await chat.locator(".panel-file-status").textContent(), /为空/);
    await b.click();
    await pick(chat).setInputFiles({...image, buffer: Buffer.alloc(5 * 1024 * 1024 + 1)});
    assert.match(await chat.locator(".panel-file-status").textContent(), /5 MiB/);
    assert.equal(await chips(chat).count(), 0);
    await a.click();
    await input.evaluate((el, data) => {
      for (let i=0; i<2; i++) {
        const tr = new DataTransfer();
        tr.items.add(new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], "image.png", {type:"image/png"}));
        el.dispatchEvent(new ClipboardEvent("paste", {clipboardData:tr, bubbles:true, cancelable:true}));
      }
    },demoImage);
    const names = await chat.locator(".panel-file-label").allTextContents();
    assert.equal(new Set(names).size,2);
    for (const name of names) assert.match(name,/^粘贴图片-\d{8}-\d{6}-\d+\.png$/);
    for(let i=0;i<2;i++) await chat.locator("[data-attachment-remove]").first().click();
    await input.evaluate((el, data) => {
      const tr = new DataTransfer();
      tr.items.add(new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], "粘贴截图.png", {type:"image/png"}));
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: tr, bubbles:true, cancelable:true }));
    }, demoImage);
    await pane.evaluate(el => {
      const tr = new DataTransfer();
      tr.items.add(new File(["示例文件"], "说明.md", { type: "text/markdown" }));
      for (const type of ["dragover", "drop"]) el.dispatchEvent(new DragEvent(type, { dataTransfer:tr, bubbles:true, cancelable:true }));
    });
    assert.equal(await chips(chat).count(), 2);
    await input.fill("请结合截图和说明看一下。");
    await b.click();
    assert.equal(await chips(chat).count(), 0);
    await a.click();
    assert.equal(await chips(chat).count(), 2);
    assert(!(await chat.locator(".panel-file-status").isVisible()));
    assert.equal(await chat.locator(".panel-file-card small").count(), 0);
    await shot("draft");
    await chips(chat).first().click();
    await q(".panel-file-view img").waitFor();
    const dialogBox = await q(".panel-file-view").boundingBox();
    assert(dialogBox.x > 0 && dialogBox.y > 0);
    await shot("preview");
    await page.keyboard.press("Escape");
    await page.evaluate(() => { window.failOnce = true; });
    await send();
    await q("[data-msg-retry]").waitFor();
    await input.fill("新的草稿");
    await pick(chat).setInputFiles(text);
    await q("[data-msg-retry]").click();
    await page.waitForFunction(() => events.sent.length === 3);
    const retry = await page.evaluate(() => events);
    assert.equal(retry.staged.length, 3);
    assert.equal(retry.staged[1].data, demoImage);
    assert.equal(Buffer.from(retry.staged[2].data, "base64").toString(), "示例文件");
    assert.deepEqual(retry.sent[1], retry.sent[2]);
    assert.equal(retry.sent[1].ids.length, 2);
    assert.equal(await chips(chat).count(), 1);
    assert.equal(await input.inputValue(), "新的草稿");
    await pane.locator(".turn-assistant").waitFor();
    await shot("sent");
    await pane.locator("[data-msg-edit]").click();
    await q(".msg-edit-input").fill("对照检查。");
    await q(".msg-edit-input").press("Control+Enter");
    await page.waitForFunction(() => events.sent.length === 4);
    assert.deepEqual(await page.evaluate(() => events.sent[3].ids), retry.sent[1].ids);
    await b.click();
    await pick(chat).setInputFiles([image, text]);
    await page.evaluate(() => { window.pauseStage = true; });
    await input.fill("发送前取消");
    await send();
    await page.waitForFunction(() => !!window.resumeStage);
    await q("#herdr-send-btn[data-action=stop]").click();
    await page.evaluate(() => window.resumeStage());
    await pane.getByText(/未向代理发送/).first().waitFor();
    assert.equal(await page.evaluate(() => events.sent.length), 4);
    assert.equal(await page.evaluate(() => events.staged.length), 4);
    await pane.locator("[data-msg-edit]").click();
    await pane.locator("[data-attachment-edit] [data-attachment-remove]").last().click();
    await q(".msg-edit-input").fill("只发截图");
    await q(".msg-edit-input").press("Control+Enter");
    await page.waitForFunction(() => events.sent.length === 5);
    assert.equal(await page.evaluate(() => events.sent.at(-1).ids.length), 1);
    assert.equal(await page.evaluate(() => events.staged.length), 4);
    await a.click();
    assert.equal(await chips(chat).count(), 1);
    assert.equal(await input.inputValue(), "新的草稿");
    await q('.conv-row[data-term="t-upload"]').click();
    await input.fill("不会自动执行");
    await pick(chat).setInputFiles(text);
    assert(!(await chat.locator(".panel-file-status").isVisible()));
    assert.match(await chat.locator("#herdr-send-btn").getAttribute("aria-label"), /上传到终端/);
    await page.evaluate(() => { window.failPut = true; });
    await send();
    await pane.getByText(/terminal unavailable/).first().waitFor();
    assert.equal(await chips(chat).count(), 1);
    await send();
    await pane.getByText("复制终端路径").click();
    assert.equal(await page.evaluate(() => window.copied), "/work/fixture/测试备注.txt");
    assert.equal(await input.inputValue(), "不会自动执行");
    assert.deepEqual(await page.evaluate(() => events.input), []);
    assert.equal(await page.evaluate(() => events.put.length), 2);
    assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes("粘贴截图")), false);
    await q('.conv-row[data-past="past:codex:D:/fixture/archive.jsonl"]').click();
    await pane.getByText("以前的问题").waitFor();
    await pick(chat).setInputFiles(image);
    await input.fill("历史会话继续");
    await send();
    await page.waitForFunction(() => events.sent.length === 6);
    const past = await page.evaluate(() => events.sent.at(-1));
    assert.equal(past.sid, "D:/fixture/archive.jsonl");
    assert.equal(past.ids.length, 1);
    assert.equal(past.prompt, "历史会话继续");
    await pane.locator(".turn-assistant").waitFor();
    assert.equal(await chips(pane).count(), 1);
    assert.deepEqual(errors, []);
    console.log("PASS clean attachment row, contextual validation, picker, paste, drop, preview safety, size guards, new conversation, protected history, past session continuation, unsupported adapter refusal, attachment retry/edit/remove, staging cancellation, isolated drafts, terminal staging without Enter");
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
