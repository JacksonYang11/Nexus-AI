import { sharedStore } from "./dataStore.js";
import { calculateRule, nightRate, selectRuleVersion } from "./ruleEngine.js";
import { boardRows, isInactive, readProfiles } from "./boardState.js";
import { getAccount } from "./accounts.js";

const key = ({code,month = ""}) => "nexus:first:v1:" + code + ":" + month;
const text = value => String(value ?? "").trim();
const normalized = value => text(value).normalize("NFKC").replace(/\s/g,"").replace(/。$/,"");
const periods = {
  月薪:"月薪标准×实际出勤天数÷应出勤天数",
  日薪:"日薪标准×已确认的出勤天数",
  时薪:"时薪标准×已确认的工时",
};
const stages = {
  idle:["未开始","idle","小文",null],
  check:["资料识别待确认","waiting","小文","sales"],
  audit:["算前核对","running","小审",null],
  trial:["逐人试算","running","小财",null],
  review:["待确认归档","waiting","业务员","sales"],
  archived:["已归档","done","小审",null],
};

// This importer handles one whole period and the standard company template.
// Never treat free-form instructions or a trial formula as executable pay rules.
export function firstPlan({month,setup,versions = []}) {
  if (!setup || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return {error:"请先建档并选择工资月份。"};
  const start = month + "-01";
  const version = selectRuleVersion(versions, start, v => !!v.effectiveDate);
  if (versions.some(v => !v.stage && v.effectiveDate?.startsWith(month) && v.effectiveDate > start))
    return {error:"本月有规则在月中生效，需分段核算。请选择整月适用同一版本的月份。"};
  if (!version || version.revision !== setup.revision)
    return {error:"当月没有与公司档案相符的生效规则。请核对生效日和资料版本。"};
  const {period,count} = setup;
  if (!Number.isInteger(count) || count < 1 || count > 500) return {error:"本地试算支持 1 至 500 人。"};
  if (![setup.service + "全体员工","全体员工","全员","全部员工"].includes(version.scope))
    return {error:"本版只适用于部分员工，请先核实适用人员。当前仅支持全员试算。"};
  const lines = version.summary.split(/\r?\n/).map(normalized).filter(Boolean);
  const basis = "出勤折算" + periods[period];
  if (!periods[period] || lines.filter(line => line === basis).length !== 1 || version.formula)
    return {error:"仅支持按公司标准模板折算月薪、日薪或时薪。请核对出勤折算公式。"};
  const fixed = [
    "服务范围" + setup.service + "，登记 " + count + " 人，按" + period + "计薪。",
    "工资标准" + setup.base, "考勤标准" + setup.attendance,
    "发薪安排" + setup.payDay, "异常处理缺少工资标准或考勤依据时暂停，交由经办人核对。",
    basis, "补贴与扣减无",
  ].map(normalized);
  let rate = 0;
  for (const line of lines) {
    if (fixed.includes(line)) continue;
    const amount = nightRate(line);
    if (rate || !amount || !/^(?:补贴与扣减)?(?:每(?:次|个)?夜班(?:补贴|补助)?|夜班(?:补贴|补助)(?:单价)?(?:为|改为|:|=)?|夜班(?:次)?数[×*])\d+(?:\.\d{1,2})?元$/.test(line))
      return {error:"暂不能自动计算「" + line + "」。请核实条款，当前仅支持标准出勤折算和单一夜班补贴。"};
    rate = amount;
  }
  if (rate > 1000000) return {error:"夜班单价超出本地试算范围，请核对规则。"};
  const baseText = normalized(setup.base);
  const fixedBase = Number(baseText.match(/^(?:(?:按|固定|岗位|基本|标准|工资|月薪|日薪|时薪|每月|每日|每天|每小时|为|:)*)(\d+(?:\.\d{1,2})?)(?:元)?(?:\/(?:月|日|天|小时))?$/)?.[1]);
  if (/\d|[×+*÷%]|另加|加班|绩效/.test(baseText) && (!fixedBase || fixedBase > 1000000))
    return {error:"请先核对计薪基数。当前支持按员工工资标准取值，或使用单一固定金额。"};
  const due = period === "月薪" && normalized(setup.attendance).match(/(?:计薪|应出勤|每月|月出勤)(\d+(?:\.\d{1,2})?)天/);
  const fixedDue = due ? Number(due[1]) : null;
  if (due && (!fixedDue || fixedDue > 31)) return {error:"请核对规则中的应出勤天数。"};
  const fields = [
    ["month","工资月份"],["id","工号"],["job","岗位"],["base",period + "标准"],
    ...(period === "月薪" ? [["due","应出勤天数"]] : []),
    ["actual",period === "时薪" ? "工时" : "实际出勤天数"],
    ...(rate ? [["nights","夜班数"]] : []),
  ];
  return {period, count, fields, rate, fixedBase:fixedBase || null, fixedDue, version:version.version, revision:setup.revision, scope:version.scope,
    basis:periods[period], effectiveDate:version.effectiveDate, month, source:version.source,
    summary:version.summary, materials:version.materials || []};
}

export function hasRoster({roster},plan) {
  return Array.isArray(roster) && roster.length === plan.count &&
    new Set(roster.map(r => text(r.id))).size === plan.count &&
    roster.every(r => text(r.id) && text(r.job) && /^\d+(?:\.\d{1,2})?$/.test(text(r.base)) && +r.base > 0);
}

export function firstSample(row,plan) {
  const people = hasRoster(row,plan) ? row.roster : [];
  const base = {月薪:4500,日薪:200,时薪:25}[plan.period];
  const due = plan.fixedDue || 22;
  return Array.from({length:plan.count},(_,i) => ({
    month:row.month, id:text(people[i]?.id) || row.code + "-" + String(i+1).padStart(3,"0"),
    job:text(people[i]?.job) || ["操作员","仓管员","质检员"][i%3],
    base:text(people[i]?.base) || String(plan.fixedBase || base + (i%3)*base/10),
    due:String(due), actual:String(Math.max(0,due-i%4)*(plan.period === "时薪" ? 8 : 1)),
    nights:String(Math.min(4-i%4, Math.max(0,Math.floor(due)-i%4))),
  }));
}

export function parseFirstSheet([head = [], ...rows],plan) {
  const labels = head.map(text);
  const indexes = plan.fields.map(([field,label]) => {
    const index = labels.indexOf(label);
    if (index < 0 || labels.lastIndexOf(label) !== index) throw new Error("首行应有且仅有一列「" + label + "」。请使用当月模板。");
    return [field,index];
  });
  if (rows.length !== plan.count) throw new Error("档案登记 " + plan.count + " 人，表中有 " + rows.length + " 行，请核对人数。");
  return rows.map(row => Object.fromEntries(indexes.map(([field,i]) => [field,text(row[i])])));
}

export function firstErrors(rows,plan) {
  const ids = new Set(), duplicates = new Set();
  for (const row of rows) {
    if (ids.has(row.id)) duplicates.add(row.id);
    ids.add(row.id);
  }
  const days = new Date(Date.parse(plan.month + "-01") + 31*86400000);
  days.setUTCDate(0);
  const max = days.getUTCDate();
  return rows.map(row => {
    const errors = {};
    if (row.month !== plan.month) errors.month = "应为 " + plan.month;
    if (!row.id || row.id.length > 36) errors.id = "请填写有效工号";
    else if (duplicates.has(row.id)) errors.id = "工号重复";
    if (!row.job || row.job.length > 48) errors.job = "请核对岗位";
    function number(field, min, limit, whole = false) {
      if (!(whole ? /^\d+$/ : /^\d+(?:\.\d{1,2})?$/).test(row[field]) || +row[field] < min || +row[field] > limit)
        errors[field] = min + " 至 " + limit + (whole ? " 的整数" : "，最多两位小数");
    }
    number("base",0.01,1000000);
    if (plan.period === "月薪") number("due",0.01,max);
    number("actual",0,plan.period === "时薪" ? 24*max : plan.period === "月薪" && !errors.due ? +row.due : max);
    if (plan.fixedBase && +row.base !== plan.fixedBase) errors.base = "规则要求 " + plan.fixedBase + " 元";
    if (plan.fixedDue && +row.due !== plan.fixedDue) errors.due = "规则要求 " + plan.fixedDue + " 天";
    if (plan.rate) number("nights",0,plan.period === "时薪" ? max : Math.floor(+row.actual) || 0,true);
    return errors;
  });
}

export function firstTrial(rows,plan) {
  if (rows.length !== plan.count || firstErrors(rows,plan).some(e => Object.keys(e).length))
    throw new Error("请先更正标红字段。");
  return rows.map(row => {
    const expression = row.base + " × " + row.actual + (plan.period === "月薪" ? " ÷ " + row.due : "");
    const wages = calculateRule(expression);
    const bonus = plan.rate ? calculateRule(row.nights + " × " + plan.rate) : 0;
    return {expression,wages,bonus,amount:calculateRule(wages + " + " + bonus)};
  });
}

export function readFirst(row) {
  try { return JSON.parse(sharedStore.getItem(key(row))); } catch { return null; }
}

// A confirmed job belongs to its company/month, not the mounted page.
// Browsing a task (including after reload) never starts a job.
const schedules = new Map();
function stop(key) {
  const job = schedules.get(key);
  if (!job) return;
  clearTimeout(job.timer);
  schedules.delete(key);
}
const updateBoard = () => globalThis.window?.dispatchEvent?.(new Event("office:board"));
globalThis.window?.addEventListener?.("nexus:account",()=>{
  for (const id of schedules.keys()) stop(id);
});

export function continueFirst(row, expected) {
  const id = key(row);
  const data = readFirst(row);
  if (getAccount().id!=="sales" || !data || data.at!==expected || data.reason ||
      !["audit","trial"].includes(data.stage) || firstStatus(row)?.stale || isInactive(row.code))
    throw new Error("请重新核对办理账号和当期资料。");
  stop(id);
  const job = {at:expected};
  schedules.set(id,job);
  function advance() {
    if (schedules.get(id)!==job) return;
    try {
      const profile = readProfiles().find(p=>p.code===row.code);
      if (!profile) return stop(id);
      const [current] = boardRows(row.month, {}, [profile]);
      if (data.stage==="trial" && !job.rechecking) {
        job.rechecking = true;
        job.timer = setTimeout(advance,2500);
        updateBoard();
        return;
      }
      stepFirst(current,expected,data.stage==="audit"?"trial":"submit");
      if (data.stage==="audit") continueFirst(current,readFirst(current).at);
    } catch (error) {
      job.error = error.message;
      updateBoard();
    }
  }
  job.timer = setTimeout(advance,2600);
  updateBoard();
}

export function firstStatus(row) {
  if (!row.setup || row.project) return null;
  const data = readFirst(row);
  const active = firstPlan(row);
  if (!data && active.error) return null;
  const {stage = "idle", at, events = [], rows, plan} = data || {};
  const stale = stage !== "archived" && plan && (active.error || active.version !== plan.version || active.revision !== plan.revision);
  let [status,state,owner,assignee] = stages[stage];
  const scheduled = schedules.get(key(row));
  const job = scheduled?.at===at ? scheduled : null;
  let issue = "";
  if (stale) {
    [status,state,owner,assignee] = ["规则已变更","waiting","小文","sales"];
    issue = active.error || "请按新版本重新导入资料";
  } else if (stage === "check") {
    issue = "还有 " + rows.filter(r => !r.confirmed).length + " 行待确认";
  } else if (stage === "trial" && data.reason) {
    [status,state,owner,assignee] = ["退回更正","waiting","小财","sales"];
    issue = data.reason;
  } else if (stage==="trial" || stage==="audit") {
    if (!job || job.error) {
      status="核算已暂停";
      assignee="sales";
      state="waiting";
      issue=job?.error || "继续核算";
    } else if (job.rechecking) {
      status="结果复核";
      owner="小审";
    }
  } else if (stage === "review") issue = rows.length + " 人的试算结果待确认归档";
  return {stage,state,status,owner,assignee,issue,month:row.month,at,events,count:rows?.length ?? active.count,
    people:rows?.map(({id,job}) => ({id,job})) || [],total:stale ? undefined : data?.total,archivedAt:data?.archivedAt,
    reviewSubmittedAt:data?.reviewSubmittedAt,stale:!!stale};
}

export function firstNotices(row) {
  if (!row.setup || row.project) return [];
  const prefix = key({code:row.code});
  const list = [];
  try {
    for (let i=0;i<sharedStore.length;i++) {
      const name = sharedStore.key(i);
      if (!name?.startsWith(prefix)) continue;
      const status = firstStatus({...row,month:name.slice(prefix.length)});
      if (status?.assignee || status?.archivedAt) list.push(status);
    }
  } catch {}
  return list;
}

export function stepFirst(row, expected, action, input = {}) {
  if (isInactive(row.code)) throw new Error("客户已停用，仅可查阅历史记录。");
  const actor = getAccount();
  const previous = readFirst(row);
  const status = firstStatus(row);
  if (expected !== previous?.at) throw new Error("资料已更新，请刷新后再操作。");
  const stage = previous?.stage || "idle";
  const allow = {
    idle:["import"],check:["import","save","audit"],audit:["correct","trial"],
    trial:["correct","submit"],review:["return","archive"],archived:[],
  };
  if (!(status?.stale ? action === "import" : allow[stage].includes(action)) ||
      actor.id !== (status?.assignee || "sales")) throw new Error("请核对当前步骤与操作账号。");
  const at = Math.max(Date.now(),(previous?.at || 0)+1);
  const events = [...(previous?.events || [])];
  function log(from,to,action,result) { events.push({at,from,to,action,result}); }
  let data = {...previous};
  const reason = text(input.reason);
  if (action === "import") {
    const plan = firstPlan(row);
    if (plan.error) throw new Error(plan.error);
    const rows = input.rows.map(item => Object.fromEntries(plan.fields.map(([field]) => [field,text(item[field])])));
    if (rows.length !== plan.count) throw new Error("请按建档人数核对资料。");
    data = {plan,rows,stage:"check",file:input.file};
    log(actor.name,"阿岚","发起算薪",row.month + " · " + input.file);
    log("阿岚","小文","整理员工及考勤资料",rows.length + " 人 · V" + plan.version);
  }
  if (action === "save" || action === "audit") {
    const rows = input.rows;
    const errors = firstErrors(rows,data.plan);
    if (rows.length !== data.plan.count) throw new Error("请核对人数。");
    const changes = [];
    data.rows = rows.map((r,i) => {
      const item = {};
      for (const [field,label] of data.plan.fields) {
        item[field] = text(r[field]);
        if (item[field] !== previous.rows[i][field]) changes.push("第 " + (i+2) + " 行" + label + " " + previous.rows[i][field] + " → " + item[field]);
      }
      item.confirmed = !!r.confirmed && !Object.keys(errors[i]).length;
      return item;
    });
    if (changes.length) log(actor.name,"小文","更正资料",changes.join("；"));
    if (action === "audit") {
      if (!data.rows.every(r => r.confirmed)) throw new Error("请完成逐行确认。");
      data.reason = "";
      data.stage = "audit";
      log(actor.name,"小文","确认资料",data.rows.length + " 人");
      log("小文","阿岚","交回已确认的工资标准与考勤",data.file);
      log("阿岚","小审","发起算前核对","V" + data.plan.version + " · " + row.month);
    }
  }
  if (action === "trial") {
    data.results = firstTrial(data.rows,data.plan);
    data.total = data.results.reduce((sum,r) => sum + Math.round(r.amount*100),0)/100;
    data.stage = "trial";
    log("小审","阿岚","算前核对通过",data.rows.length + " 人 · 工号、工资标准、考勤已核对");
    log("阿岚","小财","按 V" + data.plan.version + " 试算","应发合计 ¥" + data.total);
  }
  if (action === "correct") {
    data.rows = data.rows.map(r => ({...r,confirmed:false}));
    data.stage = "check";
    data.results = data.total = undefined;
    log(stage === "trial" ? "小财" : "小审","阿岚","撤回本轮核算",data.reason || actor.name + " 要求重新核对");
    log("阿岚","小文","重新整理资料",data.file);
  }
  if (action === "submit") {
    if (data.reason) throw new Error("请先更正退回的资料并重新试算。");
    data.stage = "review";
    data.reviewSubmittedAt = at;
    data.reason = "";
    log("小财","阿岚","提交逐人明细","应发合计 ¥" + data.total);
    const sum = firstTrial(data.rows,data.plan).reduce((total,item)=>total + Math.round(item.amount * 100),0);
    if (sum !== Math.round(data.total * 100)) throw new Error("应发汇总不平，请重新核算。");
    log("阿岚","小审","复核工资明细",row.month + " · " + data.rows.length + " 人");
    log("小审","阿岚","复核完成","应发合计 ¥" + data.total);
    log("阿岚",actor.name,"待确认归档",row.month + " · " + data.rows.length + " 人");
  }
  if (action === "return") {
    if (!reason) throw new Error("请填写退回原因。");
    data.reason = reason;
    data.stage = "trial";
    data.reviewSubmittedAt = undefined;
    log(actor.name,"阿岚","退回核算结果",reason);
    log("阿岚","小财","复核试算",reason);
  }
  if (action === "archive") {
    data.archivedAt = at;
    data.stage = "archived";
    data.archivedBy = actor.name;
    log(actor.name,"阿岚","确认结果并归档",row.month + " · " + data.rows.length + " 人 · ¥" + data.total);
  }
  try { sharedStore.setItem(key(row),JSON.stringify({...data,at,events})); }
  catch { throw new Error("保存失败，请检查浏览器可用空间。"); }
  stop(key(row));
  updateBoard();
}
