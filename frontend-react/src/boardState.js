import { getAccount } from "./accounts.js";
import { deliveryDeadline, normalizeDelivery } from "./insights.js";

// The simulation has one batch per sample company. Customer profiles can
// outlive a batch, but entries from August must not appear in other periods.
export const DEMO_MONTH = "2026-08";
export const validMonth = month => typeof month === "string" && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month);

const monthKey = "nexus:board:month";
export let month = DEMO_MONTH;
export function rememberMonth(value) {
  if (!validMonth(value) || month === value) return false;
  month = value;
  try { sessionStorage.setItem(monthKey, value); } catch {}
  return true;
}
try { rememberMonth(sessionStorage.getItem(monthKey)); } catch {}

const key = "nexus:client-profiles:v1";
const sequenceKey = "nexus:client-sequence:v1";
const normalized = name => name.normalize("NFKC").toUpperCase().replace(/\s/g, "");

// M codes exist only in the directory. Never seed them into the user's X
// records or Office.projects, even when publishing rules for these clients.
const directoryProfiles = Array.from({ length: 29 }, (_, index) => {
  const number = String(index + 4).padStart(2, "0");
  return { code: "M" + number, name: "模拟公司 " + number };
});

function storedProfiles() {
  try {
    const parsed = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(parsed)) return parsed.filter(item =>
      /^X\d+$/.test(item?.code) && typeof item.name === "string" && item.name.trim()
    );
  } catch {}
  return [];
}

export function readProfiles() {
  return [...directoryProfiles, ...storedProfiles()];
}

export function newProfile(name, projects, profiles, previous = 0) {
  name = String(name ?? "").trim();
  if (!name || name.length > 60) throw new Error("请填写 1 至 60 个字的公司名称");
  const existing = [...Object.values(projects), ...directoryProfiles, ...profiles];
  if (existing.some(row => [row.name, row.code].some(v => normalized(v) === normalized(name))))
    throw new Error("该公司已存在，请直接搜索或进入公司");
  const index = profiles.reduce((n, row) => Math.max(n, Number(row.code.slice(1))), previous) + 1;
  return { code: "X" + index, name };
}

export function addProfile(name, projects) {
  if (getAccount().id !== "sales") throw new Error("请由业务员创建公司");
  const profiles = storedProfiles();
  const item = newProfile(name, projects, profiles, Number(readObject(sequenceKey)) || 0);
  try {
    localStorage.setItem(sequenceKey, item.code.slice(1));
    localStorage.setItem(key, JSON.stringify([...profiles, item]));
  } catch {
    throw new Error("无法保存客户，请检查浏览器是否允许本地存储");
  }
  return item.code;
}

const setupKey = code => "nexus:setup:v1:" + code;
const draftKey = code => "nexus:rule-draft:v1:" + code;

function readObject(key) {
  try { return JSON.parse(localStorage.getItem(key)); }
  catch { return null; }
}

function checkProfile(code) {
  if (!readProfiles().some(item => item.code === code)) throw new Error("请选择独立客户档案");
}

export function storeSetup(code, details) {
  checkProfile(code);
  if (getAccount().id !== "sales") throw new Error("请由业务员保存公司资料");
  const previous = readObject(setupKey(code));
  if (details.version != null && details.version !== (previous?.revision || 0))
    throw new Error("公司资料已在另一页面更新，请刷新后重新核对");
  if (currentDraft(code, ruleVersions(code, false).length, previous?.revision)?.stage === "review")
    throw new Error("规则审核中，请等待审核经理处理");
  const count = Number(details.count);
  if (!Number.isSafeInteger(count) || count < 1) throw new Error("请填写有效的员工人数");
  const info = { count };
  for (const field of ["service","period","base","attendance","payDay","extras","summary"])
    info[field] = String(details[field] ?? "").trim();
  if (!info.service || !info.period || !info.base || !info.attendance)
    throw new Error("请补全服务类型、计薪周期、工资依据和考勤标准");
  info.attachments = Array.isArray(details.attachments) ? details.attachments.filter(v => typeof v === "string") : [];
  if (previous && Object.entries(info).every(([k,v]) => JSON.stringify(previous[k]) === JSON.stringify(v)))
    return previous;
  const at = Date.now();
  const setup = { ...info, updatedAt:at, revision:(previous?.revision || 0) + 1, events:[
    ...(previous?.events || []),
    { at, from:"小文", to:"阿岚", action:previous ? "更新公司资料" : "整理公司资料", result:info.summary || info.service + " · " + count + " 人" },
    { at, from:"阿岚", to:"小规", action:"转交资料，制定薪资规则" },
  ] };
  try { localStorage.setItem(setupKey(code), JSON.stringify(setup)); }
  catch { throw new Error("未能保存公司资料，请检查浏览器存储空间"); }
  return setup;
}

const rulesKey = code => "nexus:rules:v1:" + code;

export function ruleVersions(code, sample) {
  const initial = sample ? [{ version: 1, at: 0, summary: "", source: "内置规则", operator: "小规" }] : [];
  try {
    const saved = JSON.parse(localStorage.getItem(rulesKey(code)));
    if (Array.isArray(saved)) return [...initial, ...saved];
  } catch {}
  return initial;
}

function currentDraft(code, version, revision) {
  const draft = readObject(draftKey(code));
  return draft && draft.version === version && draft.revision === revision ? draft : null;
}

// Re-read the current revision and submission before every write. A second
// tab may have edited the inputs or reviewed the same draft in the meantime.
function ruleContext(code, expected) {
  const sample = ["A","B","C"].includes(code);
  if (!sample) checkProfile(code);
  const versions = ruleVersions(code, sample);
  const revision = sample ? undefined : readObject(setupKey(code))?.revision;
  const draft = currentDraft(code, versions.length, revision);
  if (!expected || expected.revision !== revision || expected.version !== versions.length || expected.draftAt !== draft?.at)
    throw new Error("公司资料或规则版本已更新，请重新核对条款");
  return { sample, versions, revision, draft };
}

function writeDraft(code, draft) {
  try { localStorage.setItem(draftKey(code), JSON.stringify(draft)); }
  catch { throw new Error("未能保存规则草稿，请检查浏览器存储空间"); }
  return draft;
}

export function storeDraft(code, summary, source, stage, expected) {
  const account = getAccount();
  if (account.id !== "sales") throw new Error("请由业务员提交规则");
  const { versions, revision, draft } = ruleContext(code, expected);
  if (draft?.stage === "review") throw new Error("规则已提交，请等待审核经理处理");
  if (!summary.trim()) throw new Error("请填写规则条款后保存");
  const at = Math.max(Date.now(), (draft?.at || 0) + 1);
  const submit = stage === "review";
  return writeDraft(code, {
    at, summary, source, stage:submit ? "review" : "edit", version:versions.length, revision,
    submittedBy:submit ? account.name : undefined, submittedAt:submit ? at : undefined,
    returns:draft?.returns || [],
  });
}

// A manager can only decide the exact submission visible in the review
// screen. The saved text and source always come from that submission.
export function reviewRules(code, expected, reason) {
  const account = getAccount();
  if (account.id !== "manager") throw new Error("请由审核经理处理");
  const { sample, versions, draft, revision } = ruleContext(code, expected);
  if (draft?.stage !== "review") throw new Error("暂无待审核的规则");
  const at = Math.max(Date.now(), draft.at + 1);
  const { summary, source, submittedBy, submittedAt } = draft;
  if (reason !== undefined) {
    reason = reason.trim();
    if (!reason) throw new Error("请填写退回原因");
    const response = {at, reviewer:account.name, reason};
    return writeDraft(code, { ...draft, ...response, stage:"returned",
      returns:[...(draft.returns || []), {...response, submittedAt, submittedBy}] });
  }
  const version = { version:versions.length + 1, at, summary:summary.trim(), source,
    operator:account.name, submittedBy, submittedAt, revision, returns:draft.returns || [] };
  try { localStorage.setItem(rulesKey(code), JSON.stringify([...versions.slice(sample ? 1 : 0), version])); }
  catch { throw new Error("未能保存规则，请检查浏览器存储空间"); }
  // A prior draft is also invalidated by its version if storage is read-only.
  try { localStorage.removeItem(draftKey(code)); } catch {}
  return version;
}

const draftLabels = {review:"规则待审核", returned:"规则已退回", edit:"规则草稿"};

const deliveryKey = (code, month) => "nexus:delivery:v1:" + code + ":" + month;

export function removeProfile(code) {
  if (getAccount().id !== "sales" || !/^X\d+$/.test(code))
    throw new Error("仅业务员可删除自己创建的客户");
  const profiles = storedProfiles();
  const client = profiles.find(item => item.code === code);
  if (!client) throw new Error("客户已删除，请刷新列表");
  try {
    // Preserve a high-water mark for customers created before sequences
    // were introduced. Old URLs and notifications must never be reused.
    const high = Math.max(Number(readObject(sequenceKey)) || 0, Number(code.slice(1)));
    localStorage.setItem(sequenceKey, String(high));
    localStorage.setItem(key, JSON.stringify(profiles.filter(item => item.code !== code)));
    for (const item of [setupKey(code), draftKey(code), rulesKey(code)]) localStorage.removeItem(item);
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const item = localStorage.key(i);
      if (item?.startsWith(deliveryKey(code, ""))) localStorage.removeItem(item);
    }
  } catch { throw new Error("无法删除客户，请检查浏览器存储权限"); }
  try {
    sessionStorage.removeItem("nexus:setup:draft:" + code);
    for (const suffix of ["", ":clients", ":payroll"]) {
      const id = "nexus:workbench:view" + suffix;
      const view = JSON.parse(sessionStorage.getItem(id));
      if (view?.selected?.includes(code))
        sessionStorage.setItem(id, JSON.stringify({...view, selected:view.selected.filter(c => c !== code)}));
    }
  } catch {}
  return client;
}

export function readDelivery(code, month) {
  try { return normalizeDelivery(JSON.parse(localStorage.getItem(deliveryKey(code, month)))); }
  catch { return normalizeDelivery(); }
}

export function saveDelivery(code, month, data) {
  if (/^X/.test(code)) checkProfile(code);
  if (!validMonth(month)) throw new Error("工资月份无效");
  const delivery = normalizeDelivery(data);
  try {
    localStorage.setItem(deliveryKey(code, month), JSON.stringify(delivery));
  } catch {
    throw new Error("未能保存交付设置，请检查浏览器存储空间");
  }
  return delivery;
}

const roles = ["小文", "小规", "小财", "小审"];
const stages = ["资料整理中", "规则核对中", "工资核算中", "结果复核中"];

function batchState(project) {
  const { role, status, waiting, done, started, dispatching, intakePaused, workPaused, held } = project;
  if (project.awaitingInput) return {
    state: "waiting", gate: "input", status: "待确认识别结果", owner: "小审", issue: "确认识别结果",
  };
  if (done && !project.archived) return {
    state: "waiting", gate: "review", status: "待确认归档", owner: "小审", issue: "确认核算结果并归档",
  };
  if (done) return { state: "done", status: "已归档", owner: "阿岚", action: "查看报告" };
  if (!started) return { state: "idle", status: "未开始", canStart: true };
  const owner = dispatching ? "阿岚" : roles[role];
  if (waiting || held || intakePaused || workPaused) {
    const paused = held || intakePaused || workPaused;
    return {
      state: "waiting", status: paused ? "已暂停" : "待确认", owner,
      issue: waiting ? project.finding?.heading || status : (status || stages[role]),
      action: paused ? "继续处理" : "处理问题",
    };
  }
  return { state: "running", status: dispatching ? "派单中" : stages[role], owner, action: "查看进度" };
}

const defaults = {
  setup: null, ruleDraft: null, count: 0, owner: "", issue: "", action: "进入公司", project: null, canStart: false,
};

export function boardRows(month, projects, profiles) {
  const samples = Object.values(projects).map(p => {
    const versions = ruleVersions(p.code, true);
    const ruleDraft = currentDraft(p.code, versions.length);
    const row = {
      ...defaults, code: p.code, name: p.name, configured: true,
      versions, ruleDraft, rule:draftLabels[ruleDraft?.stage] || "已发布",
    };
    if (month !== DEMO_MONTH)
      return { ...row, state: "idle", status: "未开始" };
    return { ...row, count: p.count, project: p, ...batchState(p) };
  });
  const clients = profiles.map(({ code, name }) => {
    const versions = ruleVersions(code, false);
    const setup = readObject(setupKey(code));
    const ruleDraft = currentDraft(code, versions.length, setup?.revision);
    const configured = !!setup && versions.at(-1)?.revision === setup.revision;
    const rule = ruleDraft ? draftLabels[ruleDraft.stage] :
      configured ? "已发布" : setup ? (versions.length ? "小规待复核" : "小规待制定") :
      versions.length ? "规则已发布" : "未配置";
    return {
      ...defaults, code, name, versions, setup, ruleDraft, configured, rule, count: setup?.count || 0,
      state:configured ? "idle" : "setup", status:configured ? "未开始" : setup ? rule : "待建档",
      owner:configured ? "" : setup ? "小规" : "小文",
    };
  });
  const created = clients.filter(row => row.code.startsWith("X")).reverse();
  const directory = clients.filter(row => !row.code.startsWith("X"));
  return [...created, ...samples, ...directory].map(row => {
    const delivery = readDelivery(row.code, month);
    return { ...row, month, delivery, ...deliveryDeadline({ ...row, delivery }) };
  });
}

// Check the live projects again at confirmation time. Repeated selections,
// already running projects and incomplete profiles never start a second job.
export function dispatchBatch(month, codes, office) {
  if (month !== DEMO_MONTH || !Array.isArray(codes)) return [];
  return [...new Set(codes)].filter(code => {
    if (!Object.hasOwn(office.projects, code) || office.projects[code].started) return false;
    return office.dispatch(code, "帮我算一下 " + office.projects[code].name + " 2026 年 8 月的工资");
  });
}
