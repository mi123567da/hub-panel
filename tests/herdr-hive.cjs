// Offline Edge integration: no live CLI, provider, or external site.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const path=require("node:path");
(async()=>{
 const browser=await chromium.launch({channel:"msedge",headless:true});
 try {
  const page=await browser.newPage({viewport:{width:1120,height:740}});
  page.setDefaultTimeout(4500);
  const errors=[];
  page.on("pageerror",e=>{errors.push(e.message);console.log(e.message)});
  const root=path.resolve(__dirname,"../src");
  await page.route("**/*",route=>{
   const url=new URL(route.request().url()),file=path.resolve(root,"."+url.pathname);
   return url.hostname==="panel.test" && file.startsWith(root+path.sep)?route.fulfill({path:file}):route.abort();
  });
  const q=s=>page.locator(s);
  const snap=async name=>{if(process.env.HIVE_SCREENSHOTS)await page.screenshot({path:path.join(process.env.HIVE_SCREENSHOTS,"hive-"+name+".png")});};
  await page.goto("http://panel.test/index.html");
  await q("[data-subview=new_chat]").click();
  await page.evaluate(async()=>{
   const {api}=await import("/scripts/api.js");
   const {store}=await import("/scripts/store.js");
   window.calls=[];
   window.room=null; window.tasks=[];
   const load=api.museLoadState;
   api.museLoadState=async()=>{const s=await load();s.swarm_rooms.unshift(...structuredClone(window.tasks));return s;};
   api.herdrAgentSend=api.swarmPostMessage=()=>{throw Error("slash command leaked");};
   api.hiveStart=async(request,goal,mode,members,folder,origin)=>{
     calls.push({request,goal,mode,members,folder,origin});
     await new Promise(r=>setTimeout(r,120));
     const labels={codex:"Codex",claude:"Claude",pi:"Pi",antigravity:"Antigravity"};
     const full=members.map(m=>({agent_type:m.agent,display_name:labels[m.agent],role:m.brief,model:null,status:"waiting"}));
     const msg=(id,type,sender,content,to=[])=>({id,sender_type:type,sender_name:sender,content,timestamp_ms:Date.now(),mentions:to});
     const steps=members.map((m,i)=>({agent:m.agent,kind:i?"verify":"execute",status:"done",reply_id:"r"+i}));
     window.room={id:"test-hive-"+calls.length,created_at_ms:Date.now(),title:goal,goal,members:full,project_dir:folder,hive:{steps,mode,origin},messages:[
       msg("u","user","你",goal,["codex"]),
       msg("t","system","调度","Codex 开始主执行",["codex"]),
       msg("r0","agent","Codex","草稿原先共用同一个输入框。已改为按会话编号分别保存。",["claude"]),
       msg("v","system","调度","Claude 开始独立复核",["claude"]),
       msg("r1","agent","Claude","**复核结果**：切换会话不会覆盖未发出的文字。\n\n- 切换两次：草稿保留\n- 发送失败：保留新输入") ]};
     tasks.push(room); return structuredClone(room);
   };
   api.hiveMessage=async(id,key,content,target)=>{
      calls.push({id,key,content,target});
      room.messages.push({id:key,sender_type:"user",sender_name:"你",content,mentions:target?[target]:[],timestamp_ms:Date.now()});
      return structuredClone(room);
   };
  });
  assert.equal(await q("#btn-sidebar-hive").count(),0);
  await q("#new-chat-prompt").fill("/swarm");
  await q("#new-chat-prompt").press("Enter");
  await q("#hive-add").click();
  assert.equal(await q(".hive-assignment").count(),3);
  await q(".hive-assignment select").first().selectOption("claude");
  assert.equal(await q(".hive-assignment select").nth(1).inputValue(),"codex");
  await q("[data-close]").last().click();
  assert.deepEqual(await page.evaluate(()=>calls),[]);
  await q("#new-chat-prompt").fill("/swarm 修复会话间草稿串用，再独立复核");
  await q("#new-chat-prompt").press("Control+Enter");
  await q("#hive-launch:enabled").waitFor();
  assert.equal(await q("#hive-goal").inputValue(),"修复会话间草稿串用，再独立复核");
  await q("[data-mode=review]").click();
  await q(".hive-assignment input").first().fill("按会话编号隔离草稿");
  await q(".hive-assignment input").last().fill("检查切换和发送失败");
  if (!await q("#hive-project").inputValue()) await q("#hive-pick").click();
  await page.mouse.move(5,5); await page.waitForTimeout(180);
  await snap("new");
  await q("#hive-launch").evaluate(b=>{b.click();b.click()});
  await q("#herdr-chat-pane .swarm-call").waitFor();
  assert.match(await page.evaluate(()=>calls[0].origin),/^chat-/);
  assert.equal(await q("#hub-swarm-list [data-swarm-room^=test-hive]").count(),0);
  assert.equal(await page.evaluate(()=>calls.length),1);
  assert.equal(await page.evaluate(()=>calls[0].mode),"review");
  assert.equal(await page.evaluate(()=>calls[0].members[1].brief),"检查切换和发送失败");
  await page.mouse.move(5,5); await page.waitForTimeout(180);
  await snap("inline");
  assert.match(await q("#herdr-chat-pane").innerText(),/复核结果/);
  const current=q("#herdr-prompt-input");
  await current.fill("/swarm 再次检查");
  await current.press("Control+Enter");
  await q("#hive-launch:enabled").click();
  await q("#herdr-chat-pane .swarm-call").nth(1).waitFor();
  assert(await page.evaluate(()=>calls[1].origin===calls[0].origin));
  await q('[data-swarm-room="room-main"]').click();
  await q("#swarm-input").fill("/swarm 群里检查");
  await q("#swarm-input").press("Control+Enter");
  await q("#hive-launch:enabled").click();
  await q("#swarm-feed .swarm-call").waitFor();
  assert.equal(await page.evaluate(()=>calls[2].origin),"swarm:room-main");
  assert.equal(await q("#swarm-feed .swarm-call").count(),1);
  assert.equal(await q("#swarm-input").inputValue(),"");
  assert.equal(await q("#hub-swarm-list [data-swarm-room^=test-hive]").count(),0);
  await q("#herdr-refresh-btn").click();
  const origin=await page.evaluate(()=>calls[0].origin);
  await q('[data-sid="'+origin+'"]').click();
  await q("#herdr-chat-pane .swarm-call").nth(1).waitFor();
  assert.equal(await q("#herdr-chat-pane .swarm-call").count(),2);
  await page.setViewportSize({width:900,height:600});
  await snap("narrow");
  await q("#btn-sidebar-new-swarm").click();
  await q("#swm-create").waitFor();
  assert.deepEqual(errors,[]);
  console.log("PASS inline /swarm in new and existing chat and group, isolated results, refresh, no duplicate dispatch, regular group");
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
