const roles = [
  [1, "小文", "资料专员", "#a9bf9e", "考勤与花名册"],
  [3, "小规", "规则专员", "#e0b68e", "薪酬规则与标准"],
  [4, "小财", "薪酬专员", "#b0b1e3", "工资核算与明细"],
  [5, "小审", "审核专员", "#c7a7c5", "差异复核与交付"],
];
const officeIcons = {
  expand: "M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5",
  arrow: "M5 19 19 5M5 5h14v14",
  folder: "M2.5 6a2 2 0 0 1 2-2H10l2 2h7.5a2 2 0 0 1 2 2v9.5a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2ZM3 9h18",
  back: "M4 12h16M11 5l-7 7 7 7",
  close: "M5 5l14 14M5 19 19 5",
  chat: "M4 16a9 8 0 1 1 4 3.2L3 21z M8 10h8m-8 4h5",
  work: "M8 6V4q0-1 1-1h6q1 0 1 1v2M5 6h14q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V8q0-2 2-2M3 11Q12 16 21 11M12 12v3",
  send: "M3 10 21 3l-7 18-3-8zM11 13 21 3",
  list: "M6 3h12v18H6zM9 8h6m-6 4h6m-6 4h3",
  check: "M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM8 12l3 3 5-6",
  calendar: "M4 5h16v15H4zM8 3v4m8-4v4M4 10h16m-12 5h4",
  compare: "M3 7h17l-4-4M21 17H4l4 4",
  sum: "M5 2h14v20H5zM8 6h8M8 11h1m3 0h1m3 0h.2M8 15h1m3 0h1m3 0h.2M8 18h5",
  person: "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0",
  download: "M12 3v12m-5-5 5 5 5-5M4 15v6h16v-6",
  sound: "M3 9h4l6-5v16l-6-5H3zM16 8q4 4 0 8M19 5q7 7 0 14",
};
const icon = (k) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${officeIcons[k] || officeIcons.list}"/></svg>`;
const secretary = [0, "阿岚", "总秘书", "#e6b88e", "统筹薪酬结算"];
const windowTeam = () => roles;
const main = document.querySelector("main");
const byId = (id) => document.getElementById(id);
const deskActors = new Map();
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const safe = (s) => String(s ?? "").replace(/[&<>"']/g, x => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[x]);
const money = (n) => "¥" + Number(n).toLocaleString("zh-CN", {maximumFractionDigits: 2});
let current = -1;

const Office = window.Office = (() => {
  const storage = "nexus:office:2026-08:dispatch-v2";
  let active = "A", route, cleanup, transition;
  const scrolls = new Map();
  const projects = {};
  let cached;
  try { cached = JSON.parse(localStorage.getItem(storage)); } catch {}
  for (const [code, count] of [["A",11], ["B",259], ["C",22]]) {
    projects[code] = {
      role: 0, summary: "资料已备好", status: "待安排",
      started: false, done: false, waiting: false, active: false,
      decisions: {}, events: [], messages: [],
      ...cached?.projects?.[code],
      code, name: code + " 公司", count,
    };
  }
  const valid = code => Object.hasOwn(projects, code);
  if (valid(cached?.active)) active = cached.active;
  function persist() {
    try { localStorage.setItem(storage, JSON.stringify({projects, active})); } catch {}
  }
  function save(code, patch) {
    if (!valid(code)) return;
    Object.assign(projects[code], patch);
    persist();
    return projects[code];
  }

  // A preview never calls start. Only a positive payroll instruction may cross
  // this boundary, after the caller has resolved the target company.
  function intent(raw = "") {
    const text = raw.normalize("NFKC").toUpperCase().replace(/\s+/g, "");
    const codes = [...new Set(text.replace(/[A-Z]+/g, word =>
      /^[ABC]+$/.test(word) ? word : "").match(/[ABC]/g) || [])];
    const denied = /不|别|无需|无须|暂缓|暂停|停止|取消|撤销|放弃|禁止|先等|等会|稍后|拒绝|勿|还没|没让|未要求|算了吧/.test(text);
    const inquiry = /[?？]|吗|么|没|哪|谁|为何|为什么|怎样|多少|什么|如何|能否|可否|是否|帮我查|我想知道|查询|进度|状态|情况|到哪|完成了|了吗|费用表|原图|原件|查看|查一下|只看|看看|给我看|资料|文件|示例|演示|假如|如果|假设|比如|例如|规则|公式|明细|核对|预览|算过|算好没|算完|了没|已算|什么意思|流程/.test(text);
    const month = /([0-9]{1,2}|[一二三四五六七八九十]{1,3})月/g;
    const dateMismatch = /(?:上|下)(?:个)?月|去年|明年/.test(text) || [...text.matchAll(month)].some(m => !["8","08","八"].includes(m[1])) ||
      [...text.matchAll(/([0-9零〇一二三四五六七八九]{4})年/g)].some(m =>
        !["2026","二零二六","二〇二六"].includes(m[1])) ||
      [...text.matchAll(/(20[0-9]{2})[-./]([0-9]{1,2})/g)].some(m => m[1] !== "2026" || +m[2] !== 8);
    const payrollAction = /算薪|计薪|跑薪|(?:核算|计算|算|结算|试算|重算|算算).{0,24}(?:工资|薪资|薪酬|工钱)|(?:工资|薪资|薪酬|工钱).{0,8}(?:算一下|算一算|算出来|算算|重新算|开始核算|开始计算|开始结算)/.test(text);
    return {codes, denied, dateMismatch, payroll: !!text && payrollAction && !denied && !inquiry && !dateMismatch};
  }
  function dispatch(code, request) {
    const {payroll, codes} = intent(request);
    if (!payroll || !valid(code) || projects[code].started || codes.length > 1 ||
        (codes.length && codes[0] !== code)) return false;
    return ProjectFlow.start(code, request.trim());
  }

  // Hashes work on both file:// and the local preview server. A history entry
  // owns its scroll position, while the active project follows the last action.
  function url(r) {
    return "#" + [r.page, r.code, r.role, r.key]
      .filter(v => v !== undefined && v !== null && v !== "")
      .map(encodeURIComponent).join("/");
  }
  function fromURL() {
    const [page, code, detail, key] = location.hash.slice(1).split("/");
    if (valid(code)) {
      if (page === "flow") return {page, code};
      if (page === "files") return {page, code, key: detail};
      if (page === "desk" && /^[0-3]$/.test(detail)) return {page, code, role: +detail, key};
    }
    return {page: "home"};
  }
  function tagPortraits() {
    for (const [i, actor] of deskActors) {
      actor.el.style.viewTransitionName = "employee-" + i;
    }
  }
  function navigate(next, request = "", mode = "push") {
    window.Conversation?.navigate?.(next);
    if (route) scrolls.set(url(route), scrollY);
    if (byId("badges").open) byId("exitAlbum").click();
    if (next.code) active = next.code;
    if (next.page === "home" && route?.page === "home") {
      byId("request")?.focus();
      return;
    }
    const target = url(next);
    if (mode === "push" && location.hash === target) mode = "replace";
    if (mode !== "pop") history[mode + "State"]({office: true}, "", target);
    const y = next.page === "home" || mode === "pop" ? scrolls.get(target) || 0 : 0;
    const render = () => {
      cleanup?.();
      deskActors.clear();
      main.replaceChildren();
      route = next;
      current = {home:-1, flow:-2, files:-3, desk:next.role}[next.page];
      document.body.dataset.page = next.page;
      byId("openFiles").setAttribute("aria-pressed", String(next.page === "files"));
      cleanup = next.page === "desk" ? mountDesk(active, next.role, next.key)
        : next.page === "flow" ? mountFlow(active, request)
        : next.page === "files" ? mountCabinet(active, next.key)
        : mountHome(active);
      tagPortraits();
      window.scrollTo(0, y);
      main.focus({preventScroll:true});
    };
    persist();
    transition?.skipTransition();
    if (!route || reduced.matches || !document.startViewTransition) {
      render();
    } else {
      transition = document.startViewTransition(render);
    }
  }
  function home() { navigate({page:"home"}); }
  function flow(code = active, request = "") { navigate({page:"flow", code}, request); }
  function desk(code = active, role, key) { navigate({page:"desk", code, role, key}); }
  function files(code = active, key) {
    if (route?.page === "files" && !key) return back();
    key ??= main.querySelector("#sourceTable .pay-doc")?.dataset.key;
    navigate({page:"files", code, key});
  }
  function back() {
    if (history.state?.office && route.page !== "home") history.back();
    else home();
  }
  function start() {
    history.scrollRestoration = "manual";
    const initial = fromURL();
    navigate(initial, "", "pop");
    addEventListener("popstate", () => navigate(fromURL(), "", "pop"));
    addEventListener("keydown", event => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (route.page === "home") endIntro();
      else back();
    });
  }
  return {
    start, home, flow, desk, files, back, projects, save, intent, dispatch,
    get active() { return active; },
    get page() { return route?.page; },
    select(code) { if (valid(code)) {active = code; persist();} },
    replaceFile(code,key) {
      route = {page:"files", code, key};
      active = code;
      persist();
      history.replaceState(history.state, "", url(route));
    },
  };
})();

function show(index) {
  if (index === 4) {
    if (Office.page === "home") byId("request").focus();
    else Office.home();
  } else Office.desk(Office.active, index);
}
