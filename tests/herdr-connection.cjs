// Run with Node and Playwright. All transport responses are local fixtures.
const path = require("node:path");
const { chromium } = require("playwright");

async function run() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage();
    const root = path.resolve(__dirname, "../src");
    const errors = [];
    page.on("pageerror", (error) => errors.push(error));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.host !== "panel.test") return route.abort();
      if (url.pathname === "/") {
        return route.fulfill({ contentType: "text/html", body: '<section id="view-herdr"></section>' });
      }
      const file = path.resolve(root, "." + url.pathname);
      return file.startsWith(root + path.sep) ? route.fulfill({ path: file }) : route.abort();
    });
    await page.goto("http://panel.test/");
    const transitions = await page.evaluate(async () => {
      const { api } = await import("/scripts/api.js");
      const { store } = await import("/scripts/store.js");
      const { initHerdrView } = await import("/scripts/views/herdr.js");
      const handlers = {};
      const terminal = { id: "t1", title: "test", is_live: true, agent: "pi" };
      const goodList = async () => [{ ...terminal }];
      const goodStatus = async () => ({ online: true });
      const reject = async () => { throw new Error("timeout"); };
      let subscriptions = 0;
      let stops = 0;
      Object.assign(api, {
        listen: async (name, fn) => { handlers[name] = fn; },
        herdrStatus: goodStatus,
        listHerdrTerminals: goodList,
        herdrAgentList: async () => [],
        scanHerdrActivity: async () => [],
        listAgentSessions: async () => [],
        listAgents: async () => [],
        museLoadState: async () => null,
        magpieListModels: async () => [],
        getHerdrTranscript: async () => ({ available: true, detail: { turns: [] } }),
        subscribeHerdrStream: async () => { subscriptions++; },
        unsubscribeHerdrStream: async () => { stops++; },
      });
      const ctrl = initHerdrView(document.querySelector("#view-herdr"));
      const event = (online) => handlers["herdr-status"]({ payload: { online } });
      const changes = [];
      function check(label, count = 1) {
        const actual = document.querySelector("#herdr-status-badge").textContent.trim();
        const banner = document.querySelector("#herdr-offline-banner");
        if (label !== actual || store.herdr.sessions.length !== count ||
            banner.classList.contains("is-hidden") === (label === "离线")) {
          throw Error(JSON.stringify({ label, actual, count, rows: store.herdr.sessions.length }));
        }
        changes.push(actual);
      }
      await ctrl.refresh();
      check("在线");
      event(false);
      await ctrl.refresh();
      check("在线 · 通知重连中");
      event(true);
      api.listHerdrTerminals = reject;
      await ctrl.refresh();
      check("在线 · 列表未更新");
      api.herdrStatus = reject;
      await ctrl.refresh();
      check("重连中");
      await ctrl.refresh();
      event(true);
      check("离线");
      if (store.herdr.selectedSessionId !== "t1" || stops) throw Error("lost active terminal");
      api.listHerdrTerminals = goodList;
      await ctrl.refresh({ automatic: true });
      check("在线");
      let failOld;
      let calls = 0;
      api.listHerdrTerminals = () => {
        calls++;
        return new Promise((_, fail) => { failOld = fail; });
      };
      const old = ctrl.refresh();
      await ctrl.refresh({ automatic: true });
      if (calls !== 1) throw Error("overlapping timer");
      api.herdrStatus = goodStatus;
      api.listHerdrTerminals = goodList;
      await ctrl.refresh();
      failOld(Error("late failure"));
      await old;
      check("在线");
      api.listHerdrTerminals = async () => [];
      await ctrl.refresh();
      check("在线", 0);
      if (subscriptions !== 1 || stops !== 1) throw Error("incorrect terminal subscription lifecycle");
      return changes;
    });
    if (errors.length) throw errors[0];
    console.log("PASS", transitions.join(" -> "));
  } finally {
    await browser.close();
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
