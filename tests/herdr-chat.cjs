// Run with Node, Playwright and Edge. No live model calls or OS clipboard writes.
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
    const q = selector => page.locator(selector);
    await q("[data-subview=new_chat]").click();
    await page.evaluate(async () => {
      const { api } = await import("/scripts/api.js");
      const create = api.herdrAgentCreate;
      window.prompts = [];
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: async value => { window.copied = value; } },
      });
      api.herdrAgentCreate = (_, ...args) => create("omp", ...args);
      api.herdrAgentSend = (_, prompt) => new Promise(resolve => {
        window.prompts.push(prompt);
        window.finish = reply => resolve({ reply, thinking_text: "hidden", actual_model: "demo" });
      });
      // Creating a chat must not wait for unrelated background polls.
      api.scanHerdrActivity = () => new Promise(() => {});
    });
    const original = "帮我检查这段代码\n保留原始格式";
    const code = "  const x = 1;\n  console.log(x);";
    const markdown = "**检查完成**\n\n```js\n" + code + "\n```\n\n没有错误。";
    await q("#new-chat-prompt").fill(original);
    await q("#new-chat-prompt").press("Control+Enter");
    await q("[data-stream]").waitFor();
    assert(await q("#herdr-send-btn").isDisabled());
    await q("#herdr-prompt-input").fill("另一个草稿");
    await q("#herdr-prompt-input").press("Control+Enter");
    assert.deepEqual(await page.evaluate(() => window.prompts), [original]);
    await q("#herdr-queue").getByText("取回").click();
    await page.evaluate(answer => finish(answer), markdown);
    const answer = q('[data-role="assistant"]');
    await answer.locator("[data-msg-copy]").click();
    assert.equal(await page.evaluate(() => window.copied), markdown);
    await answer.locator("[data-copy-code]").click();
    assert.equal(await page.evaluate(() => window.copied), code);
    await q("[data-msg-edit]").click();
    const editor = q(".msg-edit-input");
    assert.equal(await editor.inputValue(), original);
    await editor.fill("  ");
    assert(await q("[data-msg-edit-save]").isDisabled());
    await editor.press("Escape");
    assert.equal(await q(".turn-user-body").textContent(), original);
    await q("[data-msg-edit]").click();
    await editor.fill("再检查一次\n只说明改动");
    if (process.env.PANEL_SCREENSHOT) await q("#herdr-chat-pane").screenshot({ path: process.env.PANEL_SCREENSHOT });
    await editor.press("Control+Enter");
    await page.waitForFunction(() => prompts.length === 2);
    await page.evaluate(() => finish(""));
    await q("[data-msg-retry]").waitFor();
    assert.equal(await answer.count(), 1);
    assert.equal(await q(".turn-user-body").first().textContent(), original);
    await q("[data-msg-retry]").click();
    await page.waitForFunction(() => prompts.length === 3);
    await page.evaluate(() => finish(""));
    await q("[data-msg-retry]").waitFor();
    assert.equal(await q(".turn-user-body").count(), 2);
    assert.equal(await q("[data-msg-retry]").count(), 1);
    await q("[data-msg-retry]").click();
    await page.waitForFunction(() => prompts.length === 4);
    await page.evaluate(() => finish("第二次回复"));
    await answer.filter({ hasText: "第二次回复" }).waitFor();
    assert.equal(await q("[data-msg-retry]").count(), 0);
    assert.equal(await q("#herdr-prompt-input").inputValue(), "另一个草稿");
    assert.deepEqual(await page.evaluate(() => prompts), [original, ...Array(3).fill("再检查一次\n只说明改动")]);
    assert.deepEqual(errors, []);
    console.log("PASS first send, duplicate suppression, raw copy, code, cancel, edit, error, retry, draft");
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
