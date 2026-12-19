// Run with Node, Playwright and Edge. No live terminals, files or models.
const { chromium } = require("playwright");
const path = require("node:path");
const assert = require("node:assert/strict");

async function run() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 680 } });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const root = path.resolve(__dirname, "../src");
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      const file = path.resolve(root, "." + url.pathname);
      return url.hostname === "panel.test" && file.startsWith(root + path.sep)
        ? route.fulfill({ path: file }) : route.abort();
    });
    await page.goto("http://panel.test/index.html");
    await page.evaluate(async () => {
      const { api } = await import("/scripts/api.js");
      const agent = "omp", cwd = "D:/demo";
      const sessions = ["chat-a", "chat-b"].map(id => ({ id, title: id, agent, cwd }));
      window.sent = [];
      window.terminalSends = [];
      Object.assign(api, {
        herdrAgentList: async () => structuredClone(sessions),
        getChatTranscript: async () => null,
        herdrAgentCreate: () => new Promise(resolve => {
          window.finishCreate = () => {
            const created = { id: "chat-c", title: "chat-c", agent, cwd };
            sessions.push(created);
            resolve(created);
          };
        }),
        herdrAgentSend: async (id, text) => { sent.push([id, text]); return { reply: "ok" }; },
        listHerdrTerminals: async () => [{id:"t-draft", title:"test", is_live:true, agent}],
        getHerdrTranscript: async () => ({ available:true, detail:{turns:[]} }),
        subscribeHerdrStream: async () => {},
        sendHerdrPrompt: (id, text) => new Promise((_, reject) => {
          terminalSends.push([id, text]);
          window.failTerminal = () => reject(Error("offline"));
        }),
      });
    });
    const q = selector => page.locator(selector);
    const a = q('.conv-row[data-sid="chat-a"]');
    const b = q('.conv-row[data-sid="chat-b"]');
    const terminal = q('.conv-row[data-term="t-draft"]');
    const input = q("#herdr-prompt-input");
    const fresh = q("#new-chat-prompt");
    const newChat = q("[data-subview=new_chat]");
    await q("#herdr-refresh-btn").click();
    await a.click();
    const raw = "  给 A 的草稿\n第二行  ";
    await input.fill(raw);
    await b.click();
    assert.equal(await input.inputValue(), "");
    await input.fill("发给 B");
    await a.click();
    assert.equal(await input.inputValue(), raw);
    await b.click();
    await input.press("Control+Enter");
    await page.waitForFunction(() => sent.length === 1);
    await a.click();
    assert.equal(await input.inputValue(), raw);
    await b.click();
    assert.equal(await input.inputValue(), "");

    await terminal.click();
    const command = "  test terminal draft  ";
    await input.fill(command);
    await input.press("Control+Enter");
    await page.waitForFunction(() => terminalSends.length === 1);
    await input.fill("下一条");
    await input.press("Control+Enter");
    await b.click();
    await input.fill("留给 B");
    await page.evaluate(() => failTerminal());
    assert.equal(await input.inputValue(), "留给 B");
    await terminal.click();
    assert.equal(await input.inputValue(), "下一条");
    assert.deepEqual(await page.evaluate(() => terminalSends), [["t-draft", command.trim()]]);
    await input.fill(command);
    await input.press("Control+Enter");
    await page.waitForFunction(() => terminalSends.length === 2);
    await a.click();
    await page.evaluate(() => failTerminal());
    await terminal.click();
    assert.equal(await input.inputValue(), command);

    await newChat.click();
    await fresh.fill("新建对话");
    await a.click();
    assert.equal(await input.inputValue(), raw);
    await newChat.click();
    assert.equal(await fresh.inputValue(), "新建对话");
    await fresh.press("Control+Enter");
    await page.waitForFunction(() => !!window.finishCreate);
    await fresh.fill("另一个新会话的草稿");
    await b.click();
    await page.evaluate(() => finishCreate());
    await page.waitForFunction(() => sent.length === 2);
    assert.deepEqual(await page.evaluate(() => sent), [["chat-b","发给 B"], ["chat-c","新建对话"]]);
    assert.ok(await b.evaluate(el => el.classList.contains("is-selected")));
    assert.equal(await input.inputValue(), "留给 B");
    await newChat.click();
    assert.equal(await fresh.inputValue(), "另一个新会话的草稿");
    assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes("草稿")), false);
    assert.deepEqual(errors, []);
    console.log("PASS session drafts, sends, terminal failure, duplicate guard, new-chat navigation and delayed create");
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
