// Run the real entry with local fixtures only. No native chat, project, model,
// terminal, external clipboard or network side effects.
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const fixture = String.raw`
  const base = new Date(2026,11,18,9,58).getTime();
  const rootA = "D:/workspace/TCP";
  const rootB = "D:/workspace/Panel";
  const managed = (id,title,agent,cwd,n) => ({id:"chat-"+id,title,agent,cwd,agent_session_id:id,updated_ms:base-n*60000,created_ms:base-(10+n)*60000});
  const past = (id,title,agent,cwd,n) => ({id,title,session_id:id,agent,path:id+".jsonl",cwd,updated_at:base-n*60000,created_at:base-(100+n)*60000});
  window.chats = [
    managed("a","量表题目映射与噪声筛选","codex",rootA,0),
    managed("b","你整理一下实验结果","claude",rootA,1),
    managed("c","工作区与会话管理","codex",rootB,2),
  ];
  window.old = [
    {...past("a","旧标题","codex",rootA,3),branch:"feature/scale"},
    past("b2","你整理一下实验结果","claude",rootA,5),
    {...past("history","长会话的交接记录","codex",rootA,8),history_base:{thread_id:"segment",end_byte_offset:650}},
    {...past("segment","旧分段","codex",rootA,60),session_id:"history"},
    past("d","模型切换与恢复","omp",rootB,13),
    past("e","临时问题","pi","C:/AppData/Local/local.hub.panel/chat-sessions",19),
  ];
  window.runs = [];
  window.approvals = [];
  window.reads = [];
  window.emit = emitMock;
  const detail = text => ({available:true,detail:{turns:[
    {role:"user",blocks:[{block_type:"text",text:"把 Q 量表和 M 量表的题目对应起来，先看有歧义的项。"}]},
    {role:"assistant",blocks:[{block_type:"text",text}]},
  ]}});
  Object.assign(api,{
    listHerdrTerminals:async()=>[],scanHerdrActivity:async()=>[],
    herdrAgentList:async()=>structuredClone(chats), listAgentSessions:async()=>structuredClone(old),
    runningHerdrTurns:async()=>structuredClone(runs),pendingApprovals:async()=>structuredClone(approvals),
    getChatTranscript:async sid=>detail(window.remote && sid==="chat-a" ? "已更新的本机对话" : "先核对题目的适用范围和计分方向，再逐项记录对应依据。"),
    getAgentSession:async p=>detail((window.remote ? "新增消息 " : "历史会话 ")+p),
    herdrAgentRename:async(sid,title)=>{chats.find(s=>s.id===sid).title=title;},
    herdrMessagePages:async(requests,query)=>{
      reads.push({requests,query});
      if (query==="延迟") await new Promise(r=>setTimeout(r,400));
      return requests.map(({id,before})=>{
        const isHit = id==="segment" && query && before===650;
        const text = "早期 <b>数据</b> 里有一条松果记录";
        const message = {role:"assistant",text,end:500,timestamp:"2026-12-18T09:53:00Z"};
        return {id,before:!query && before===500 ? 120 : null,
          messages:query?(isHit?[message]:[]):[before===120 ? {...message,text:"更早的记录"} : message]};
      });
    },
    copyText:async t=>{window.copied=t;},
    herdrAgentSend:async(sid,text)=>{window.sends=(window.sends||0)+1;return {agent_session_id:"new-id",reply:"ok"};},
    herdrAgentFork:async(sid,title)=>{
      window.forkRequest={sid,title};
      const fork=managed("fork",title,"codex",rootA,-1);
      chats.unshift(fork);
      return structuredClone(fork);
    },
  });
`;

async function run(){
  const browser = await chromium.launch({channel:"msedge",headless:true});
  const page = await browser.newPage({viewport:{width:1200,height:810}});
  const errors=[];
  page.setDefaultTimeout(5500);
  page.on("pageerror",e=>{errors.push(e.message);console.error(e.stack);});
  const root = path.resolve(__dirname,"../src");
  const q = selector=>page.locator(selector);
  const key = shortcut=>page.keyboard.press(shortcut);
  const state = ()=>page.evaluate(()=>JSON.parse(localStorage.getItem("herdr.library.v1")));
  const menu = label=>q(".hub-ctx-menu").getByText(label,{exact:true}).click();
  const edit = async name=>{await q("#library-dialog input").fill(name);await q("#library-dialog input").press("Enter");};
  const a = q('[data-sid="chat-a"].conv-row');
  const b = q('[data-sid="chat-b"].conv-row');
  const c = q('[data-sid="chat-c"].conv-row');
  const hist = q('[data-past="past:history"].conv-row');
  const active = ()=>q("#herdr-active-title").textContent();
  const group = id=>q("#herdr-session-list .folder-group").filter({has:q('[data-sid="chat-'+id+'"]')}).last();
  const shot = async name=>{if(process.env.PANEL_LIBRARY_SHOTS) await page.screenshot({path:path.join(process.env.PANEL_LIBRARY_SHOTS,name+".png")});};
  try {
    await page.route("**/*",route=>{
      const url = new URL(route.request().url());
      const file = path.resolve(root,"."+url.pathname);
      if (url.hostname!=="panel.test" || !file.startsWith(root+path.sep)) return route.abort();
      if (url.pathname==="/scripts/api.js") return route.fulfill({body:fs.readFileSync(file,"utf8")+"\n"+fixture,contentType:"application/javascript"});
      return route.fulfill({path:file});
    });
    await page.goto("http://panel.test/index.html");
    await a.waitFor();
    await hist.waitFor();
    await a.click();
    assert.equal(await q(".chat-line").count(),7);
    assert.equal(await q('[data-fid="temp-chat"] [data-past]').count(),1);
    await shot("panel-library-start");
    // Pin, persist across refresh, navigate, and keep the two same-title chats distinct.
    await key("Control+Alt+p");
    assert.deepEqual((await state()).pins,["codex:a"]);
    assert.equal(await q('[data-fid="pinned"] .conv-row').count(),1);
    await b.click();
    await key("Control+Shift+u");
    assert.equal(await q(".conv-row.is-unread").count(),1);
    await c.click();
    await key("Control+[");
    assert.equal(await active(),"你整理一下实验结果");
    assert.equal(await q(".conv-row.is-unread").count(),0);
    await key("Control+]");
    assert.equal(await active(),"工作区与会话管理");
    await key("Control+Alt+r");
    await edit("整理侧栏与搜索");
    await page.getByText("整理侧栏与搜索",{exact:true}).first().waitFor();
    await hist.click({button:"right"});
    await menu("移至分区…");
    await q("#library-dialog [data-create]").click();
    await edit("本周研究");
    const part = q(".library-section").filter({hasText:"本周研究"});
    assert.equal(await part.locator(".conv-row").count(),1);
    await b.dragTo(part.locator(".folder-toggle"));
    assert.equal(await part.locator(".conv-row").count(),2);
    await b.focus();
    await key("Alt+ArrowUp");
    assert.equal(await part.locator(".conv-row").first().getAttribute("data-sid"),"chat-b");
    const folder = group("c").locator(".folder-toggle").first();
    await folder.click({button:"right"});
    await menu("置顶");
    assert.equal(await q('[data-fid="pinned"] .folder-group').count(),1);
    await folder.click({button:"right"});
    await menu("重命名文件夹显示名称");
    await edit("面板开发");
    await q(".folder-name").filter({hasText:"面板开发"}).waitFor();
    await a.click();
    await key("Control+Shift+u");
    await c.click();
    await shot("panel-library");
    await page.reload();
    await q('[data-fid="pinned"] [data-sid="chat-a"]').waitFor();
    await q('#herdr-active-title').filter({hasText:"整理侧栏与搜索"}).waitFor();
    assert.equal(await q(".chat-line").count(),7);
    assert.equal(await part.locator(".conv-row").count(),2);
    assert.equal(await q(".conv-row.is-unread").count(),1);
    await key("Control+Alt+u");
    assert.equal(await q(".chat-line").count(),1);
    await key("Shift+Escape");
    assert.equal(await q(".chat-line").count(),0);
    await key("Control+Alt+u");
    await a.click();
    await key("Control+Shift+a");
    assert.equal(await a.count(),0);
    assert.equal((await state()).archived["codex:a"]>0,true);
    await q(".library-toast [data-undo]").click();
    assert.equal(await a.count(),1);
    await hist.click();
    await key("Control+Shift+a");
    await page.reload();
    await a.waitFor();
    assert.equal(await hist.count(),0);
    await q("#library-archive").click();
    await q("#library-dialog input").fill("交接");
    await q("#library-dialog [data-reopen]").click();
    await hist.waitFor();
    assert.equal(await active(),"长会话的交接记录");
    assert.equal(await part.locator(".conv-row").count(),2);
    await q("#herdr-prompt-input").fill("未发送的草稿");
    await key("Control+Shift+a");
    assert.equal(await hist.count(),1);
    await c.click();
    await q("#library-filter").click();
    await menu("有草稿");
    assert.equal(await q(".chat-line").count(),1);
    await q("#library-clear").click();
    await hist.click();
    assert.equal(await q("#herdr-prompt-input").inputValue(),"未发送的草稿");
    await q("#herdr-prompt-input").fill("");
    // Command menu, native branch matching, safe message search and read-only context.
    await key("Control+k");
    await q("#hub-search-input").fill("feature/scale");
    await q("#hub-search-input").press("Enter");
    assert.equal(await active(),"量表题目映射与噪声筛选");
    await key("Control+Shift+p");
    assert.equal(await q("#hub-search-input").inputValue(),">");
    await q("#hub-search-input").fill(">键盘快捷键");
    await q("#hub-search-input").press("Enter");
    await q("#library-dialog kbd").first().waitFor();
    await key("Escape");
    await key("Control+Shift+f");
    await q("#herdr-session-query").fill("feature/scale");
    assert.equal(await q("[data-session-result]").count(),1);
    await q('[data-mode="body"]').click();
    await q("#herdr-session-query").fill("松果");
    await q("#herdr-session-query").press("Enter");
    await q(".library-excerpt").waitFor();
    assert.equal(await q(".library-excerpt b").count(),0);
    assert.deepEqual(await page.evaluate(()=>reads[1].requests),[{id:"segment",before:650}]);
    await shot("panel-library-search");
    await q(".library-excerpt").click();
    await q("#library-reader mark").waitFor();
    assert.equal(await q("#library-reader b").count(),0);
    await q("#library-reader [data-before]").click();
    await q("#library-reader").getByText("更早的记录",{exact:true}).waitFor();
    assert.equal(await q("#library-reader article").count(),2);
    await q("#library-reader [data-open-chat]").click();
    assert.equal(await q("dialog[open]").count(),0);
    assert.equal(await active(),"长会话的交接记录");

    await key("Control+Shift+f");
    await q('[data-mode="body"]').click();
    await q("#herdr-session-query").fill("延迟");
    await q("#herdr-session-query").press("Enter");
    await q("#herdr-session-search [data-search]").click();
    await q('[data-mode="title"]').click();
    await q("#herdr-session-query").fill("工作区");
    await page.waitForTimeout(450);
    assert.equal(await q(".library-excerpt").count(),0);
    await key("Escape");
    await key("Control+b");
    assert(await q(".harness-sidebar").isHidden());
    await q("#library-toggle").click();
    await q("#library-grip").focus();
    await key("Home");
    assert.equal((await state()).width,224);
    for (const theme of ["dark","light"]) {
      await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
      for (const width of [900,1152,1600]){
        await page.setViewportSize({width,height:740});
        const overflow = await page.evaluate(()=>[...document.querySelectorAll(".harness-sidebar,.folder-section-head,.library-footer,.folder-header,.harness-topbar,#herdr-session-list,.conv-row")].filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>[n.className,n.scrollWidth-n.clientWidth]));
        assert.deepEqual(overflow,[]);
      }
      if (theme==="dark") await shot("panel-library-dark");
    }
    await q("#library-grip").press("End");
    await page.reload();
    await hist.waitFor();
    assert.equal(await active(),"长会话的交接记录");
    assert.equal((await q(".harness-sidebar").boundingBox()).width,480);
    await q("#library-grip").dblclick();
    assert.equal((await state()).width,0);
    await q("#library-view").click();
    await menu("按代理");
    assert.equal(await q(".chat-line").count(),7);
    await q("#library-view").click();
    await menu("最近对话");
    assert.equal(await q(".chat-line").count(),7);
    await q("#library-view").click();
    await menu("文件夹");
    await b.click();
    await q("#herdr-prompt-input").fill("留在草稿区");
    await a.click();
    await page.evaluate(()=>{runs=[{session_id:"chat-a",run_id:"busy",started_ms:Date.now()}];emit("herdr-turn-start",runs[0]);});
    await q('[data-sid="chat-a"].is-busy-turn').waitFor();
    const tcp = q(".folder-group").filter({has:q('[data-past="past:b2"]')}).last().locator(".folder-toggle").first();
    await tcp.click({button:"right"});
    page.once("dialog",d=>d.accept());
    await menu("归档此文件夹的对话…");
    assert.equal(await a.count(),1);
    assert.equal(await b.count(),1);
    assert.equal(await hist.count(),0);
    assert.equal(Object.keys((await state()).archived).length,2);
    await q("#library-archive").click();
    page.once("dialog",d=>d.accept());
    await q("[data-restore-all]").click();
    await key("Escape");
    assert.equal(await q(".chat-line").count(),7);
    await page.evaluate(()=>{runs=[];emit("herdr-turn-end",{session_id:"chat-a",run_id:"busy"});});
    await a.click();
    const composer=q("#herdr-prompt-input");
    await composer.press("ArrowUp");
    assert((await composer.inputValue()).includes("计分方向") || (await composer.inputValue()).includes("量表"));
    await composer.fill("原对话草稿");
    await key("Control+Alt+Shift+o");
    await q("#library-dialog input").fill("面板开发");
    await q("#library-dialog input").press("Enter");
    assert.equal(await active(),"量表题目映射与噪声筛选");
    await key("Control+Alt+s");
    await q("#library-reference article").last().waitFor();
    assert.equal(await q("#new-chat-prompt").inputValue(),"");
    await q("#library-reference [data-quote]").last().click();
    assert.match(await q("#new-chat-prompt").inputValue(),/^> 先核对/);
    await page.setViewportSize({width:1160,height:780});
    await shot("panel-library-reference");
    await page.setViewportSize({width:900,height:600});
    await q(".harness-sidebar").waitFor({state:"hidden"});
    assert(await q("#library-reference").isVisible());
    await q("#library-origin").click();
    assert.equal(await composer.inputValue(),"原对话草稿");
    assert(await q(".harness-sidebar").isVisible());
    await a.click({button:"right"});
    await menu("创建 Codex 分支…");
    await edit("新方向");
    await q('[data-sid="chat-fork"].is-selected').waitFor();
    assert.deepEqual(await page.evaluate(()=>forkRequest),{sid:"chat-a",title:"新方向"});
    assert.equal(await page.evaluate(()=>window.sends || 0),0);
    await a.click();
    assert.equal(await composer.inputValue(),"原对话草稿");
    await page.evaluate(()=>{
      window.remote=true;
      old[0].updated_at=Date.now();
      old[2].updated_at=Date.now();
    });
    await q("#herdr-refresh-btn").click();
    await q("#herdr-chat-pane").getByText("已更新的本机对话",{exact:true}).waitFor();
    assert.equal(await composer.inputValue(),"原对话草稿");
    assert(await hist.evaluate(el=>el.classList.contains("is-unread")));
    await hist.click();
    await q("#herdr-chat-pane").getByText("新增消息 history.jsonl",{exact:true}).waitFor();
    assert(!(await hist.evaluate(el=>el.classList.contains("is-unread"))));
    await key("Control+k");
    await q("#hub-search-input").fill("松果");
    await q("#hub-search-list").getByText("在对话正文中查找",{exact:true}).click();
    await q(".library-excerpt").waitFor();
    await key("Escape");
    assert.deepEqual(errors,[]);
    console.log("PASS sidebar views, keyboard, sections, pins, drag, unread, rename, archives, drafts, search, read-only context and responsive layout");
  } catch (e) {
    await shot("panel-library-failed");
    throw e;
  } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
