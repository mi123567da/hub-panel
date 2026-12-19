// Offline multi-source Swarm test. Resolving records never dispatches a CLI turn.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const path=require("node:path");
const fs=require("node:fs");

const fixture=String.raw`
  const stamp=Date.now(), cwd="D:/projects/research";
  const record=(id,title,agent="claude",session_id="s")=>({
    agent,id,path:id+".jsonl",title,member_name:id,session_id,cwd,updated_at:stamp
  });
  const nested={...record("reviewer","检查数据来源"),children:[record("worker","核对计数")]};
  const rows=[
    {...record("parent","整理实验结果"),children:[nested,record("editor","整理表格与图注")]},
    {...record("old","历史项目","omp","old"),children:[record("notes","复查历史","omp","note")]},
    {...record("group","群内任务","codex","g"),children:[record("tests","核对测试","codex","t")]},
  ];
  const detail=text=>({available:true,detail:{turns:[{role:"assistant",blocks:[{block_type:"text",text}]}]}});
  const load=api.museLoadState;
  window.reads=[];
  window.sent=[];
  Object.assign(api,{
    listAgentSessions:async()=>structuredClone(rows),
    herdrAgentList:async()=>[{id:"chat-root",agent:"claude",agent_session_id:"s",title:"整理实验结果",cwd,updated_ms:stamp}],
    getChatTranscript:async()=>detail("主对话"),
    scanHerdrActivity:async()=>[],listHerdrTerminals:async()=>[],runningHerdrTurns:async()=>[],
    getAgentSession:async(p,limit,end)=>{
      reads.push([p,limit,end]);
      if (p==="editor.jsonl") return new Promise(resolve=>{window.resolveEditor=()=>resolve(detail("旧请求"));});
      if (p==="worker.jsonl") return {...detail(limit ? "带历史的核对结果" : "核对完成"),page:{snapshot_end:90,next_limit:limit?null:32}};
      return detail("已读取 "+p);
    },
    museLoadState:async()=>{
      const state=structuredClone(await load());
      state.swarm_rooms.find(r=>r.id==="room-main").members.find(m=>m.agent_type==="codex").agent_session_id="g";
      state.swarm_rooms.unshift({
        id:"test",goal:"审阅对照实验",title:"审阅对照实验",created_at_ms:stamp,project_dir:cwd,
        members:[{agent_type:"codex",display_name:"Codex",role:"复核"}],
        messages:[{id:"reply",sender_type:"agent",sender_name:"Codex",content:"已完成审阅",mentions:[],timestamp_ms:stamp}],
        hive:{origin:"chat-root",mode:"review",steps:[{agent:"codex",kind:"verify",status:"done",reply_id:"reply"}]},
      });
      return state;
    },
    herdrAgentSend:async()=>{sent.push("chat");},hiveMessage:async()=>{sent.push("hive");},
    swarmPostMessage:async()=>{sent.push("group");},
  });
`;

(async()=>{
 const browser=await chromium.launch({channel:"msedge",headless:true});
 try {
  const page=await browser.newPage({viewport:{width:1540,height:860}});
  page.setDefaultTimeout(6500);
  const errors=[],q=s=>page.locator(s);
  const panel=q("#swarm-panel"),source=panel.locator(".swarm-scope select");
  const root=path.resolve(__dirname,"../src");
  page.on("pageerror",e=>{errors.push(e.message);console.log(e.message)});
  await page.route("**/*",route=>{
    const url=new URL(route.request().url()),file=path.resolve(root,"."+url.pathname);
    if (url.hostname!=="panel.test" || !file.startsWith(root+path.sep)) return route.abort();
    if (url.pathname==="/scripts/api.js") return route.fulfill({body:fs.readFileSync(file,"utf8")+"\n"+fixture,contentType:"application/javascript"});
    return route.fulfill({path:file});
  });
  const shot=async name=>{
    if (process.env.SWARM_SHOTS) await page.screenshot({path:path.join(process.env.SWARM_SHOTS,"swarm-"+name+".png")});
  };
  await page.goto("http://panel.test/index.html");
  const badge=q('[data-sid="chat-root"] [data-chat-members]');
  await badge.waitFor();
  assert.equal(await badge.innerText(),"3");
  assert.equal(await q('[data-past="past:group"]').count(),0);
  const box=q("#herdr-prompt-input");
  await box.fill("保留这份草稿");
  await badge.click();
  assert.equal(await panel.locator("[data-open-record]").count(),3);
  assert(await box.isVisible());
  await panel.locator('[data-hive-tab="flow"]').click();
  assert.equal(await panel.locator('[data-open-record="worker"]').getAttribute("data-depth"),"1");
  assert.deepEqual(await page.evaluate(()=>reads),[]);
  await shot("flow");
  await panel.locator('[data-open-record="editor"]').click();
  await panel.locator("[data-back]").click();
  await panel.locator('[data-open-record="worker"]').click();
  await page.evaluate(()=>resolveEditor());
  await panel.getByText("核对完成",{exact:true}).waitFor();
  await panel.locator("[data-more]").click();
  await panel.getByText("带历史的核对结果",{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>reads.at(-1)),["worker.jsonl",32,90]);
  await panel.locator("[data-quote-answer]").click();
  assert.equal(await box.inputValue(),"保留这份草稿\n\n> 带历史的核对结果\n\n");
  await q('[data-open-swarm-call="test"]').click();
  assert.equal(await source.inputValue(),"test");
  const note=panel.locator(".hive-compose textarea");
  await note.fill("协作草稿");
  await source.selectOption("native:claude:s");
  assert(await note.isHidden());
  await source.selectOption("test");
  assert.equal(await note.inputValue(),"协作草稿");
  await panel.locator("[data-swarm-close]").click();
  await q('[data-view="settings"]').click();
  await q("[data-open-swarm]").click();
  assert.equal(await note.inputValue(),"协作草稿");
  await q('[data-past="past:old"]').click();
  await panel.locator('[data-open-record="notes"]').click();
  await panel.getByText("已读取 notes.jsonl",{exact:true}).waitFor();
  await q('[data-swarm-room="room-main"]').click();
  await panel.locator('[data-hive-tab="members"]').click();
  assert(await panel.locator(".hive-person").count()>=2);
  await source.selectOption("native:codex:g");
  await panel.locator('[data-open-record="tests"]').click();
  await panel.locator("[data-quote-answer]").click();
  assert.match(await q("#swarm-input").inputValue(),/已读取 tests.jsonl/);
  await page.setViewportSize({width:900,height:620});
  await q('[data-sid="chat-root"]').click();
  await badge.click();
  assert(await box.isHidden());
  assert.equal(await panel.evaluate(el=>el.scrollWidth-el.clientWidth),0);
  await shot("compact");
  await page.keyboard.press("Escape");
  assert(await panel.isHidden());
  assert.match(await box.inputValue(),/^保留这份草稿/);
  assert.deepEqual(await page.evaluate(()=>sent),[]);
  assert.deepEqual(errors,[]);
  console.log("PASS shared Swarm, nested records, history paging, stale response, groups, drafts, global entry and compact layout");
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
