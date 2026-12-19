// Serve the standalone SDK sample and one deliberately broken extension in
// memory. No test extensions are ever registered in the packaged application.
const { chromium } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, "../src"),
  sample = path.resolve(__dirname, "../examples/counter");
const extra = String.raw`
import counter from "./counter/manifest.js";
bundled.push({manifest:counter,load:()=>import("./counter/index.js")});
bundled.push({
 manifest:{...counter,id:"slow-test",name:"Slow",services:["slowService"]},
 load:async()=>({async activate(ctx){
   ctx.services.provide("slowService",{});
   window.slowSignal=ctx.signal;
   await new Promise(resolve=>window.continueSlow=resolve);
   return {dispose(){window.slowCleaned=true;}};
 }})
});
bundled.push({
 manifest:{...counter,id:"lifecycle-test",name:"Lifecycle",services:["otherCounter"],permissions:[...counter.permissions,"poll","metrics"]},
 load:async()=>({activate(ctx) {
   window.ctx=ctx;
   window.ticks=0;window.disposed=0;window.eventsSeen=[];
   ctx.events.on("counter:change",n=>eventsSeen.push(n));
   ctx.events.on("host:view",name=>eventsSeen.push(name));
   ctx.services.provide("otherCounter",{online:true});
   ctx.onDispose(()=>window.disposed++);
   ctx.metric("API","v1");
   ctx.interval(()=>window.ticks++,25);
   ctx.listen(window,"counter-incremented",()=>window.ticks++);
   ctx.commands.register("hello","问好",()=>42);
   ctx.storage.set("count",810);
   return {dispose(){window.disposed++;}};
 }})
});
bundled.push({
 manifest:{...counter,id:"failure-test",name:"Broken",services:["failedService"]},
 load:async()=>({activate(c){
   c.services.provide("failedService",{});
   if (!window.recovered) throw Error("测试启动失败");
   c.root.textContent="插件已恢复";
 }})
});
`;
(async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1120, height: 740 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(6000);
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url()),
        file = path.resolve(root, "." + url.pathname);
      if (url.hostname !== "panel.test" || !file.startsWith(root + path.sep)) return route.abort();
      if (url.pathname === "/plugins/registry.js")
        return route.fulfill({
          body: fs.readFileSync(file, "utf8") + "\n" + extra,
          contentType: "application/javascript",
        });
      if (["/plugins/counter/index.js", "/plugins/counter/manifest.js"].includes(url.pathname))
        return route.fulfill({ path: path.join(sample, path.basename(file)) });
      return route.fulfill({ path: file });
    });
    await page.goto("http://panel.test/index.html");
    const q = (sel) => page.locator(sel);
    const select = async (id) => {
      await q("[data-view=plugins]").click();
      await q('[data-select="' + id + '"]').click();
    };
    const enabled = async (name) =>
      page.evaluate(
        async (id) => Boolean((await import("/scripts/plugins/services.js")).getService(id)),
        name,
      );
    await page.waitForFunction(() => window.slowSignal);
    await q("#hub-search-input").waitFor({ state: "attached", timeout: 2400 });
    await q("[data-subview=new_chat]").click();
    await q("#new-chat-prompt").fill("其他插件仍在启动");
    await q("[data-open-swarm]").click();
    await q("#swarm-panel").waitFor();
    await q("#swarm-panel [data-swarm-close]").click();
    await select("slow-test");
    assert(!(await enabled("slowService")));
    await q("#view-plugins [data-action=toggle]").click();
    await page.waitForFunction(() => slowSignal.aborted);
    await page.evaluate(() => window.continueSlow());
    await page.waitForFunction(() => window.slowCleaned);
    assert.equal(await q("#view-slow-test").count(), 0);
    assert(!(await enabled("slowService")));
    await q("[data-view=counter]").click();
    await q("#view-counter button").click();
    assert.equal(await q("#view-counter h2").innerText(), "已完成 1 项");
    assert(await enabled("exampleCounter"));
    assert(!(await enabled("failedService")));
    assert.equal(await page.evaluate(() => ctx.services.get("exampleCounter").read()), 1);
    assert.equal(await page.evaluate(() => ctx.storage.get("count")), 810);
    assert.equal(await page.evaluate(() => ctx.commands.execute("hello")), 42);
    assert(await page.evaluate(() => eventsSeen.includes("counter") && eventsSeen.includes(1)));
    assert.match(await page.evaluate(() => ctx.call("open").catch((e) => e.message)), /权限/);
    assert.equal(await q("#view-failure-test").count(), 0);
    await select("counter");
    await q('#view-plugins [data-tab="settings"]').click();
    await q("#plugin-setting-unit").fill("条记录");
    await q(".plugin-form [type=submit]").click();
    await q("#view-plugins").getByText("设置已保存", { exact: true }).waitFor();
    assert.equal(await q("#view-counter h2").textContent(), "已完成 1 条记录");
    await select("failure-test");
    await q("#view-plugins [data-error]").getByText("测试启动失败").waitFor();
    await page.evaluate(() => (window.recovered = true));
    await q("#view-plugins [data-action=retry]").click();
    await q("[data-view=failure-test]").click();
    await q("#view-failure-test").getByText("插件已恢复").waitFor();
    assert(await enabled("failedService"));
    await page.waitForFunction(() => ticks > 0);
    await select("lifecycle-test");
    await q("#view-plugins [data-action=toggle]").click();
    await page.waitForFunction(() => window.disposed === 2);
    assert(!(await enabled("otherCounter")));
    assert.equal(await q("#plugin-metrics [data-plugin=lifecycle-test]").count(), 0);
    assert.equal(await page.evaluate(() => ctx.signal.aborted), true);
    const old = await page.evaluate(() => ({ ticks, n: eventsSeen.length }));
    await page.evaluate(() => dispatchEvent(new CustomEvent("counter-incremented")));
    await q("[data-view=counter]").click();
    await q("#view-counter button").click();
    assert.deepEqual(await page.evaluate(() => ({ ticks, n: eventsSeen.length })), old);
    assert.equal(await q("#view-counter h2").innerText(), "已完成 2 条记录");
    await page.reload();
    await q("[data-view=counter]").click();
    assert.equal(await q("#view-counter h2").innerText(), "已完成 2 条记录");
    assert.equal(await q("[data-view=lifecycle-test]").count(), 0);
    await q("[data-view=herdr]").click();
    await q("[data-subview=new_chat]").click();
    await q("#new-chat-prompt").fill("核心仍然可用");
    assert.deepEqual(errors, []);
    console.log(
      "PASS SDK example, independent startup, mid-activation cancellation, events, service cleanup, namespaced storage, permissions, failed activation, retry, disposal and restart",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
