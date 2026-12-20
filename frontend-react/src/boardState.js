import { sharedStore, tabStore } from "./dataStore.js";
import { dataset } from "./localData.js";
import { requireConfirmed, ruleContent, ruleItems, validateRulePlan } from "./ruleEngine.js";
import { getAccount } from "./accounts.js";
import { deliveryDeadline, normalizeDelivery } from "./insights.js";

import { readA } from "./aPayroll.js";

// September is an independent A sample. Other clients remain August-only.
export const DEMO_MONTH = dataset.month;
export const validMonth = month => typeof month === "string" && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month);

const monthKey = "nexus:board:month";
export let month = DEMO_MONTH;
export function rememberMonth(value) {
  if (!validMonth(value) || month === value) return false;
  month = value;
  try { tabStore.setItem(monthKey, value); } catch {}
  globalThis.window?.dispatchEvent?.(new Event("office:month"));
  return true;
}
try { rememberMonth(tabStore.getItem(monthKey)); } catch {}

const key = "nexus:client-profiles:v1";
const sequenceKey = "nexus:client-sequence:v1";
const normalized = name => name.normalize("NFKC").toUpperCase().replace(/\s/g, "");

// M codes exist only in the directory. Never seed them into the user's X
// records or Office.projects, even when publishing rules for these clients.
const directoryProfiles = dataset.directory;

function storedProfiles() {
  try {
    const parsed = JSON.parse(sharedStore.getItem(key));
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
    sharedStore.setItem(sequenceKey, item.code.slice(1));
    sharedStore.setItem(key, JSON.stringify([...profiles, item]));
  } catch {
    throw new Error("无法保存客户，请检查浏览器是否允许本地存储");
  }
  return item.code;
}

const setupKey = code => "nexus:setup:v1:" + code;
const draftKey = code => "nexus:rule-draft:v1:" + code;

function readObject(key) {
  try { return JSON.parse(sharedStore.getItem(key)); }
  catch { return null; }
}

const inactiveKey = code => "nexus:inactive:v1:" + code;
export function isInactive(code) {
  return !!readObject(inactiveKey(code));
}
function activeClient(code) {
  if (isInactive(code)) throw new Error("客户已停用，仅可查阅历史记录。");
}
export function clientHistory(code) {
  const records = [];
  const prefix = "nexus:first:v1:" + code + ":";
  for (let i=0; i<sharedStore.length; i++) {
    const name = sharedStore.key(i);
    if (name?.startsWith(prefix)) records.push({month:name.slice(prefix.length),archived:readObject(name)?.stage === "archived"});
  }
  if (["A","B","C"].includes(code)) {
    const project = readObject("nexus:office:2026-08:dispatch-v2")?.projects?.[code];
    const september = code === "A" && readObject("nexus:office:2026-09:dispatch-v2");
    for (const [month,batch] of [[DEMO_MONTH,project],["2026-09",september]]) {
      if (batch?.started || batch?.awaitingSource || batch?.archived)
        records.push({month,archived:!!batch.archived});
    }
  }
  return records.sort((a,b)=>b.month.localeCompare(a.month));
}
function canRetire(code) {
  activeClient(code);
  if (readObject(draftKey(code))?.stage === "review") throw new Error("规则审核中，请等待审核经理处理");
  const records = clientHistory(code);
  if (records.some(item=>!item.archived)) throw new Error("仍有在办事项，请先处理");
  return records;
}
export function disableProfile(code) {
  const actor = getAccount();
  if (actor.id !== "sales") throw new Error("请由业务员操作");
  if (!["A","B","C"].includes(code)) checkProfile(code);
  canRetire(code);
  sharedStore.setItem(inactiveKey(code),JSON.stringify({at:Date.now(),by:actor.name}));
}
function checkProfile(code) {
  activeClient(code);
  if (!readProfiles().some(item => item.code === code)) throw new Error("请选择独立客户档案");
}

export function storeSetup(code, details) {
  checkProfile(code);
  if (getAccount().id !== "sales") throw new Error("请由业务员保存公司资料");
  const previous = readObject(setupKey(code));
  if (details.version != null && details.version !== (previous?.revision || 0))
    throw new Error("公司资料已在另一页面更新，请刷新后重新核对");
  const version=ruleVersions(code,false).length;
  const existing=currentDraft(code,version,previous?.revision);
  if(details.expectedVersion!=null && (version!==details.expectedVersion || existing?.at!==details.expectedDraftAt))
    throw new Error("规则已更新，请重新打开该公司核对。");
  if (existing?.stage === "review")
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
  try { sharedStore.setItem(setupKey(code), JSON.stringify(setup)); }
  catch { throw new Error("未能保存公司资料，请检查浏览器存储空间"); }
  return setup;
}

const rulesKey = code => "nexus:rules:v1:" + code;

// Runtime injects the same document snapshot used by the rule editor, without
// pulling the DOM, payroll records or office router into the storage module.
const originals = new Map();
export function registerRuleSource(code, document) {
  if (!originals.has(code)) originals.set(code, document.rows.map(row => row.join("　")).join("\n"));
}

export function ruleVersions(code, sample) {
  const initial = sample ? [{ version: 1, at: 0, summary: originals.get(code) || "", source: "初始规则", operator: "小规" }] : [];
  try {
    const saved = JSON.parse(sharedStore.getItem(rulesKey(code)));
    if (Array.isArray(saved)) return [...initial, ...saved];
  } catch {}
  return initial;
}

function currentDraft(code, version, revision) {
  const draft = readObject(draftKey(code));
  return draft && draft.version === version && draft.revision === revision ? draft : null;
}

// A pending notice names one submission. Another tab can return, replace or
// publish it while the notification dialog is still visible.
export function isCurrentRuleNotice(code, focus) {
  const sample = ["A","B","C"].includes(code);
  if (!sample && !readProfiles().some(item => item.code === code)) return false;
  const versions = ruleVersions(code, sample);
  if (focus.version) return versions.some(v => v.version === focus.version);
  const revision = sample ? undefined : readObject(setupKey(code))?.revision;
  const draft = currentDraft(code, versions.length, revision);
  return !!draft && !isInactive(code) && draft.stage === focus.stage &&
    (focus.draftAt == null || draft.at === focus.draftAt) &&
    draft.submittedAt === focus.submittedAt && draft.version === focus.baseVersion;
}

// Re-read the current revision and submission before every write. A second
// tab may have edited the inputs or reviewed the same draft in the meantime.
function ruleContext(code, expected) {
  activeClient(code);
  const sample = ["A","B","C"].includes(code);
  if (!sample) checkProfile(code);
  const versions = ruleVersions(code, sample);
  const revision = sample ? undefined : readObject(setupKey(code))?.revision;
  const draft = currentDraft(code, versions.length, revision);
  if (!expected || expected.revision !== revision || expected.version !== versions.length || expected.draftAt !== draft?.at)
    throw new Error("公司资料或规则版本已更新，请重新核对条款");
  if (sample && !originals.has(code)) throw new Error("原始规则未加载，请刷新后再核对");
  return { sample, versions, revision, draft };
}

function writeDraft(code, draft) {
  try { sharedStore.setItem(draftKey(code), JSON.stringify(draft)); }
  catch { throw new Error("未能保存规则草稿，请检查浏览器存储空间"); }
  return draft;
}

const tick = draft => Math.max(Date.now(), (draft?.at || 0) + 1);

export function storeDraft(code, summary, source, stage, expected, details = {}) {
  const account = getAccount();
  if (account.id !== "sales") throw new Error("请由业务员提交规则");
  const { versions, revision, draft } = ruleContext(code, expected);
  if (draft?.stage === "review") throw new Error("规则已提交，请等待审核经理处理");
  if (!summary.trim()) throw new Error("请填写规则条款后保存");
  const content = ruleContent(summary, source, {...draft, ...details});
  if (content.expectedAmount !== null && !Number.isFinite(content.expectedAmount))
    throw new Error("请填写有效的预期试算金额");
  const same = draft?.stage === "edit" && draft.items && JSON.stringify(ruleContent(draft.summary,draft.source,draft)) === JSON.stringify(content);
  const at = tick(draft);
  const submit = stage === "review";
  const next = {
    ...content, at, stage:submit ? "review" : "edit", version:versions.length, revision,
    draftedAt:same ? draft.draftedAt || draft.at : at, author:account.name,
    checking:submit || (details.checking ?? draft?.checking ?? false),
    items:same ? draft.items : ruleItems(content.summary, content.source, versions.at(-1)),
    validation:same ? draft.validation : undefined,
    submittedBy:submit ? account.name : undefined, submittedAt:submit ? at : undefined,
    returns:draft?.returns || [],
  };
  if (submit) requireConfirmed(next, versions.at(-1));
  return writeDraft(code, next);
}

export function checkRule(code, expected, id, status, comment = "") {
  const account = getAccount();
  if (account.id !== "sales") throw new Error("请由业务员核对规则");
  const {draft} = ruleContext(code, expected);
  const item = draft?.items?.find(line => line.id === id);
  if (!item || draft.stage !== "edit") throw new Error("请先保存当前可编辑的规则版本");
  if (!["pending","disputed","confirmed"].includes(status)) throw new Error("请选择核对结果");
  comment = comment.trim();
  if (status === "disputed" && !comment) throw new Error("请填写待核实的问题");
  if (status === "confirmed" && item.issue && !comment) throw new Error("请记录疑问的核实答复再确认");
  const at = tick(draft);
  const review = { by:account.name, at, status, issue:status === "disputed" ? comment : item.issue,
    resolution:status === "confirmed" ? comment : "" };
  Object.assign(item, review);
  item.history.push(review);
  return writeDraft(code, {...draft, at, checking:true});
}

export function runRuleValidation(code, expected) {
  const account = getAccount();
  const {draft, versions} = ruleContext(code, expected);
  if (!draft?.items || draft.stage === "returned") throw new Error("请先保存当前规则并重新核对");
  if (account.id !== (draft.stage === "review" ? "manager" : "sales"))
    throw new Error("请由当前经办人执行校验");
  const at = tick(draft);
  const validation = {...validateRulePlan(code,draft,versions.at(-1)), at, by:account.name};
  return writeDraft(code, {...draft, at, validation});
}

function managerReview(code, expected) {
  const account = getAccount();
  if (account.id !== "manager") throw new Error("请由审核经理处理");
  const context = ruleContext(code, expected);
  if (context.draft?.stage !== "review") throw new Error("暂无待审核的规则");
  if (context.draft.submittedBy === account.name) throw new Error("提交人不能审核自己的规则");
  return {...context, account};
}

export function reviewRules(code, expected, reason) {
  const { draft, versions, account } = managerReview(code, expected);
  const at = tick(draft);
  if (reason !== undefined) {
    reason = reason.trim();
    if (!reason) throw new Error("请填写退回原因");
    const response = {at, reviewer:account.name, reason};
    // Preserve the complete submitted edition, including its scope and evidence.
    // Exclude the nested return history so repeated reviews grow linearly.
    const {returns:history = [], ...submission} = draft;
    return writeDraft(code, { ...draft, ...response, stage:"returned", checking:false,
      approvedAt:undefined, approvedBy:undefined, validation:undefined,
      returns:[...history, {...submission, ...response}] });
  }
  requireConfirmed(draft, versions.at(-1));
  if (draft.approvedAt) throw new Error("本版已批准，请继续校验与发布");
  return writeDraft(code, {...draft, at, approvedAt:at, approvedBy:account.name});
}

// A single manager decision validates the current full draft and publishes
// only after the checks pass. Never persist approval of a failed revision.
export function releaseRules(code, expected) {
  const {draft, versions, account, sample} = managerReview(code,expected);
  requireConfirmed(draft,versions.at(-1));
  const at = tick(draft);
  const validation = {...validateRulePlan(code,draft,versions.at(-1)),at,by:account.name};
  if (!validation.ok) {
    writeDraft(code,{...draft,at,validation,approvedAt:undefined,approvedBy:undefined});
    throw new Error("公式校验未通过，请退回小规修改。");
  }
  const approved = {...draft, validation, at, approvedAt:at, approvedBy:account.name};
  if (code === "C" && draft.source === batchSource && !validSickRule(approved))
    throw new Error("请确认本版适用 8 月全员并已校验病假扣款");
  return saveVersion(code, approved, sample, versions, account);
}

export function publishRules(code, expected) {
  const {sample, versions, draft, account} = managerReview(code, expected);
  const prior = versions.at(-1);
  requireConfirmed(draft, prior);
  if (!draft.approvedAt || draft.approvedBy !== account.name || draft.approvedAt <= draft.submittedAt)
    throw new Error("请先由审核经理批准当前版本");
  const result = validateRulePlan(code, draft, prior);
  if (!draft.validation?.ok || !result.ok || JSON.stringify(result.checks) !== JSON.stringify(draft.validation.checks))
    throw new Error("请先完成当前版本的计算校验，校验不通过请退回修改");
  return saveVersion(code, draft, sample, versions, account);
}

function saveVersion(code, draft, sample, versions, account) {
  const {stage, checking, ...record} = draft;
  const version = { ...record, version:versions.length + 1, at:tick(draft), operator:account.name };
  try { sharedStore.setItem(rulesKey(code), JSON.stringify([...versions.slice(sample ? 1 : 0), version])); }
  catch { throw new Error("未能保存规则，请检查浏览器存储空间"); }
  try { sharedStore.removeItem(draftKey(code)); } catch {}
  return version;
}

function draftLabel(draft) {
  if (draft?.approvedAt) return draft.validation?.ok ? "规则待发布" : "规则待校验";
  if (draft?.stage === "review") return "规则待审核";
  if (draft?.stage === "returned") return "规则已退回";
  if (draft) return draft.checking ? "规则待核对" : "规则草稿";
}

const deliveryKey = (code, month) => "nexus:delivery:v1:" + code + ":" + month;

export function removeProfile(code) {
  if (getAccount().id !== "sales" || !/^X\d+$/.test(code))
    throw new Error("仅业务员可删除自己创建的客户");
  const profiles = storedProfiles();
  const client = profiles.find(item => item.code === code);
  if (!client) throw new Error("客户已删除，请刷新列表");
  if (canRetire(code).length) throw new Error("已有核算记录，只能停用。");
  try {
    // Preserve a high-water mark for customers created before sequences
    // were introduced. Old URLs and notifications must never be reused.
    const high = Math.max(Number(readObject(sequenceKey)) || 0, Number(code.slice(1)));
    sharedStore.setItem(sequenceKey, String(high));
    sharedStore.setItem(key, JSON.stringify(profiles.filter(item => item.code !== code)));
    for (const item of [setupKey(code), draftKey(code), rulesKey(code)]) sharedStore.removeItem(item);
    for (let i = sharedStore.length - 1; i >= 0; i--) {
      const item = sharedStore.key(i);
      if (item?.startsWith(deliveryKey(code, "")) || item?.startsWith("nexus:first:v1:" + code + ":")) sharedStore.removeItem(item);
    }
  } catch { throw new Error("无法删除客户，请检查浏览器存储权限"); }
  try {
    tabStore.removeItem("nexus:setup:draft:" + code);
    for(let i=tabStore.length-1;i>=0;i--) {
      const id=tabStore.key(i);
      if(id?.startsWith("nexus:conversation:v1:rules:") && id.split(":")[5]===code) tabStore.removeItem(id);
    }
    for (const suffix of ["", ":clients", ":payroll"]) {
      const id = "nexus:workbench:view" + suffix;
      const view = JSON.parse(tabStore.getItem(id));
      if (view?.selected?.includes(code))
        tabStore.setItem(id, JSON.stringify({...view, selected:view.selected.filter(c => c !== code)}));
    }
  } catch {}
  return client;
}

export function readDelivery(code, month) {
  try { return normalizeDelivery(JSON.parse(sharedStore.getItem(deliveryKey(code, month)))); }
  catch { return normalizeDelivery(); }
}

export function saveDelivery(code, month, data) {
  activeClient(code);
  if (/^X/.test(code)) checkProfile(code);
  if (!validMonth(month)) throw new Error("工资月份无效");
  const delivery = normalizeDelivery(data);
  try {
    sharedStore.setItem(deliveryKey(code, month), JSON.stringify(delivery));
  } catch {
    throw new Error("未能保存交付设置，请检查浏览器存储空间");
  }
  return delivery;
}

const roles = ["小文", "小规", "小财", "小审"];
const stages = ["资料整理中", "规则核对中", "工资核算中", "结果复核中"];

const inPeriod = (p, period) => p && (p.period || DEMO_MONTH) === period &&
  (period === DEMO_MONTH || (p.code === "A" && period === "2026-09"));

function batchState(project) {
  if (project.awaitingSource) return {state:"waiting", status:"待选择资料", owner:"小文", action:"继续选择", issue:"待选择资料"};
  const { role, status, waiting, done, started, dispatching, intakePaused, workPaused, held } = project;
  if (project.prechecking) return {state:"running", status:"算前核实中", owner:"小审", action:"查看进度"};
  if (project.awaitingInput) return {
    state: "waiting", gate: "input", status: "待确认识别结果", owner: "小审", issue: "确认识别结果",
  };
  if (done && !project.archived) return {
    state: "waiting", gate: "review", status: project.takenBy ? "待交还业务员" : "待确认归档",
    owner: project.takenBy ? "审核经理" : "业务员", issue: project.takenBy ? "交还业务员" : "确认核算结果并归档",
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
      versions, ruleDraft, rule:draftLabel(ruleDraft) || "已发布",
    };
    if (!inPeriod(p, month)) return { ...row, state: "idle", status: "未开始" };
    if (p.code === "A") {
      row.payroll = readA(month);
      if (row.payroll.blocker) row.rule = "规则待核实";
    }
    const result = { ...row, count:p.count, project:p, ...batchState(p) };
    const gate = batchGate(result);
    if (gate) {
      Object.assign(result, {batchGate:gate, issue:gate.title, status:gate.title, action:gate.action,
        owner:gate.kind === "rule" ? "小规" : "小文"});
      if (gate.kind === "rule") result.rule = gate.title;
    }
    return result;
  });
  const clients = profiles.map(({ code, name }) => {
    const versions = ruleVersions(code, false);
    const setup = readObject(setupKey(code));
    const ruleDraft = currentDraft(code, versions.length, setup?.revision);
    const configured = !!setup && versions.at(-1)?.revision === setup.revision;
    const rule = ruleDraft ? draftLabel(ruleDraft) :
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
  if (!Array.isArray(codes)) return [];
  return [...new Set(codes)].filter(code => {
    const p = office.projects[code];
    if (isInactive(code) || !Object.hasOwn(office.projects, code) || !inPeriod(p, month) || p.started) return false;
    return office.dispatch(code, "帮我算一下 " + p.name + " 2026 年 " + Number(month.slice(5)) + " 月的工资");
  });
}

// The multi-company exercise is opt-in. Starting a single company, or
// inspecting an existing project, never creates a second assignment.
export function startGroup(month, codes, office) {
  if (getAccount().id !== "sales") return [];
  const started = dispatchBatch(month, codes, office);
  if (month === DEMO_MONTH && started.length > 1) {
    const groupId = month + "-" + Date.now();
    for (const code of started) office.save(code, {groupId, groupCodes:started});
  }
  return started;
}

const sickClause = "第 2 条　病假扣款　病假天数 × 日工资 × 20%。";
export const batchSource = "C 单位算薪规则 · 第 2 条及客户回函";
export function batchClauses(row) {
  const previous = row.versions.at(-1).summary.split("\n");
  return previous.map(line => line.includes("　病假扣款　") ? sickClause : line);
}

export function validSickRule(version) {
  return !!version?.approvedAt && version.validation?.ok && version.effectiveDate === "2026-08-01" &&
    version.scope === "C 公司 8 月全员（22 人）" && version.evidence?.some(v => v.trim()) &&
    version.summary.split("\n").filter(line => line.includes("病假")).join("\n") === sickClause &&
    version.validation.checks.some(check => check.label.startsWith("病假扣款") && check.ok && check.actual === 60);
}

// The source checks depend on the company's current material and rule version.
// groupId controls queue membership and playback speed only.
export function batchGate({project:p, versions, ruleDraft:draft}) {
  if (!p?.awaitingInput) return null;
  if (p.code === "B" && !p.onsiteSupplied) return {
    kind:"onsite", stage:"supply", owner:"sales", title:"7 人缺驻场考勤", action:"补交 7 人考勤",
    message:"小文已核对原表 252 人。另 7 人缺少驻场出勤记录，请补交考勤并核实本月延付。",
  };
  if (p.code !== "C" || validSickRule(versions.at(-1))) return null;
  const gate = {kind:"rule", title:"病假规则冲突", owner:"sales"};
  if (draft?.stage === "review" && draft.source === batchSource) {
    const phase = !draft.approvedAt ? "approve" : draft.validation?.ok ? "publish" : "validate";
    const [title, action, message] = {
      approve:["病假规则待审核", "批准并发布", "小规已按客户回函修订第 2 条，请审核整版规则。"],
      validate:["病假规则待校验", "校验公式", "经理已批准修订，请核对两天病假的扣款金额。"],
      publish:["病假规则待发布", "发布规则", "病假扣款试算通过，发布后才能继续 8 月核算。"],
    }[phase];
    return {...gate, owner:"manager", stage:phase, title, action, message};
  }
  const disputed = versions.at(-1).summary.split("\n").filter(line => line.includes("病假"));
  if ((draft && (draft.stage !== "returned" || draft.source !== batchSource)) ||
      disputed.length !== 1 || !disputed[0].includes("　病假扣款　")) return {
    ...gate, owner:draft?.stage === "review" ? "manager" : "sales", stage:"existing", action:"查看当前规则",
    message:"当前版本或草稿与本次修订不一致。请先与小规核对原有条款，8 月核算暂缓。",
  };
  return {...gate, stage:"submit", action:"确认整版并提交审核",
    message:draft?.reason ? "经理已退回，请核实后再提交。" + draft.reason :
      "小规发现第 2 条的病假扣款引用了事假天数。请核对客户回函，确认适用规则后再核算 22 人的工资。",
  };
}

// Check current storage even when the action originated outside the board.
export function gateForProject(p) {
  if (!p?.awaitingInput || !["B", "C"].includes(p.code)) return null;
  const versions = ruleVersions(p.code, true);
  return batchGate({project:p, versions, ruleDraft:currentDraft(p.code, versions.length)});
}
