// Exercise the real sidebar against local fixtures. No agent or terminal is contacted.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

async function run() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 }, deviceScaleFactor: 1.75 });
    const root = path.resolve(__dirname, "../src");
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(7000);
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      const file = path.resolve(root, "." + url.pathname);
      if (url.hostname !== "panel.test" || !file.startsWith(root + path.sep)) return route.abort();
      if (url.pathname !== "/scripts/api.js") return route.fulfill({path: file});
      const body = fs.readFileSync(file, "utf8") + "\n" + String.raw`
        const cwd = "D:/workspace/TCP";
        const stamp = new Date(2026, 11, 18, 9, 57).getTime();
        const title = "好的，首先呢就是Q量表与M量表的映射问题，请整理相关实验结果";
        const same = "你整理一下实验结果";
        const past = (agent, id, title, n) => ({
          agent, id, title, cwd, session_id:id, path:id, updated_at:stamp - n * 60000
        });
        Object.assign(api, {
          herdrAgentList: async () => [
            {agent:"codex", id:"chat-current", agent_session_id:"root", title, cwd, updated_ms:stamp-120000},
            {agent:"claude", id:"chat-panel", agent_session_id:"managed", title:same, cwd, updated_ms:stamp},
          ],
          listAgentSessions: async () => [
            {...past("codex","root",title,-1), children:[
              {...past("codex","child",title,1), member_name:"reviewer"}
            ]},
            past("claude","managed","继续",0),
            past("claude","original",same,4),
            past("codex","handoff","交接文件已保存到 D:/workspace/TCP/项目交接说明.md",20),
            past("omp","short","run",30),
            past("codex","english","Review " + "verylongword".repeat(12),40),
            {...past("codex","old-segment","旧分段",60), session_id:"handoff"},
          ],
          listHerdrTerminals: async () => [],
          scanHerdrActivity: async () => [],
          runningHerdrTurns: async () => [],
          getChatTranscript: async () => null,
        });
      `;
      return route.fulfill({body, contentType:"application/javascript"});
    });
    await page.goto("http://panel.test/index.html");
    const group = page.locator(".folder-group").filter({has: page.locator('[data-sid="chat-current"]')});
    const rows = group.locator(".conv-row");
    await group.locator('[data-past="past:english"]').waitFor();
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await rows.count(), 6, "One row per native session, no child duplicates");
    assert.equal(await rows.first().getAttribute("data-sid"), "chat-current");
    assert.equal(await rows.first().locator(".conv-age").textContent(), "12-18 09:58");
    assert.equal(await group.locator('[data-past="past:handoff"]').count(), 1, "Latest segment must own the row");
    const same = rows.filter({hasText:"你整理一下实验结果"});
    assert.equal(await same.count(), 2, "Distinct session IDs must survive a title collision");
    assert.deepEqual(await same.locator(".conv-age").allTextContents(), ["12-18 09:57", "12-18 09:53"]);
    for (const width of [900, 1120, 1600]) {
      await page.setViewportSize({width, height:740});
      if (width === 900) {
        const times = await same.locator(".conv-age").allInnerTexts();
        assert(times[0].includes("09:57") && times[1].includes("09:53"),"Same-day duplicates remain distinguishable on a narrow sidebar");
      }
      if (width === 1120 && process.env.HERDR_SIDEBAR_SHOT) {
        await group.screenshot({path:process.env.HERDR_SIDEBAR_SHOT});
      }
      const metrics = await rows.evaluateAll(nodes => nodes.map(node => {
        const title = node.querySelector(".conv-title");
        const age = node.querySelector(".conv-age");
        const list = node.closest(".session-list");
        const box = el => el.getBoundingClientRect();
        return {
          gap: box(age).left - box(title).right,
          overflow: list.scrollWidth - list.clientWidth,
          clipped: title.scrollWidth > title.clientWidth && getComputedStyle(title).textOverflow === "ellipsis",
          tooltip: node.title.includes(title.textContent),
        };
      }));
      assert(metrics.every(row => row.gap >= 6 && !row.overflow && row.tooltip), JSON.stringify(metrics));
      assert(metrics[0].clipped && metrics.at(-1).clipped && !metrics[4].clipped);
    }
    assert.match(await same.first().getAttribute("title"), /面板/);
    assert.match(await same.last().getAttribute("title"), /历史/);
    await rows.first().click();
    await page.locator("#swarm-open").click();
    await page.locator("#swarm-panel [data-open-record]").waitFor();
    assert.deepEqual(errors, []);
    console.log("Sidebar titles, timestamps, native session identity and child grouping passed");
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
