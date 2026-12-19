// Local mock transport in the real Panel entry. No live sessions, credentials,
// clipboard, model calls, network, terminal input or project file reads.
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

async function run() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    const errors = [];
    page.setDefaultTimeout(6000);
    page.on("pageerror", e => errors.push(e.message));
    const root = path.resolve(__dirname, "../src");
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      const file = path.resolve(root, "." + url.pathname);
      if (url.hostname !== "panel.test" || !file.startsWith(root + path.sep)) return route.abort();
      if (url.pathname === "/scripts/api.js") {
        const simulation = fs.readFileSync(file, "utf8") + "\n" + String.raw`
          const cwd = "D:/workspace/demo";
          const example = id => ({ id, updated_ms:1800000000000, agent: "omp", title: "测试 " + id, model: "demo", cwd });
          const all = Array.from({length: 35}, (_, n) => ({
            ...example("omp:history" + n), updated_ms:undefined, title: "另一个会话 " + n,
            path: "history" + n, updated_at: 1700000000000 - n,
          }));
          window.runs = [];
          window.sent = [];
          window.stopped = [];
          window.opened = [];
          window.pages = [];
          let first = true;
          window.termActions = [];
          window.mock = emitMock;
          Object.defineProperty(navigator, "clipboard", {value:{writeText: async t => { window.copied = t; }}});
          Object.assign(api, {
            pickFolder: async () => cwd,
            herdrAgentList: async () => [example("chat-a"), {...example("chat-b"),agent:"codex",agent_session_id:"linked"}],
            steerHerdrTurn: async (session_id, run_id, content) => {
              window.steered = [session_id, run_id, content];
              emitMock("herdr-log",{session_id,kind:"steer",content});
            },
            listAgentSessions: async () => [...all,{...example("codex:alias"),agent:"codex",session_id:"linked",title:"duplicate",children:[
              {id:"codex:child",session_id:"child",agent:"codex",member_name:"reviewer",path:"child",title:"代码检查",updated_at:1}
            ]}],
            runningHerdrTurns: async () => structuredClone(runs),
            getChatTranscript: async () => null,
            projectFilesPick: async root => {opened.push(root);return {token:"scope", root};},
            projectFilesList: async (_,folder) => {opened.push(folder);return {entries:[{name:"good.js",size:2,dir:false}],truncated:false};},
            projectFilesPreview: async (_,p) => {opened.push(p);return {kind:"text",text:"ok",size:2};},
            getAgentSession: async (path,limit,end) => {
              if (path==="child") {
                window.childReads = (window.childReads || 0)+1;
                return {detail:{turns:[{role:"assistant",blocks:[{block_type:"text",text:"检查完成"}]}]}};
              }
              pages.push([path,limit,end]);
              if (first) {first = false; return {available:false};}
              return {available:true,page:{next_limit:limit?null:800,snapshot_end:1234}, detail:{total_turns:3, turns:[
              ...(limit ? [{role:"user", blocks:[{block_type:"text", text:"更早的回复"}]}] : []),
              {role:"user", blocks:[{block_type:"text", text:"查找一下海棠"}]},
              {role:"assistant", blocks:[
                ...Array.from({length:12},(_,i)=>[
                  {block_type:"tool_use",tool_use_id:"cmd"+i,tool_name:"exec_command",input_preview:JSON.stringify({cmd:"Get-Content src/scripts/views/herdr.js -Encoding utf8 | Select-Object -Skip "+(10*i)+" -First 10"})},
                  {block_type:"tool_result",tool_use_id:"cmd"+i,output_preview:"output-"+i}
                ]).flat(),
                {block_type:"text", text:"海棠在这里。"},
                {block_type:"tool_use",tool_name:"bash",input_preview:"echo final"}
              ]},
            ]}};},
            herdrAgentSend: (sid, text, model, thinking, files, mode) => new Promise((resolve, reject) => {
              window.appliedMode=mode;
              sent.push([sid, text]);
              window.finish = resolve;
              window.failed = reject;
            }),
            cancelHerdrTurn: async (sid, token) => {
              stopped.push([sid, token]);
              emitMock("herdr-turn-end", {session_id:sid, run_id:token});
              window.failed(new Error("本轮已停止。已执行的操作不会撤销。"));
            },
            listHerdrTerminals: async () => [{...example("t-live"), is_live:true}, {...example("t-history"), is_live:false}],
            scanHerdrActivity: async () => [{terminal: "t-live", activity:"working"}],
            getHerdrTranscript: async () => ({available:true, detail:{turns:[]}}),
            subscribeHerdrStream: async id => termActions.push(["connect",id]),
            interruptHerdr: async id => termActions.push(["interrupt",id]),
            sendHerdrPrompt: async (id,text) => termActions.push(["message",id,text]),
          });
        `;
        return route.fulfill({body:simulation,contentType:"application/javascript"});
      }
      return route.fulfill({path:file});
    });
    await page.goto("http://panel.test/index.html");
    const q = selector => page.locator(selector);
    const a = q('.conv-row[data-sid="chat-a"]');
    const b = q('.conv-row[data-sid="chat-b"]');
    const input = q("#herdr-prompt-input");
    const stop = q('#herdr-send-btn[data-action="stop"]');
    const send = q("#herdr-send-btn");
    await a.click();
    assert.equal(await q("#herdr-mode-label, #herdr-clear-log-btn, #herdr-open-native-btn").count(),0);
    assert.equal(await q("#chat-telemetry-capsule .telemetry-provider").count(),0,"Do not show a different provider’s lowest quota");
    await input.fill("/status");
    await input.press("Enter");
    assert.match(await q("#herdr-context").textContent(), /D:\/workspace\/demo/);
    await page.keyboard.press("Escape");
    await input.fill("检查项目");
    await input.press("Control+Enter");
    await q("[data-stream]").waitFor();
    assert(await stop.isHidden(), "No local run token: no simulated stop");
    await page.evaluate(() => {
      const sid = "chat-a";
      const started = {session_id:sid, run_id:"new", started_ms:Date.now(),stopping:false};
      mock("herdr-turn-start", started);
      mock("herdr-turn-end", {...started, run_id:"old"});
      mock("herdr-log", {session_id:sid, kind:"assistant", raw:{delta:true}, content:"未完整的回复"});
      const files = [{kind:"update",path:"src/main.js",diff:"-before\n+after <svg onload=boom()>"}];
      const raw = {toolCallId:"patch-1", toolName:"apply_patch",phase:"start",args:{files}};
      mock("herdr-log", {session_id:sid, kind:"tool",raw});
      mock("herdr-log", {session_id:sid, kind:"tool",raw:{...raw, phase:"end",isError:false,files}});
      mock("herdr-log", {session_id:sid, kind:"tool",raw:{
        toolCallId:"failed-1",toolName:"Edit",args:{file_path:"do-not-report.txt"},phase:"end",isError:true,
      }});
    });
    await stop.waitFor();
    await q(".herdr-file-change").waitFor();
    assert.equal(await q(".herdr-file-change").count(),1);
    assert.equal(await q(".herdr-file-change svg").count(),0);
    assert.equal(await q(".tl-tool-node .tl-preview").first().textContent(), "src/main.js");
    assert.equal(await q(".herdr-diff pre").textContent(),"-before\n+after <svg onload=boom()>");
    await q("[data-copy-change]").click();
    assert.equal(await page.evaluate(() => copied),"src/main.js");
    await input.fill("不要丢掉草稿");
    await b.click();
    const members = q(".native-members");
    await members.locator(":scope > summary").click();
    assert.equal(await page.evaluate(()=>window.childReads),undefined);
    await members.getByText("reviewer",{exact:false}).click();
    await members.getByText("检查完成").waitFor();
    assert.equal(await page.evaluate(()=>window.childReads),1);
    await members.locator(":scope > summary").click();
    assert(await stop.isHidden());
    assert(await send.isEnabled());
    assert.equal(await a.getAttribute("aria-busy"),"true");
    await a.click();
    assert.equal(await send.getAttribute("data-action"),"queue");
    assert.equal(await input.inputValue(),"不要丢掉草稿");
    if (process.env.HERDR_CONTROL_SCREENSHOT) await page.screenshot({path:process.env.HERDR_CONTROL_SCREENSHOT});
    await input.press("Escape");
    await q(".herdr-cancelled").waitFor();
    assert.equal(await q(".herdr-partial > .md-body").textContent(),"未完整的回复");
    assert.equal(await q(".herdr-file-change").count(),1);
    assert.deepEqual(await page.evaluate(() => stopped),[["chat-a","new"]]);
    assert.equal(await input.inputValue(),"不要丢掉草稿");
    await q("[data-msg-retry]").click();
    await page.waitForFunction(() => sent.length === 2);
    assert(await stop.isHidden());
    await page.evaluate(() => finish({reply:"已完成",tools:[
      {name:"write", input:{path:"D:\\workspace\\demo\\src\\good.js"},is_error:false},
      {name:"read", input:{path:"src/read.txt"},is_error:false},
      {name:"edit", input:{path:"../outside.txt"},is_error:false},
    ]}));
    await q(".turn-assistant > .md-body").waitFor();
    assert.equal(await q(".herdr-file-change").count(),2);
    assert.equal(await q("[data-open-change]:visible").count(),1);
    assert.equal(await input.inputValue(),"不要丢掉草稿");

    assert.deepEqual(await page.evaluate(() => opened),[]);
    await q("[data-open-change]:visible").click();
    await q(".pf-preview pre").waitFor();
    assert.deepEqual(await page.evaluate(() => opened),["D:\\workspace\\demo","src","src/good.js"]);
    await q(".project-files [data-close]").click();
    await page.keyboard.press("Control+Shift+f");
    await q("#herdr-session-query").fill("另一个会话 34");
    await q("#herdr-session-query").press("Enter");
    await q("[data-history-retry]").waitFor();
    assert(await send.isDisabled());
    await q("[data-history-retry]").click();
    await q(".turn-user-body").filter({hasText:"海棠"}).waitFor();
    const historyCommands = q(".tl-command-group");
    await historyCommands.waitFor();
    assert.equal(await historyCommands.locator(".tl-command").count(),12);
    assert.equal(await historyCommands.locator(".tl-node-body").count(),0);
    assert.equal(await historyCommands.evaluate(g=>g.open),false);
    await historyCommands.locator(":scope > summary").click();
    if (process.env.GROUP_SHOT) await q("#herdr-chat-pane").screenshot({path:process.env.GROUP_SHOT});
    await historyCommands.locator(".tl-command summary").nth(4).click();
    await historyCommands.getByText("output-4",{exact:true}).waitFor();
    assert.equal(await historyCommands.locator(".tl-node-body").count(),1);
    await historyCommands.locator(":scope > summary").click();
    await input.fill("/find");
    await input.press("Enter");
    await q("#herdr-find-query").press("Escape");
    await q("[data-load-earlier]").click();
    await q(".turn-user-body").filter({hasText:"更早的回复"}).waitFor();
    assert.deepEqual(await page.evaluate(() => pages.at(-1)),["history34",800,1234]);
    assert.equal(await q("[data-load-earlier]").count(),0);
    await page.keyboard.press("Control+f");
    await q("#herdr-find-query").fill("海棠");
    assert.equal(await q(".herdr-body-find [role=status]").textContent(),"1 / 2");
    await q("#herdr-find-query").press("Enter");
    assert.equal(await q(".herdr-body-find [role=status]").textContent(),"2 / 2");
    await q("#herdr-find-query").press("Escape");
    assert(await q(".herdr-body-find").isHidden());
    await q("[data-expand-group]").first().click();
    assert.equal(await q(".conv-row[data-past]").count(),35);

    await q('[data-term="t-live"]').click();
    await stop.waitFor();
    assert.equal(await stop.getAttribute("aria-label"),"中断终端");
    await input.fill("请先报告进度");
    await input.press("Control+Enter");
    await stop.click();
    await page.evaluate(() => mock("herdr-log",{session_id:"t-live",kind:"disconnected",content:"offline"}));
    await q("#herdr-reconnect-btn").click();
    assert.deepEqual(await page.evaluate(() => termActions),[
      ["connect","t-live"],["message","t-live","请先报告进度"],["interrupt","t-live"],["connect","t-live"],
    ]);
    await q('[data-term="t-history"]').click();
    assert(await stop.isHidden());
    assert(await input.isDisabled());
    await b.click();
    await page.evaluate(() => {
      window.runs = [{session_id:"chat-b",run_id:"recover",started_ms:Date.now(), stopping:false}];
      window.dispatchEvent(new Event("focus"));
    });
    await stop.waitFor();
    assert(await send.isEnabled());
    await page.evaluate(() => {
      window.runs = [];
      window.dispatchEvent(new Event("focus"));
    });
    await stop.waitFor({state:"hidden"});
    assert(await send.isEnabled());
    assert.deepEqual(await page.evaluate(async () => {
      const {changeRelativePath} = await import("/scripts/views/herdr-changes.js");
      return ["src\\main.js","D:\\workspace\\demo\\ok.txt","D:/workspace/demo-2/f","a/../f","a..\\b","\\\\x\\a","./a/b","file://x", "foo.txt:ads"]
        .map(p => changeRelativePath("D:\\workspace\\demo",p));
    }), ["src/main.js","ok.txt",null,null,null,null,"a/b",null,null]);
    assert.equal(await q(".conv-row").filter({hasText:"duplicate"}).count(),0);
    await input.fill("首条");
    await send.click();
    await page.waitForFunction(() => sent.length === 3);
    await page.evaluate(() => {
      const session_id = "chat-b";
      mock("herdr-turn-start",{session_id,run_id:"ctl",started_ms:Date.now()});
      const log = (kind, raw, content) => mock("herdr-log",{session_id,kind,raw,content});
      log("assistant",{delta:true,itemId:"a"},"先读");
      log("assistant",{complete:true,itemId:"a"},"先读取");
      log("tool",{toolName:"shell",toolCallId:"shell1",phase:"start",args:{command:"echo ok"}});
      log("plan",{plan:[{step:"读文件",status:"inProgress"}]});

      log("plan",{plan:[{step:"读文件",status:"completed"}]});
    });
    await q(".turn-plan .done").waitFor();
    const command = q("[data-stream] .tl-tool-node");
    await command.waitFor();
    assert.equal(await command.evaluate(n => n.open),false);
    await command.locator("summary").click();
    await page.evaluate(() => mock("herdr-log",{session_id:"chat-b",kind:"tool",raw:{toolName:"shell",toolCallId:"shell1",phase:"end"},content:"ok"}));
    await command.locator(".tl-pre").filter({hasText:/^ok$/}).waitFor();
    assert(await q("#herdr-steer").isVisible());
    await input.fill("补充说明");
    await q("#herdr-steer").click();
    await q("[data-stream] .turn-user-body").waitFor();
    assert.deepEqual(await page.evaluate(() => steered),["chat-b","ctl","补充说明"]);
    await page.evaluate(() => {
      window.commandEvent = (id,phase,isError=false) => mock("herdr-log",{
        session_id:"chat-b",kind:"tool",raw:{toolName:"shell",toolCallId:"step"+id,phase,isError,args:{command:"echo "+id}},content:"output "+id});
      commandEvent(1,"end");
      commandEvent(2,"start");
    });
    const group = q("[data-stream] .tl-command-group");
    await group.getByText("2 条命令 · 1 条运行中").waitFor();
    assert.equal(await group.evaluate(el=>el.open),false);
    await group.locator(":scope > summary").click();
    await group.locator(".tl-command summary").last().click();
    await page.evaluate(()=>{commandEvent(2,"end",true);commandEvent(3,"end");});
    await group.getByText("运行了 3 条命令 · 1 条失败").waitFor();
    await group.getByText("output 2",{exact:true}).waitFor();
    for (const text of ["排队一","排队二"]) {
      await input.fill(text);
      await input.press("Control+Enter");
    }
    assert.equal(await q("#herdr-queue > div").count(),2);
    await page.evaluate(() => {
      mock("herdr-log",{session_id:"chat-b",kind:"assistant",raw:{delta:true,itemId:"b"},content:"已完成"});
    });
    await q("[data-stream-parts] > .md-body").last().getByText("已完成").waitFor();
    if (process.env.FLOW_SHOT) await page.screenshot({path:process.env.FLOW_SHOT});
    await page.evaluate(() => {
      finish({reply:"已完成"});
      mock("herdr-turn-end",{session_id:"chat-b",run_id:"ctl"});
    });
    await page.waitForFunction(() => sent.length === 4);
    const completed = q(".turn-assistant[data-role=assistant]").first();
    assert(await completed.locator(".tl-tool-node").first().evaluate(n=>n.open));
    assert.deepEqual(await completed.evaluate(el=>[...el.children].map(n=>n.classList[0]).slice(0,6)),
      ["md-body","tl-timeline","turn-plan","turn-user","tl-command-group","md-body"]);
    await completed.getByText("output 2",{exact:true}).waitFor();
    assert.equal(await completed.locator(".tl-command-group .tl-command[open]").count(),1);
    assert.deepEqual(await completed.locator(".md-body").allTextContents(),["先读取","已完成"]);
    await page.evaluate(() => finish({reply:"第一项完成"}));
    await page.waitForFunction(() => sent.length === 5);
    assert.deepEqual(await page.evaluate(() => sent.slice(-2)),[["chat-b","排队一"],["chat-b","排队二"]]);
    await input.fill("暂停任务");
    await input.press("Control+Enter");
    await page.evaluate(() => failed(new Error("模拟失败")));
    await q("#herdr-queue").getByText("继续发送队列").click();
    await page.waitForFunction(() => sent.length === 6);
    await page.evaluate(() => {
      window.delta = content => mock("herdr-log",{session_id:"chat-b",kind:"assistant",raw:{delta:true,itemId:"reply"},content});
      delta("队列结束\n<oai-mem-cit");
    });
    await q("[data-stream] .md-body").getByText("队列结束",{exact:true}).waitFor();
    const suffix = "ation>\n<citation_entries>\nMEMORY.md:1-3|note=[测试]\n</citation_entries>\n<rollout_ids>\nxyz\n</rollout_ids>\n</oai-mem-citation>";
    await page.evaluate(value => delta(value),suffix);
    await q("[data-stream] .mem-sources summary").click();
    await page.evaluate(value => finish({reply:"队列结束\n<oai-mem-cit"+value}),suffix);
    await q(".turn-assistant[data-role=assistant] .mem-sources[open] li").waitFor();
    await q("#herdr-queue").waitFor({state:"hidden"});
    await q('[data-view="settings"]').click();
    await q('[data-chat-display="commands"] [value="expanded"]').click();
    assert.equal(await completed.locator(".tl-command-group[open] .tl-command[open]").count(),3);
    const setting=(name,value)=>q('[data-chat-display="'+name+'"] [value="'+value+'"]');
    await setting("sendKey","enter").click();
    await setting("busy","steer").click();
    await setting("codex","ask").click();
    page.once("dialog",d=>d.dismiss());
    await setting("codex","yolo").click();
    assert.equal(await setting("codex","ask").getAttribute("aria-pressed"),"true");
    await q('[data-view="herdr"]').click();
    await input.fill("测试");
    await input.press("Shift+Enter");
    assert.equal(await page.evaluate(()=>sent.length),6);
    await input.press("Enter");
    await page.waitForFunction(()=>sent.length===7);
    assert.equal(await page.evaluate(()=>appliedMode),"ask");
    await page.evaluate(()=>mock("herdr-turn-start",{session_id:"chat-b",run_id:"default",started_ms:Date.now()}));
    await input.fill("默认插入");
    assert.equal(await send.getAttribute("data-action"),"steer");
    await input.press("Enter");
    await page.waitForFunction(()=>steered[2]==="默认插入");
    await input.fill("手动排队");
    await q("#herdr-steer").click();
    assert.equal(await q("#herdr-queue > div").count(),1);
    assert(await q("#herdr-queue").getByText("插话").isVisible());
    await q('[data-view="settings"]').click();
    await setting("codex","readonly").click();
    await q('[data-view="herdr"]').click();
    await page.evaluate(()=>{
      mock("herdr-turn-end",{session_id:"chat-b",run_id:"default"});
      finish({reply:"finish"});
    });
    await page.waitForFunction(()=>sent.length===8);
    assert.equal(await page.evaluate(()=>appliedMode),"ask");
    await page.evaluate(()=>finish({reply:"finish2"}));
    await q("[data-stream]").waitFor({state:"detached"});
    const folder = q(".folder-toggle").filter({hasText:"demo"}).first();
    await folder.click({button:"right"});
    page.once("dialog",d=>d.accept());
    await page.getByText("从面板删除文件夹",{exact:true}).click();
    await folder.waitFor({state:"detached"});
    await page.reload();
    await q("#herdr-refresh-btn").click();
    assert.equal(await q(".folder-toggle").filter({hasText:"demo"}).count(),0);
    await q('[data-view="settings"]').click();
    assert.equal(await q('[data-chat-display="commands"] [value="expanded"]').getAttribute("aria-pressed"),"true");
    assert.equal(await setting("busy","steer").getAttribute("aria-pressed"),"true");
    assert.equal(await setting("sendKey","enter").getAttribute("aria-pressed"),"true");
    assert.equal(await setting("codex","readonly").getAttribute("aria-pressed"),"true");
    await q('[data-view="herdr"]').click();
    await q("#btn-sidebar-add-folder").click();
    await q("#add-existing-folder").click();
    await folder.waitFor();
    await b.waitFor();
    assert.deepEqual(errors,[]);
    console.log("PASS queue FIFO, pause/resume, steering, ordered stream, plan update, deduplication, run isolation, stop/retry/drafts, file events, find, history, terminal controls, reconnect, snapshot recovery");
  } finally {
    await browser.close();
  }
}
run().catch(error => {console.error(error); process.exitCode=1;});
