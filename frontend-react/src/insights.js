// A company belongs to exactly one stage. Exception questions held for later
// remain visible in the task list but do not also count as waiting decisions.
export const workStages = [
  { id: "setup", label: "待配置", color: "#838778" },
  { id: "idle", label: "未开始", color: "#697066" },
  { id: "intake", label: "资料识别", color: "#a0af96" },
  { id: "running", label: "核算中", color: "#629172" },
  { id: "waiting", label: "待确认", color: "#d8eb91" },
  { id: "paused", label: "已暂停", color: "#b3b382" },
  { id: "done", label: "已归档", color: "#a5c78b" },
];

export function stageOf(row) {
  const p = row.project;
  if (row.state === "done" || p?.archived) return "done";
  if (row.state === "setup" || row.configured === false) return "setup";
  if (p?.held || p?.intakePaused || p?.workPaused) return "paused";
  if (row.gate || row.state === "waiting" || p?.waiting || p?.awaitingInput || p?.done) return "waiting";
  if (row.first?.state === "running") return row.owner === "小文" ? "intake" : "running";
  if (!p?.started) return "idle";
  return p.dispatching || p.role === 0 ? "intake" : "running";
}

export const needsDecision = row => stageOf(row) === "waiting";

// One client can have both a rule submission and a payroll batch. Keep the
// two actions separate while counting that client only once in the metrics.
export function tasksFor(row, account) {
  const manager = account.id === "manager";
  const tasks = [];
  if (row.first) {
    if (row.first.assignee === account.id) tasks.push({
      row, section:"payroll", owner:row.owner, issue:row.issue || row.status,
      action:row.first.stage === "review" ? "确认归档" : "核对资料", detail:row.status, decision:true
    });
  } else if (row.batchGate) {
    const {owner, title, message, action} = row.batchGate;
    if (owner === account.id && !manager && row.ruleDraft?.stage !== "returned")
      tasks.push({row,section:"payroll",owner:row.owner,issue:title,action,detail:message,decision:true});
  } else if (row.issue && !!row.project?.takenBy === manager) {
    const action = row.gate === "review" ? manager ? "交还业务员" : "复核与归档" : row.gate === "input" ? "核对资料" : row.action;
    tasks.push({ row, section:"payroll", owner:row.owner, issue:row.issue, action,
      detail:row.project?.summary, decision:needsDecision(row) });
  }
  const draft = row.ruleDraft;
  if (draft?.stage === (manager ? "review" : "returned")) {
    const action = !draft.approvedAt ? "审核规则" : draft.validation?.ok ? "发布规则" : "校验规则";
    tasks.push({ row, section:"rules", owner:"小规", decision:true,
      issue:manager ? "薪资规则待" + action.slice(0,2) : "薪资规则已退回",
      action:manager ? action : "修改规则", detail:draft.reason || draft.source });
  }
  return tasks;
}

const checkpoints = [
  ["input", "资料截止"],
  ["payroll", "算薪截止"],
  ["confirm", "客户确认"],
  ["pay", "发放"],
];

function day(date) {
  if (!/^(19\d\d|[2-9]\d{3})-\d\d-\d\d$/.test(date)) return NaN;
  const t = Date.parse(date + "T00:00:00Z");
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === date ? t / 86400000 : NaN;
}

export function normalizeDelivery(data) {
  const owner = String(data?.owner ?? "").trim();
  if (owner.length > 40) throw new Error("负责人姓名不能超过 40 个字");
  const delivery = { owner };
  let previous;
  for (const [key, label] of checkpoints) {
    const value = String(data?.[key] ?? "").trim();
    if (value) {
      if (!Number.isFinite(day(value))) throw new Error("请检查" + label + "日期");
      if (previous && value < previous.value) throw new Error(label + "日期不能早于" + previous.label);
      previous = { value, label };
    }
    delivery[key] = value;
  }
  return delivery;
}

export function deliveryDeadline(row) {
  const p = row.project;
  // Archiving closes the simulated batch. It provides no evidence of payment.
  if (stageOf(row) !== "done") {
    for (const [key, label] of checkpoints) {
      if (key === "input" && (p?.inputConfirmed || p?.done)) continue;
      if (key === "payroll" && p?.done) continue;
      if (row.delivery?.[key]) return { dueLabel: label, dueDate: row.delivery[key] };
    }
  }
  return { dueLabel: "", dueDate: "" };
}

// Compare local calendar days, avoiding a one-day shift across time zones.
export function dueState(row, today = new Date()) {
  if (stageOf(row) === "done" || !row.dueDate) return null;
  const now = typeof today === "string" ? day(today) :
    Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) / 86400000;
  const delta = day(row.dueDate) - now;
  if (!Number.isFinite(delta)) return null;
  return delta < 0 ? "overdue" : delta <= 3 ? "soon" : "normal";
}

const team = [
  { role: 4, name: "阿岚", metric: "接单", unit: "家" },
  { role: 0, name: "小文", metric: "整理资料", unit: "家" },
  { role: 1, name: "小规", metric: "核对规则", unit: "家" },
  { role: 2, name: "小财", metric: "试算", unit: "人" },
  { role: 3, name: "小审", metric: "复核", unit: "人" },
];

function completed(role, log, project) {
  const sent = type => log.some(e => e.type === type && !e.to);
  const handedOff = key => log.some(e => e.type === "交接" && e.to === "阿岚" && (!key || e.key === key));
  switch (role) {
    case 4: return log.some(e => e.type === "委托" && e.to === "阿岚");
    case 0: return sent("整理") && handedOff("attendance");
    case 1: return sent("规则");
    case 2: return sent("试算") && handedOff();
    case 3: return project.done && sent("复核") && handedOff("review");
  }
}

// One batch per company and payroll month. Journal timestamps describe when
// the operator worked, not the payroll month. Retries never add another batch.
export function achievements(rows, month) {
  const batches = new Map();
  for (const row of rows) {
    if (row.month === month && row.project?.started && row.project.journal?.length)
      batches.set(row.code, row);
  }
  return team.map(person => {
    const tasks = [];
    let count = 0;
    for (const row of batches.values()) {
      const entries = row.project.journal.filter(e => e.from === person.name || e.to === person.name);
      if (!entries.length) continue;
      const done = completed(person.role, entries, row.project);
      const amount = done ? (person.unit === "人" ? row.count : 1) : 0;
      count += amount;
      tasks.push({ row, entries, done, amount });
    }
    tasks.sort((a, b) => b.entries.at(-1).at - a.entries.at(-1).at);
    return { ...person, tasks, count };
  });
}
