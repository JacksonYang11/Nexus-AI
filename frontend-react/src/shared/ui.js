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
let main;
function bindMain(node) { main = node; }
const byId = (id) => document.getElementById(id);
const deskActors = new Map();
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const safe = (s) => String(s ?? "").replace(/[&<>"']/g, x => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[x]);
const money = (n) => "¥" + Number(n).toLocaleString("zh-CN", {maximumFractionDigits: 2});

export { main, bindMain, roles, officeIcons, icon, secretary, windowTeam, byId, deskActors, reduced, safe, money };
