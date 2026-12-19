// Browser regression. All OMP calls are captured locally.
const path = require("node:path");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
async function run() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1040, height: 720 } });
    const errors = [];
    page.setDefaultTimeout(4000);
    page.on("pageerror", e => errors.push(e.message));
    const root = path.resolve(__dirname, "../src");
    await page.route("**/*", route => {
      const u = new URL(route.request().url());
      const file = path.resolve(root, "." + u.pathname);
      if (u.host !== "panel.test" || !file.startsWith(root + path.sep)) return route.abort();
      if (u.pathname === "/index.html") {
        return route.fulfill({ contentType: "text/html", body: fs.readFileSync(file, "utf8").replace(/<script.*script>/, "") });
      }
      return route.fulfill({ path: file });
    });
    await page.goto("http://panel.test/index.html");
    await page.evaluate(async () => {
      const { api } = await import("./scripts/api.js");
      const { initHerdrView } = await import("./scripts/views/herdr.js");
      const agent = "omp", cwd = "D:/demo";
      const defaultModel = "magpie/team/a";
      const models = [
        {id:"local/b", label:"b", sub:"local · 32K", thinking:[]},
        {id:defaultModel, label:"team/a", sub:"magpie · 128K", thinking:["low","medium","high"]},
        {id:"magpie/other/b", label:"other/b", sub:"magpie · 128K", thinking:["low","high"]},
        ...Array.from({length:90},(_,i)=>({id:"local/model-"+i, label:"model-"+i, thinking:[]})),
      ];
      const native = {
        claude:{configured_model:"team/a[1m]",models:[{id:"team/a[1m]",label:"A"},{id:"other/a",label:"Other A"}]},
        antigravity:{thinking_embedded:true,configured_model:"gemini-4-low",models:[{id:"gemini-4-low",label:"Gemini 4 (Low)"},{id:"gemini-4-high",label:"Gemini 4 (High)"}]},
        codex: {
          source:"codex model/list",configured_model:"gpt-6.3-astra",configured_thinking:"medium",
          models:[
            {id:"gpt-6.3-astra",default_thinking:"medium",thinking:["low","medium","high","xhigh","max","ultra","persistent"]},
            {id:"gpt-6-luna",default_thinking:"medium",thinking:["low","medium","high","xhigh","max"]},
          ],
        },
        pi: {
          source:"pi models.json",configured_model:"p/a",configured_thinking:"max",
          models:[{id:"p/a",thinking:["off","low","high","max"]},{id:"p/b",thinking:["high"]}],
        },
      };
      window.nativeModels = native;
      window.sent = [];
      window.created = [];
      window.resumed = [];
      Object.assign(api, {
        listen: async () => {}, listHerdrTerminals: async () => [],
        listAgents: async () => ["omp","pi","codex","claude","antigravity"].map(agent_type => ({ agent_type, name:agent_type, enabled:true })),
        herdrAgentCatalog: async key => native[key] || ({ source:"test", configured_model:defaultModel, configured_thinking:"high", models }),
        listAgentSessions: async () => [{id:"omp:old",agent,title:"run",cwd,model:defaultModel,path:"old"}],
        getAgentSession: async () => ({available:true, detail:{turns:[{role:"user",blocks:[{block_type:"text",text:"run"}]}]}}),
        herdrAgentList: async () => structuredClone(created), getChatTranscript: async () => null,
        herdrAgentCreate: async (agent,cwd,title,model,thinking) => {
          const entry = {id:"chat-"+created.length,agent,cwd,title:"test",model,thinking};
          created.push(entry);
          return structuredClone(entry);
        },
        herdrAgentSend: async (...args) => {sent.push(args);return {reply:"ok"};},
        continueAgentSession: async (...args) => {resumed.push(args);return {reply:"ok"};},
        museLoadState:async()=>null,magpieListModels:async()=>[],scanHerdrActivity:async()=>[],
      });
      window.ctrl = initHerdrView(document.querySelector("#view-herdr"));
      await ctrl.refresh();
    });
    const q = sel => page.locator(sel);
    const newPicker = q("#new-chat-model-picker");
    const picker = q("#chat-model-picker");
    const trigger = "[data-mtp-trigger]";
    await q("[data-new-in-folder]").first().click();
    await q('[data-pick-agent="omp"]').click();
    await newPicker.locator(trigger).click();
    assert.equal(await newPicker.locator(".is-active").getAttribute("data-mtp-model-val"),"magpie/team/a");
    if (process.env.PANEL_SCREENSHOT) await page.screenshot({path:process.env.PANEL_SCREENSHOT});
    await newPicker.locator("input").fill("other b");
    await newPicker.locator("input").press("Enter");
    assert.equal(await newPicker.locator(trigger).getAttribute("title"), "magpie/other/b");
    await newPicker.locator(trigger).click();
    await newPicker.locator('[data-mtp-think-val="low"]').click();
    const prompt = q("#new-chat-prompt");
    await prompt.fill("run");
    await prompt.press("Control+Enter");
    await q(".run-confirm button[value=cancel]").click();
    assert.equal(await prompt.inputValue(),"run");
    assert.equal(await page.evaluate(() => created.length),0);
    await prompt.fill("第一句话");
    await prompt.press("Control+Enter");
    await page.waitForFunction(() => sent.length);
    assert.deepEqual(await page.evaluate(() => sent[0]), ["chat-0","第一句话","magpie/other/b","low"]);
    await picker.locator(trigger).click();
    await picker.locator('[data-mtp-model-val="local/b"]').click();
    await page.evaluate(() => ctrl.refresh());
    assert.equal(await picker.locator(trigger).getAttribute("title"), "local/b");
    assert.equal(await picker.locator("[data-mtp-think-val]").count(),0);
    const input = q("#herdr-prompt-input");
    await input.fill("下一句");
    await input.press("Control+Enter");
    await page.waitForFunction(() => sent.length === 2);
    assert.deepEqual(await page.evaluate(() => sent[1]), ["chat-0","下一句","local/b",null]);
    await q("[data-past]").first().click();
    await q(".legacy-run-note").waitFor();
    await input.fill("这个草稿不要发");
    await input.press("Control+Enter");
    await q("[data-run-fresh]").click();
    await page.waitForFunction(() => created.length === 2);
    assert.equal(await input.inputValue(),"这个草稿不要发");
    assert.equal(await page.evaluate(() => resumed.length),0);
    assert.equal(await page.evaluate(() => sent.length),2);
    assert.equal(await page.evaluate(() => created[1].cwd),"D:/demo");
    await q("[data-new-in-folder]").first().click();
    const levels = () => newPicker.locator("[data-mtp-think-val]").evaluateAll(nodes => nodes.map(n=>n.dataset.mtpThinkVal));
    await q('[data-pick-agent="pi"]').click();
    await newPicker.locator(trigger).click();
    assert.deepEqual(await levels(),["","off","low","high","max"]);
    await newPicker.locator('[data-mtp-model-val="p/b"]').click();
    assert.deepEqual(await levels(),["","high"]);
    await q('[data-pick-agent="codex"]').click();
    await newPicker.locator(trigger).click();
    assert.deepEqual(await levels(),["low","medium","high","xhigh","max","ultra","persistent"]);
    if (process.env.CODEX_PICKER_SCREENSHOT) await page.screenshot({path:process.env.CODEX_PICKER_SCREENSHOT});
    await newPicker.locator('[data-mtp-think-val="persistent"]').click();
    await prompt.fill("保留草稿");
    await page.evaluate(()=>nativeModels.codex.models.push({id:"extra",thinking:[]}));
    await q("#herdr-refresh-btn").click();
    await newPicker.locator(trigger).click();
    await newPicker.locator('[data-mtp-model-val="extra"]').waitFor();
    assert.equal(await prompt.inputValue(),"保留草稿");
    await newPicker.locator("input").press("Escape");
    await prompt.press("Control+Enter");
    await page.waitForFunction(()=>sent.length===3);
    assert.deepEqual(await page.evaluate(()=>sent[2]),["chat-2","保留草稿","gpt-6.3-astra","persistent"]);
    await picker.locator(trigger).click();
    await picker.locator('[data-mtp-model-val="gpt-6-luna"]').click();
    assert.equal(await picker.locator('[data-mtp-think-val="persistent"]').count(),0);
    await input.fill("换到另一个模型");
    await input.press("Control+Enter");
    await page.waitForFunction(()=>sent.length===4);
    assert.deepEqual(await page.evaluate(()=>sent[3]),["chat-2","换到另一个模型","gpt-6-luna","medium"]);
    for (const [agent, initial, next] of [["claude","team/a[1m]","other/a"],["antigravity","gemini-4-low","gemini-4-high"]]) {
      await q("[data-new-in-folder]").first().click();
      await q('[data-pick-agent="'+agent+'"]').click();
      await newPicker.locator(trigger).click();
      assert.equal(await newPicker.locator(trigger).getAttribute("title"), initial);
      assert.deepEqual(await levels(),[]);
      await newPicker.locator('[data-mtp-model-val="'+next+'"]').click();
      if (agent === "claude") {
        await q(".new-chat-access").selectOption("acceptEdits");
        assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("herdr.chatDisplay")).claude),"acceptEdits");
      } else assert(await q(".new-chat-access").isHidden());
      await prompt.fill(agent);
      await prompt.press("Control+Enter");
      await page.waitForFunction(a=>sent.at(-1)[1]===a,agent);
      assert.deepEqual(await page.evaluate(()=>sent.at(-1).slice(2)), agent === "claude" ? [next,null,null,"acceptEdits"] : [next,null]);
      if (agent === "claude") {
        assert.equal(await q("#chat-permissions").inputValue(),"acceptEdits");
        await q("#chat-permissions").selectOption("plan");
        await input.fill("plan check");
        await input.press("Control+Enter");
        await page.waitForFunction(()=>sent.at(-1)[1]==="plan check");
        assert.equal(await page.evaluate(()=>sent.at(-1)[5]),"plan");
      }
    }
    await page.evaluate(()=>Object.assign(nativeModels.antigravity,{
      models:[],configured_model:null,configured_label:"Gemini 4 (Low)",warning:"agy 需要登录"
    }));
    await q("[data-new-in-folder]").first().click();
    await q('[data-pick-agent="antigravity"]').click();
    await q("#herdr-refresh-btn").click();
    await newPicker.locator(trigger).click();
    await newPicker.getByText("agy 需要登录").waitFor();
    assert.equal(await newPicker.locator("[data-mtp-model-val]").count(),0);
    assert.deepEqual(errors,[]);
    console.log("PASS exact model, search, reasoning, refresh, first prompt, run guard, isolated history, draft");
  } finally { await browser.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
