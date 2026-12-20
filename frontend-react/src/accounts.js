import { useSyncExternalStore } from "react";

// Local demo identities. This is not a server authentication boundary.
export const accounts = [
  { id: "sales", name: "张宁", role: "业务员" },
  { id: "manager", name: "刘总", role: "审核经理" },
];
const key = "nexus:account:v1";
let current = "sales";
try {
  const value = globalThis.sessionStorage?.getItem(key);
  if (value === "out" || accounts.some(a => a.id === value)) current = value;
} catch {}
const listeners = new Set();
function subscribe(notify) {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

export const getAccount = () => accounts.find(a => a.id === current) || accounts[0];
export const useAccount = () => useSyncExternalStore(subscribe, getAccount, getAccount);
const signedOut = () => current === "out";
export const useSignedOut = () => useSyncExternalStore(subscribe, signedOut, signedOut);

export function setAccount(id) {
  if (id !== "out" && !accounts.some(a => a.id === id)) throw new Error("请选择有效的账号");
  current = id;
  try { globalThis.sessionStorage?.setItem(key, id); } catch {}
  listeners.forEach(notify => notify());
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("nexus:account"));
    window.dispatchEvent(new Event("office:board"));
  }
  return getAccount();
}

// A task disappears when its gate is resolved. A later resubmission of the
// same company's rules has its own timestamp and therefore its own read state.
export function noticesFor(account, rows, projects, periods) {
  const items = [];
  const manager = account.id === "manager";
  for (const row of rows) {
    function add(type, at, title, detail, destination = "rules", period, focus) {
      items.push({id:[row.code, type, at, period].filter(Boolean).join(":"), code:row.code, company:row.name, at, title, detail, destination, period, focus});
    }
    const draft = row.ruleDraft;
    if (manager && draft?.stage === "review") {
      const title = !draft.approvedAt ? "薪资规则待审核" : draft.validation?.ok ? "薪资规则待发布" : "薪资规则待校验";
      add(draft.approvedAt ? "approved" : "review", draft.approvedAt || draft.submittedAt || draft.at, title,
        [draft.submittedBy, draft.source].filter(Boolean).join(" · "));
    }
    if (!manager && draft?.stage === "returned") {
      add("returned", draft.at, "薪资规则已退回",
        [draft.reviewer, draft.reason].filter(Boolean).join(" · "));
    }
    if (!manager) for (const version of row.versions || []) {
      if (version.at && version.submittedAt) add("passed-" + version.version, version.at,
        "薪资规则已发布", [version.operator, "V" + version.version].filter(Boolean).join(" · "), "rules", undefined, {version:version.version});
    }

    for (const job of row.firstNotices || []) {
      const summary = job.month + " · " + job.count + " 人";
      if (job.assignee === account.id)
        add("monthly-" + job.stage, job.at, job.issue || job.status, summary, "payroll", job.month);
      else if (!manager && job.archivedAt)
        add("archived", job.archivedAt, "核算结果已归档", summary, "payroll", job.month);
    }
    // Payroll work belongs to the actual saved batch, even when the dashboard
    // is currently showing a different month.
    const work = row.code === "A" && periods ? periods : [{project:projects[row.code]}];
    for (const {project:p, batch} of work) {
      if (!p?.started) continue;
      const period = p.period || "2026-08";
      const requested = p.journal?.findLast(event => event.type === "请示")?.at;
      const label = "2026 年 " + Number(period.slice(5)) + " 月" + (batch ? " · 第 " + batch + " 批" : "");
      const summary = label + " · " + p.count + " 人";
      if (manager && p.done && !p.archived) {
        add("archive", p.reviewSubmittedAt || p.journal?.findLast(event => event.type === "汇报")?.at,
          "核算结果待审核", summary, "payroll", period);
      } else if (manager && p.takenBy && !p.done) {
        add("takeover", p.journal?.at(-1)?.at, "已接管 · 待核对", summary, "payroll", period);
      } else if (!manager && !p.takenBy) {
        if (p.archived) add("archived", p.archivedAt, "核算结果已归档", summary, "payroll", period);
        else if (row.batchGate) {
          if (row.batchGate.owner === account.id && draft?.stage !== "returned")
            add(row.batchGate.kind, requested, row.batchGate.title, label + " · " + row.batchGate.message, "payroll", period);
        } else if (p.awaitingInput) add("input", requested, "资料识别待确认", summary, "payroll", period);
        else if (p.waiting) add("exception", requested, "算薪异常待核对",
          label + " · " + (p.finding?.heading || p.status), "payroll", period);
      }
    }
  }
  return items.sort((a,b) => (b.at || 0) - (a.at || 0));
}

const prefKey = id => "nexus:preferences:v1:" + id;
const pinKey = id => "nexus:demo-code:v1:" + id;

export function preferences(id) {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(prefKey(id))); }
  catch { /* Private browsing or an invalid stored value. */ }
  return {
    autoOpen:saved?.autoOpen !== false, badge:saved?.badge !== false,
    theme:["sage","cobalt"].includes(saved?.theme) ? saved.theme : "mist",
    language:saved?.language === "en" ? "en" : "zh-CN",
  };
}
export function storePreferences(id, prefs) {
  localStorage.setItem(prefKey(id), JSON.stringify(prefs));
}

export function hasDemoCode(id) {
  try { return !!localStorage.getItem(pinKey(id)); }
  catch { return false; }
}

async function derive(code, salt) {
  if (!globalThis.crypto?.subtle) throw new Error("请在本机或 HTTPS 页面使用口令。");
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({name:"PBKDF2", hash:"SHA-256", salt, iterations:600000}, base, 256);
  return Array.from(new Uint8Array(bits));
}

export async function verifyDemoCode(id, code) {
  const saved = JSON.parse(localStorage.getItem(pinKey(id)));
  if (!saved) return;
  const current = await derive(code, new Uint8Array(saved.salt));
  if (!current.every((byte,i) => byte === saved.digest[i])) throw new Error("口令不正确。");
}

export async function changeDemoCode(id, previous, code) {
  await verifyDemoCode(id, previous);
  if (code === null) return localStorage.removeItem(pinKey(id));
  if (!/^[0-9]{4,6}$/.test(code)) throw new Error("请输入 4 至 6 位数字口令。");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const digest = await derive(code, salt);
  localStorage.setItem(pinKey(id), JSON.stringify({salt:Array.from(salt),digest}));
}
