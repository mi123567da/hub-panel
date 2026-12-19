// Offline integration of native fixtures, real plugin registrations, and local packages.
const { chromium } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, "../src");
(async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(5500);
    const errors = [],
      q = (sel) => page.locator(sel);
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    page.on("console", (e) => {
      if (["error", "warning"].includes(e.type())) console.log(e.text().slice(0, 300));
    });
    const fixture = String.raw`
    window.pluginCalls=[];
    window.events=mockEventListeners;
    window.emit=emitMock;
    const invokePlugin=api.pluginInvoke;
    api.pluginInvoke=async(id,command,p)=>{
      window.pluginCalls.push([id,command]);
      if (window.slow===id && command==="overview") {
        window.slow=null;
        return new Promise(resolve=>{window.release=()=>resolve({stat:{download_speed:1000000000,num_active:20}});});
      }
      if (window.offline===id) throw Error("测试连接失败");
      return invokePlugin(id,command,p);
    };
    api.copyText=async text=>window.copied=text;
  `;
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url()),
        file = path.resolve(root, "." + url.pathname);
      if (url.hostname !== "panel.test" || !file.startsWith(root + path.sep) || !fs.existsSync(file))
        return route.abort();
      if (url.pathname === "/scripts/api.js")
        return route.fulfill({
          body: fs.readFileSync(file, "utf8") + "\n" + fixture,
          contentType: "application/javascript",
        });
      return route.fulfill({ path: file });
    });
    const shot = async (name) => {
      if (process.env.PLUGIN_SHOTS)
        await page.screenshot({ path: path.join(process.env.PLUGIN_SHOTS, "plugins-" + name + ".png") });
    };
    await page.goto("http://panel.test/index.html");
    const manager = q("#view-plugins"),
      button = (action) => manager.locator('[data-action="' + action + '"]'),
      row = (id) => manager.locator('[data-select="' + id + '"]');
    const manage = () => q("[data-view=plugins]").click();
    const nav = (id) => q('#plugin-nav [data-view="' + id + '"]');
    const metric = (id) => q('#plugin-metrics [data-plugin="' + id + '"]');
    const selectTab = (tab) => manager.locator('[data-tab="' + tab + '"]').click();
    await manage();

    const toggle = async (id, on) => {
      await row(id).click();
      assert.equal(await button("toggle").getAttribute("aria-checked"), String(!on));
      await button("toggle").click();
      await manager.locator('[role=switch]:enabled[aria-checked="' + on + '"]').waitFor();
      await nav(id).waitFor({ state: on ? "visible" : "detached" });
    };
    const openSearch = async (query) => {
      await q("#btn-quick-search").click();
      await q("#hub-search-input").fill(query);
    };
    const hits = q("#hub-search-list");
    const counts = () =>
      page.evaluate(() =>
        Object.fromEntries(
          ["aria2-event", "hub-agy-quota-updated"].map((n) => [n, events.get(n)?.size || 0]),
        ),
      );
    await q("[data-health][data-level=online]").waitFor();
    assert.equal(await q(".plugin-row").count(), 2);
    assert.deepEqual(await counts(), { "aria2-event": 1, "hub-agy-quota-updated": 1 });
    assert.equal(await metric("magpie").locator("strong").innerText(), "10%");
    await shot("overview");
    await selectTab("api");
    await manager.getByText("agentTelemetry", { exact: true }).waitFor();
    await selectTab("settings");
    const token = q("#plugin-setting-token");
    assert.equal(await token.inputValue(), "");
    await token.fill("only-demo-not-a-real-key");
    await button("test").click();
    await manager.getByText(/预览模拟通过/).waitFor();
    await q(".plugin-form button[type=submit]").click();
    await manager.getByText("设置已保存", { exact: true }).waitFor();
    assert.equal(await token.inputValue(), "");
    assert(!(await page.evaluate(() => JSON.stringify(localStorage).includes("only-demo-not-a-real-key"))));
    const clear = manager.locator('[data-clear="token"]');
    await clear.check();
    await button("test").click();
    await manager.getByText(/预览模拟通过/).waitFor();
    assert(await token.isDisabled());
    await clear.uncheck();
    assert(await token.isEnabled());
    await nav("magpie").click();
    await q('[data-mtab="requests"]').click();
    await q("#magpie-history-btn").click();
    await q("#magpie-history-card").waitFor();
    await q("#magpie-cfg-toggle-btn").click();
    assert.equal(await q("#magpie-inline-token").inputValue(), "");
    await page.evaluate(() => {
      window.oldGateway = document.querySelector("#view-magpie");
      window.oldDownloader = document.querySelector("#view-aria2");
    });
    await q("#magpie-inline-url").fill("http://127.0.0.1:7070");
    await q("#magpie-inline-save").click();
    await page.waitForFunction(() => !window.oldGateway.isConnected);
    await q("#view-magpie").waitFor();
    assert(await page.evaluate(() => window.oldDownloader.isConnected));
    assert.equal(await q("#magpie-inline-url").inputValue(), "http://127.0.0.1:7070");
    assert.equal(await q("#magpie-inline-token").getAttribute("placeholder"), "未配置");
    await nav("aria2").click();
    await q("#aria2-uri-input").fill("https://example.org/test-download.txt");
    await q("#aria2-add-btn").click();
    await q("#view-aria2").getByText("test-download.txt", { exact: true }).waitFor();
    await q("#aria2-pause-all-btn").click();
    await page.waitForFunction(() => document.querySelector("#cnt-active")?.textContent === "0");
    await openSearch("test-download");
    await hits.getByText("test-download.txt", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await manage();
    await row("aria2").click();
    await selectTab("settings");
    await q("#plugin-setting-dir").fill("D:/example-downloads");
    await q("#plugin-setting-split").fill("7");
    await q(".plugin-form button[type=submit]").click();
    await manager.getByText("设置已保存", { exact: true }).waitFor();
    await shot("settings");
    assert.equal(await q("#aria2-inline-split").inputValue(), "7");
    assert(await page.evaluate(() => window.oldDownloader.isConnected));
    await page.evaluate(() => {
      window.offline = "aria2";
    });
    await q("#plugin-setting-url").fill("http://127.0.0.1:7031/jsonrpc");
    await q(".plugin-form button[type=submit]").click();
    await manager.getByText("设置已保存", { exact: true }).waitFor();
    await page.waitForFunction(() => !window.oldDownloader.isConnected);
    await q("#plugin-metrics [data-plugin=aria2] strong").getByText("离线").waitFor();
    await openSearch("test-download");
    assert(!/test-download.txt/.test(await hits.innerText()));
    await page.keyboard.press("Escape");
    await page.evaluate(() => {
      window.offline = null;
      emit("aria2-event", {});
    });
    // The daemon's tasks were paused before the transport went offline.
    await q("#plugin-metrics [data-plugin=aria2] strong").getByText("0 B/s", { exact: true }).waitFor();
    assert.equal(await q("#cnt-active").textContent(), "0");
    assert.deepEqual(await counts(), { "aria2-event": 1, "hub-agy-quota-updated": 1 });
    await page.evaluate(() => {
      window.slow = "aria2";
      emit("aria2-event", {});
    });
    await page.waitForFunction(() => window.release);
    await toggle("aria2", false);
    await page.evaluate(() => release());
    assert.equal(
      await q(
        "#view-aria2,#aria2-confirm-modal,link[data-plugin=aria2],.metric-chip[data-plugin=aria2]",
      ).count(),
      0,
    );
    assert.equal((await counts())["aria2-event"], 0);
    await openSearch("test-download");
    assert(!/test-download.txt/.test(await hits.innerText()));
    await page.keyboard.press("Escape");
    await toggle("magpie", false);
    await q("#btn-refresh-all").click();
    await page.evaluate(() => {
      window.before = pluginCalls.length;
      emit("aria2-event", {});
      emit("hub-agy-quota-updated", {});
    });
    assert.equal(await q("#plugin-nav button,#plugin-metrics button,.composer-telemetry-capsule").count(), 0);
    assert.deepEqual(await counts(), { "aria2-event": 0, "hub-agy-quota-updated": 0 });
    await q('[data-view="herdr"]').click();
    await q("[data-subview=new_chat]").click();
    await q("#new-chat-prompt").fill("插件关闭时保留草稿");
    await q("#swarm-open").click();
    await q("#swarm-panel [data-swarm-close]").click();
    assert.equal(await q("#new-chat-prompt").inputValue(), "插件关闭时保留草稿");
    await q("#hub-chief-card").click();
    assert(await q("#chief-input").isDisabled());
    await q("#chief-refresh-models").click();
    await manager.waitFor();
    await q('[data-view="herdr"]').click();
    await q('[data-swarm-room="room-main"]').click();
    await q("#swarm-input").fill("普通消息");
    await q("#swarm-send-btn").click();
    assert.equal(await q("#swarm-input").inputValue(), "普通消息");
    await q("#swarm-input").fill("@Codex 继续");
    await q("#swarm-send-btn").click();
    await q("#herdr-subpanel-pane").getByText("@Codex 继续", { exact: true }).first().waitFor();
    assert.equal(await page.evaluate(() => pluginCalls.length - before), 0);
    await page.reload();
    await manage();
    assert.equal(await q("#plugin-nav button").count(), 0);
    assert.deepEqual(await page.evaluate(() => pluginCalls), []);
    await toggle("aria2", true);
    await q("#plugin-metrics [data-plugin=aria2] strong").getByText(/MB/).waitFor();
    assert.equal(await q("#aria2-inline-dir").inputValue(), "D:/example-downloads");
    await toggle("magpie", true);
    await toggle("aria2", false);
    await toggle("aria2", true);
    assert.deepEqual(await counts(), { "aria2-event": 1, "hub-agy-quota-updated": 1 });
    assert.equal(await q("#aria2-confirm-modal").count(), 1);
    await page.evaluate(() => {
      window.offline = "magpie";
      emit("hub-agy-quota-updated", {});
    });
    await row("magpie").click();
    await q("[data-health][data-level=offline]").waitFor();
    assert.equal(await button("toggle").getAttribute("aria-checked"), "true");
    await page.evaluate(() => {
      window.offline = null;
      emit("hub-agy-quota-updated", {});
    });
    await q("[data-health][data-level=online]").waitFor();
    await page.setViewportSize({ width: 900, height: 600 });
    await page.evaluate(async () => {
      document.documentElement.dataset.theme = "dark";
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    await row("aria2").click();
    await selectTab("settings");
    assert.equal(await q(".plugin-detail").evaluate((el) => el.scrollWidth - el.clientWidth), 0);
    await shot("dark");
    await manage();
    await button("guide").first().click();
    await button("copy-sample").click();
    const sample = await page.evaluate(() => JSON.parse(copied));
    await q(".plugin-dialog [data-dialog-close]").last().click();
    const importFile = async (data) =>
      q("[data-import-file]").setInputFiles({
        name: "local.hub.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(data)),
      });
    for (const bad of [
      { ...sample, apiVersion: 12 },
      { ...sample, id: "magpie" },
      { ...sample, id: "settings" },
      { ...sample, script: "alert()" },
      { ...sample, actions: [{ type: "open", target: "file:///x", label: "x" }] },
    ]) {
      await importFile(bad);
      await q(".plugin-dialog").getByText("无法导入").waitFor();
      await q(".plugin-dialog [data-dialog-close]").last().click();
    }
    await importFile({ ...sample, author: "<img onerror=alert()>", description: "<b>只显示文本</b>" });
    await q(".plugin-dialog").getByText("<b>只显示文本</b>", { exact: true }).waitFor();
    assert.equal(await nav(sample.id).count(), 0);
    await q(".plugin-dialog [data-dialog-ok]").click();
    await nav(sample.id).click();
    await q(".local-plugin-page textarea").fill("我的便签");
    await q(".local-plugin-page").getByText("查看 Swarm").click();
    await q("#swarm-panel").waitFor();
    await page.reload();
    await nav(sample.id).click();
    assert.equal(await q(".local-plugin-page textarea").inputValue(), "我的便签");
    await openSearch(">复制复核");
    await hits.getByText("复制复核模板", { exact: true }).click();
    assert.equal(await page.evaluate(() => copied), sample.actions[2].text);
    await manage();
    await row(sample.id).click();
    await button("remove").click();
    await q(".plugin-dialog [data-dialog-ok]").click();
    await nav(sample.id).waitFor({ state: "detached" });
    assert(!(await page.evaluate(() => JSON.stringify(localStorage).includes("我的便签"))));
    assert.deepEqual(errors, []);
    console.log(
      "PASS both native plugins, scoped endpoint reload, settings, refresh cancellation, unload & reload, Swarm without plugins, import permissions, commands, storage and uninstall",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
