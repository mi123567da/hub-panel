// Offline Edge test of the real app entry. No native file picker, network,
// clipboard write, model, or project files are used by these fixtures.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");

(async () => {
  const browser = await chromium.launch({channel:"msedge", headless:true});
  try {
    const page = await browser.newPage({viewport: {width:900,height:600}});
    page.setDefaultTimeout(4800);
    const errors = [];
    page.on("pageerror", err => errors.push(err.message));
    const root = path.resolve(__dirname, "../src");
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      const file = path.resolve(root, "." + url.pathname);
      return url.hostname === "panel.test" && file.startsWith(root + path.sep)
        ? route.fulfill({path:file}) : route.abort();
    });
    const a = "D:\\code\\demo-a", b = "D:\\code\\demo-b";
    await page.addInitScript(dirs => localStorage.setItem("hub-panel.recent-dirs", JSON.stringify(dirs)), [a,b]);
    await page.goto("http://panel.test/index.html");
    const q = selector => page.locator(selector);
    const row = name => q('[data-file="' + name + '"]');
    const waitText = (selector, text) => page.waitForFunction(([selector, text]) =>
      document.querySelector(selector)?.textContent.includes(text), [selector, text]);
    await q("[data-subview=new_chat]").click();
    await page.evaluate(async () => {
      const {api} = await import("/scripts/api.js");
      window.showFiles = (await import("/scripts/views/project-files.js")).openProjectFiles;
      window.audit = {picks:[], list:[], revoked:[], sent:[], reads:[]};
      api.herdrAgentSend = async (...args) => {audit.sent.push(args);};
      api.projectFilesPick = async root => {
        audit.picks.push(root);
        const token = "pf-cap-" + audit.picks.length;
        if (window.wrong) return {root:"D:\\other",token};
        if (window.delayed) return new Promise(resolve => {window.accept = () => resolve({root,token});});
        return {root,token};
      };
      api.projectFilesList = async (token,folder) => {
        audit.list.push([token,folder]);
        if (window.expired) throw Error("项目授权已失效");
        if (folder === "missing") throw Error("目录已删除");
        const entries = folder === "" ? [
          {name:"src",dir:true}, {name:"missing",dir:true}, {name:"vanished.md",size:20},
          {name:"delayed.txt",size:12}, {name:"report.html",size:35}, {name:"pack.bin",size:987654321},
        ] : [{name:"example.js",size:16}];
        return {entries,truncated:!folder};
      };
      api.projectFilesPreview = async (token,file) => {
        audit.reads.push([token,file]);
        if (file === "vanished.md") throw Error("文件已删除");
        if (file === "delayed.txt") return new Promise(resolve => {
          window.release = () => resolve({kind:"text",size:12,text:"stale output"});
        });
        if (file === "pack.bin") return {kind:"metadata",size:987654321,reason:"仅显示基本信息"};
        const text = file.endsWith(".html") ? '<img src="missing" onerror="window.UNSAFE=1">' : "const test = 42;";
        return {kind:"text",size:text.length,text};
      };
      api.projectFilesRevoke = async token => {audit.revoked.push(token);};
      api.copyText = async text => {audit.copied=text;};
    });
    const button = q("#herdr-project-files");
    const dialog = q(".project-files");
    const close = async () => {
      await page.keyboard.press("Escape");
      await dialog.waitFor({state:"detached"});
    };
    await q("#new-chat-prompt").fill("未发送的草稿");
    assert.equal(await q("#new-chat-branch").innerText(), a);
    assert.deepEqual(await page.evaluate(()=>audit.picks), []);
    assert.equal(await button.count(),0);
    await q("#new-chat-prompt").fill("/files");
    await q("#new-chat-prompt").press("Enter");
    await waitText(".pf-count","仅显示部分结果");
    assert.equal(await q(".project-files header code").innerText(),a);
    await row("missing").click();
    await waitText(".pf-list","目录已删除");
    await q(".pf-nav [data-home]").click();
    await row("vanished.md").click();
    await waitText(".pf-preview","文件已删除");
    assert.equal(await q(".pf-file button").isDisabled(),true);
    await row("delayed.txt").click();
    await row("report.html").click();
    await waitText(".pf-preview pre","<img src=");
    await page.evaluate(()=>release());
    assert.equal(await q(".pf-preview img").count(),0);
    assert.equal(await page.evaluate(()=>!!window.UNSAFE), false);
    assert.ok((await q(".pf-preview pre").textContent()).startsWith("<img "));
    await row("pack.bin").click();
    await waitText(".pf-preview","仅显示基本信息");
    await row("src").click();
    await row("src/example.js").click();
    await waitText(".pf-preview pre","const test");
    await q(".pf-file button").click();
    assert.equal(await page.evaluate(()=>audit.copied),"src/example.js");
    if (process.env.PF_SCREENSHOTS) await page.screenshot({path:path.join(process.env.PF_SCREENSHOTS,"project-files.png")});
    await close();
    await page.evaluate(async root => {window.expired=true; await showFiles(root,"src/example.js");},a);
    await waitText(".pf-notice","项目授权已失效");
    await page.evaluate(()=>{window.expired=false;});
    await q(".pf-notice button").click();
    await waitText(".pf-preview pre","const test");
    await q(".project-files [data-revoke]").click();
    await dialog.waitFor({state:"detached"});
    assert.deepEqual(await page.evaluate(()=>audit.revoked),["pf-cap-2"]);
    await page.evaluate(async root => {window.wrong=true; await showFiles(root);}, b);
    await waitText(".pf-notice","不一致");
    assert.deepEqual(await page.evaluate(()=>audit.revoked),["pf-cap-2","pf-cap-3"]);
    await close();
    await page.evaluate(root => {window.wrong=false; window.delayed=true; void showFiles(root);}, b);
    await waitText(".pf-notice","请在系统窗口");
    await close();
    await page.evaluate(()=>accept());
    await page.waitForFunction(()=>audit.revoked.includes("pf-cap-4"));
    await page.evaluate(async root=>{
      window.delayed=false;
      await showFiles("\\\\remote\\share");
      await showFiles("D:\\..\\desktop");
      await showFiles(root,"src/example.js");
    },b);
    await waitText(".pf-preview pre","const test");
    assert.deepEqual(await page.evaluate(()=>audit.picks),[a,a,b,b,b]);
    assert.deepEqual(await page.evaluate(()=>audit.reads.at(-1)),["pf-cap-5","src/example.js"]);
    assert.equal(await page.evaluate(()=>JSON.stringify(localStorage).includes("pf-cap-")),false);
    await close();
    await q("#new-chat-prompt").fill("未发送的草稿");
    await q("#btn-new-chat-temp-toggle").click();
    assert.equal(await button.isVisible(),false);
    assert.deepEqual(await page.evaluate(()=>audit.sent),[]);
    assert.equal(await q("#new-chat-prompt").inputValue(),"未发送的草稿");
    assert.deepEqual(errors,[]);
    console.log("PASS project files: app entry, scoped grants, deletion, inert markup, stale response, copy, metadata, expiry, revocation, project switch, no chat disclosure");
  } finally {
    await browser.close();
  }
})().catch(err => {console.error(err);process.exitCode=1;});
