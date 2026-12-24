const roles = [
  [1, "小文", "资料专员", "#a9bf9e", "考勤与花名册"],
  [3, "小规", "规则专员", "#e0b68e", "薪酬规则与标准"],
  [4, "小财", "薪酬专员", "#b0b1e3", "工资核算与明细"],
  [5, "小审", "审核专员", "#c7a7c5", "差异复核与交付"],
];
// React and string-rendered document controls share one local SVG sprite.
const sprite = new URL("../nexus.svg", import.meta.url).href;
const names = `board clients payroll todos approvals workspace office bell company-profile employee-file rules folder template contract versions handoff calculator attendance meals deduction metrics compare verified batch upload download attachment document table image scan evidence chat send mic voice-stop sound play replay dispatch processing waiting warning done return-review publish archive missing person switch-role settings theme language privacy lock logout menu search filter calendar back arrow chevron close expand collapse preview refresh add delete more guide grid rows sort files work copy question reset`.split(" ");
const officeIcons = Object.fromEntries(names.map(key=>[key,sprite+"#nx-"+key]));
const aliases = {
  list:"document",sum:"calculator",check:"verified",photo:"image",auto:"sound",
  home:"office",shield:"privacy",plus:"add",prev:"chevron",next:"chevron",forward:"back"
};
export function iconKey(name){
  const key=Object.hasOwn(aliases,name)?aliases[name]:name;
  return Object.hasOwn(officeIcons,key)?key:"document";
}
export function iconRotation(name){
  if(name==="prev")return "rotate(90 12 12)";
  if(name==="next")return "rotate(-90 12 12)";
  if(name==="forward")return "rotate(180 12 12)";
}
const icon = name => {
  const key=iconKey(name), rotate=iconRotation(name);
  return `<svg aria-hidden="true" focusable="false" data-icon="${key}" viewBox="0 0 24 24"><use href="${officeIcons[key]}"${rotate?' transform="'+rotate+'"':''}/></svg>`;
};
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
