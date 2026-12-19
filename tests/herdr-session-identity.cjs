// Real renderer and event listeners, isolated local CLI fixtures.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");

const fixture = String.raw`
  window.chats = seed.chats || [];
  window.historyRows = seed.history || [];
  window.reads = [];
  window.sends = [];
  window.emit = emitMock;
  window.scans = 0;
  const detail = text => ({available:true,detail:{turns:[
    {role:"user",blocks:[{block_type:"text",text}]}
  ]}});
  Object.assign(api, {
    herdrAgentList: async () => {
      const copy = structuredClone(chats);
      if (window.holdList) return new Promise(r=>{window.releaseList=()=>r(copy);});
      return copy;
    },
    herdrAgentCreate:async (_agent, _cwd, title) => {
      const chat={id:"chat-test",agent:seed.agent,cwd:"D:/project",title,
        agent_session_id:"hub-start",created_ms:Date.now(),updated_ms:Date.now()};
      chats.push(chat);
      return structuredClone(chat);
    },
    herdrAgentSend:async (sid,text) => {
      sends.push({sid,text,id:chats.find(s=>s.id===sid).agent_session_id});
      return new Promise((resolve,reject)=>{
        window.finish=()=>resolve({reply:"完成",agent_session_id:chats[0].agent_session_id});
        window.stop=()=>reject(new Error("本轮已停止"));
      });
    },
    listAgentSessions:async()=>{scans++;return structuredClone(historyRows);},
    listHerdrTerminals:async()=>[], scanHerdrActivity:async()=>[],
    runningHerdrTurns:async()=>[],pendingApprovals:async()=>[],
    getAgentSession:async p=>{reads.push(p);return detail("成员原文已打开");},
    getChatTranscript:async sid=>seed.history ? detail(chats.find(s=>s.id===sid).title) : null,
  });
`;

async function main() {
  const browser=await chromium.launch({channel:"msedge",headless:true});
  const root=path.resolve(__dirname,"../src");
  const errors=[];
  const prompt="那你继续？";
  async function open(seed) {
    const page=await browser.newPage({viewport:{width:1120,height:770},deviceScaleFactor:1.25});
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(6500);
    await page.addInitScript(seed=>{
      window.seed=seed;
      if (seed.last) localStorage.setItem("herdr.library.v1",JSON.stringify({last:seed.last}));
    },seed);
    await page.route("**/*",route=>{
      const u=new URL(route.request().url());
      const file=path.resolve(root,"."+u.pathname);
      if (u.hostname!=="panel.test"||!file.startsWith(root+path.sep)) return route.abort();
      if (u.pathname==="/scripts/api.js") return route.fulfill({body:fs.readFileSync(file,"utf8")+"\n"+fixture,contentType:"application/javascript"});
      return route.fulfill({path:file});
    });
    await page.goto("http://panel.test/index.html");
    await page.waitForFunction(()=>window.scans>0);
    return page;
  }
  try {
    for(const agent of ["codex","claude","omp","pi"]) {
      const page=await open({agent});
      const q=s=>page.locator(s);
      await q("[data-subview=new_chat]").click();
      await q("#new-chat-prompt").fill(prompt);
      await q("#new-chat-prompt").press("Control+Enter");
      await page.waitForFunction(()=>window.sends.length===1);
      const row=q('.conv-row[data-sid="chat-test"]');
      await row.waitFor();
      const input=q("#herdr-prompt-input");
      await input.fill("保留草稿");
      await page.keyboard.press("Control+Alt+p");
      await page.waitForFunction(()=>JSON.parse(localStorage.getItem("herdr.library.v1")).pins?.length===1);
      const id=agent==="pi" ? "hub-start" : "native-1";
      await page.evaluate(({id,agent})=>{
        const chat=chats[0];
        window.counts=[];
        new MutationObserver(()=>counts.push(document.querySelectorAll(".chat-line").length))
          .observe(document.querySelector("#herdr-session-list"),{childList:true,subtree:true});
        window.holdList=true;
        historyRows.push({id:"one",session_id:id,agent,cwd:chat.cwd,path:"local.jsonl",title:chat.title,
          updated_at:Date.now(),managed_id:agent==="claude" ? chat.id : undefined});
        if (agent==="codex"||agent==="omp") {
          emit("herdr-session-bound",{session_id:chat.id,agent_session_id:id});
        }
        document.querySelector("#herdr-refresh-btn").click();
      },{id,agent});
      await page.waitForFunction(()=>window.releaseList && scans>=2);
      await page.evaluate(id=>{
        const chat=chats[0];
        chat.agent_session_id=id;
        window.holdList=false;
        releaseList();
        emit("herdr-session-bound",{session_id:chat.id,agent_session_id:id});
        emit("herdr-log",{session_id:chat.id,kind:"assistant",content:"进行中",raw:{delta:true}});
      },id);
      await q("#herdr-refresh-btn").click();
      await page.waitForFunction(()=>scans>=3);
      await q('[data-stream]').waitFor();
      assert.equal(await q(".chat-line").count(),1,agent);
      assert.equal(await row.getAttribute("aria-busy"),"true");
      assert.equal(await row.getAttribute("aria-current"),"true");
      assert.equal(await input.inputValue(),"保留草稿");
      assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem("herdr.library.v1")).pins),[agent+":"+id]);
      assert.equal(await q("#herdr-chat-pane .turn-user-body").count(),1);
      if (process.env.PANEL_LIVE_ROW_SHOT && agent==="codex") {
        await page.mouse.move(800,400);
        await q(".chat-line").screenshot({path:process.env.PANEL_LIVE_ROW_SHOT});
      }
      if (agent==="claude") {
        await page.evaluate(()=>window.stop());
        await q("[data-stream]").waitFor({state:"detached"});
        await input.fill("继续");
        await input.press("Control+Enter");
        await page.waitForFunction(()=>window.sends.length===2);
        assert.equal(await page.evaluate(()=>sends[1].id),id);
      }
      await page.evaluate(()=>finish());
      await q("[data-stream]").waitFor({state:"detached"});
      assert.equal(await q(".chat-line").count(),1);
      assert.equal(await page.evaluate(()=>sends.filter(s=>s.text==="那你继续？").length),1);
      assert.equal(await page.evaluate(()=>Math.max(...counts)),1,"a duplicate was briefly painted for "+agent);
      await page.close();
      console.log(agent,"single in-flight row, pin, draft, native id and completion passed");
    }

    const time=new Date(2026,11,18,9,57).getTime();
    const data=process.env.PANEL_CHECK_PREVIEW ? JSON.parse(fs.readFileSync(process.env.PANEL_CHECK_PREVIEW,"utf8")) : {
      chats:[{id:"chat-1",agent:"claude",title:"你整理一下实验结果",cwd:"D:/project",agent_session_id:"current",updated_ms:time}],
      prior:"earlier",
      history:[{id:"file-1",agent:"claude",session_id:"current",title:"继续",cwd:"D:/project",updated_at:time,
        children:[{id:"earlier",session_id:"earlier",path:"earlier.jsonl",title:"你整理一下实验结果",
          agent:"claude",member_name:"较早的会话记录",updated_at:time-240000},
        {id:"member",session_id:"current",path:"child.jsonl",title:"核对",agent:"claude",member_name:"工作流",updated_at:time}]}]
    };
    const parent=data.history.find(h=>h.agent==="claude");
    const child=parent.children.find(c=>c.session_id===data.prior);
    const page=await open({...data,last:"claude:"+data.prior});
    const q=s=>page.locator(s);
    const badge=q("[data-chat-members]");
    await badge.waitFor();
    assert.equal(await q(".conv-row").count(),data.chats.length);
    assert.equal(await q('.conv-row.is-selected .conv-title').textContent(),"你整理一下实验结果");
    assert.equal(await badge.innerText(),String(parent.children.length));
    await badge.click();
    const list=q(".native-members");
    await list.locator("> div > details").first().waitFor();
    assert.equal(await list.locator("> div > details").count(),parent.children.length);
    assert.deepEqual(await page.evaluate(()=>reads),[]);
    const prior=list.locator('details > summary').filter({hasText:"你整理一下实验结果"});
    await prior.waitFor();
    assert.match(await prior.innerText(),/09:53/);
    if(process.env.PANEL_MEMBER_SHOT) {
      await page.mouse.move(850,540);
      await page.evaluate(()=>document.fonts.ready);
      await list.screenshot({path:process.env.PANEL_MEMBER_SHOT});
      await q("#herdr-session-list").screenshot({path:process.env.PANEL_MEMBER_SHOT.replace(/\.png$/,"-rows.png")});
    }
    await prior.click();
    await list.getByText("成员原文已打开",{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>reads),[child.path]);
    assert.equal(await page.evaluate(()=>sends.length),0);
    await badge.click();
    assert.equal(await list.evaluate(el=>el.open),false);
    assert.deepEqual(errors,[]);
    console.log("Restored the parent, opened the intended member lazily, kept all native children");
  } finally {
    await browser.close();
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
