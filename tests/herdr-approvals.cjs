// Edge, Playwright and Node. Run the real page and its approval UI; the only
// injected data is a pending queue in the existing mock API (no model calls).
const { chromium } = require("playwright");
const path = require("node:path");
const fs = require("node:fs");
const assert = require("node:assert/strict");

(async function () {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const root = path.resolve(__dirname, "../src");
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      const file = path.resolve(root, "." + url.pathname);
      if (url.hostname !== "panel.test" || !file.startsWith(root + path.sep)) return route.abort();
      if (url.pathname === "/scripts/api.js") {
        const mock = fs.readFileSync(file, "utf8") + "\n" + [
          "window.replies = [];",
          "window.offline = false;",
          "window.setRows = rows => { window.rows = rows; emitMock('herdr-approvals', null); };",
          "api.pendingApprovals = async () => { if (window.offline) throw new Error('offline'); return window.rows || []; };",
          "api.resolveApproval = async (sid, key, allow, session) => {",
          "  if (!window.rows.some(r => r.session_id === sid && r.key === key)) throw new Error('stale');",
          "  window.replies.push([sid,key,allow,session]);",
          "  await new Promise(resolve => setTimeout(resolve, 60));",
          "  window.setRows(window.rows.filter(r => r.key !== key));",
          "};",
        ].join("\n");
        return route.fulfill({ body: mock, contentType: "application/javascript" });
      }
      return route.fulfill({path:file});
    });
    await page.goto("http://panel.test/index.html");
    const q = selector => page.locator(selector);
    const trigger = q("#herdr-approvals-btn");
    const modal = q("#herdr-approvals");
    await q("[data-subview=new_chat]").click();
    await q("#new-chat-prompt").waitFor();
    assert(await trigger.isHidden());
    assert.equal(await trigger.count(),0);
    const a = { key:"a", agent:"codex", session_id:"chat-one", title:"测试新会话", cwd:"D:\\code\\panel",
      action:"执行命令", detail:"echo 'example' <script>window.injected=true</script>\n" + "1234".repeat(50),
      reason:"<img src=x onerror=window.injected=true>检查工作区。", scope:"once", can_allow:true, can_session:true };
    const b = { ...a, key:"b", session_id:"past:claude:archive", agent:"claude", scope:"rules", action:"使用 Edit",
      title:"历史会话", detail:"编辑 README.md", reason:"只修改这次说明。" };
    const reset = rows => page.evaluate(rows => window.setRows(rows), rows);
    await reset([a,b]);
    await modal.locator("[data-decision=session]").first().waitFor();

    const allow = q('[data-request="a"] [data-decision="allow"]');
    await allow.waitFor();
    assert.equal(await modal.locator("img,script").count(),0);
    assert.equal(await page.evaluate(() => window.injected),undefined);
    assert.equal(await q('[data-request="a"] pre').textContent(),a.detail);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.decision),undefined);
    assert.ok(await modal.evaluate(e => e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().bottom <= innerHeight));
    await allow.evaluate(el => { el.click(); el.click(); });
    await q('[data-request="a"]').waitFor({state:"detached"});
    assert.equal(await q('[data-request="b"] [data-decision="allow"]').isVisible(),false);
    await q('[data-request="b"] summary').click();
    assert.equal(await q('[data-request="b"] [data-decision="session"]').innerText(),"始终允许（按规则）");
    await q('[data-request="b"] [data-decision="deny"]').click();
    await q('[data-request="b"]').waitFor({state:"detached"});
    assert.deepEqual(await page.evaluate(() => window.replies), [["chat-one","a",true,false],["past:claude:archive","b",false,false]]);
    await page.keyboard.press("Escape");
    await reset([{ ...a, key:"decline-only", can_allow:false, can_session:true }]);

    await q('[data-request="decline-only"] [data-decision="deny"]').waitFor();
    assert.equal(await q('[data-decision="allow"]').count(),0);
    await q('[data-request="decline-only"] [data-decision="session"]').click();
    await q('[data-request="decline-only"]').waitFor({state:"detached"});
    await page.evaluate(() => { window.offline = true; window.dispatchEvent(new Event("focus")); });
    await modal.getByText("重新连接").waitFor();
    await page.evaluate(row => { window.rows = [row]; window.offline = false; },{ ...a, key:"reloaded", scope:"turn" });
    await modal.getByText("重新连接").click();

    assert.equal(await q('[data-request="reloaded"] [data-decision="allow"]').innerText(),"允许本轮");
    await page.keyboard.press("Escape");
    assert.equal((await page.evaluate(() => window.replies)).length,3);
    if (process.env.PANEL_SCREENSHOT) {
      await reset([
        { ...a, key:"screen-one", title:"项目 · 前端测试", session_id:"chat-6279-1797504806279",
          detail:"npm test -- --runInBand", reason:"运行项目测试并检查本轮修改。" },
        { ...b, key:"screen-two", title:"项目 · 说明文档" },
      ]);
  
      await q('[data-request="screen-one"] [data-decision="allow"]').waitFor();
      await page.screenshot({path:process.env.PANEL_SCREENSHOT});
    }
    assert.deepEqual(errors,[]);
    console.log("Approval UI: scoped allow/deny, replay, focus/reconnect, escaping, turn grant and cancellation passed.");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
