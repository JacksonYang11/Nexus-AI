import { dataset } from "../localData.js";
import { gateForProject, ruleVersions, isInactive } from "../boardState.js";
import { chooseASource } from "./a-source.js";
import { applySource, readA, requestCorrection, lockA, archiveA, setAEditGuard } from "../aPayroll.js";
import { aRequest } from "../aConversation.js";
import { accounts, getAccount } from "../accounts.js";
import { roles, money } from "./ui.js";
import { Office } from "./office.js";
import { PayrollRecords } from "./records.js";
import { Docs } from "./documents.js";
import { IntakeData } from "./intake-data.js";
import { RuleDocument } from "./rule-document.js";
import { PayrollSteps } from "./payroll-steps.js";
import { AuditSteps } from "./audit-steps.js";

// One local project state is shared by the team view and every employee desk.
// A decisions amend local copies of the sample, never the source files.
export const ProjectFlow =  (() => {
  // Keep legacy journal labels stable. New entries capture the actual writer
  // and the assigned recipient, even when a timer fires after a role switch.
  const actorName = name => /^(我|总经理(?: · 我)?)$/.test(name) ? "张总" : name;
  const sales = accounts.find(a => a.id === "sales");
  const manager = accounts.find(a => a.id === "manager");
  function decisionOwner(p) {
    if (p.done && !p.archived) return p.takenBy ? manager : sales;
    if (gateForProject(p)?.owner === "manager") return manager;
    return p.awaitingInput || p.waiting ? (p.takenBy === manager.id ? manager : sales) : null;
  }
  function waitingFor(p) {
    if (p.done && p.takenBy && !p.archived)
      return getAccount().id === manager.id ? "请交还业务员确认归档" : "等待审核经理交还业务员";
    const owner = decisionOwner(p);
    if (!owner || owner.id === getAccount().id) return "";
    const action = gateForProject(p)?.action || (p.done ? "复核归档" : p.awaitingInput ? "确认识别结果" : "核对差异");
    return "等待" + owner.role + owner.name + action;
  }
  const cases = dataset.cases;
  const questions = {
    meals: {
      confirm: "确认跨期补扣",
      match:
        /^(本月补扣|同意补扣|本月扣除|[89]月补扣|跨期补扣|按跨期单列|单列|确认跨期|按跨期处理|确认补扣|确认归属)$/,
      doc: "meals",
    },
    onsite: {
      heading: "7 名驻场人员待核算",
      message:
        "7 名驻场人员还缺出勤记录。可以先按满月、本月不延付试算吗？",
      confirm: "按满月试算",
      match:
        /^(按满月模拟|按满月|满月|按满月试算|按?满月(?:本月)?延付(?:0元?|为0元?|零)(?:模拟|模拟试算)?|同意模拟|按假设试算)$/,
      doc: "onsite",
      transfer: "7 名驻场人员暂按满月、延付 0 元试算，出勤仍待核实。",
    },
    deferred: {
      heading: "6 笔延付差异，合计 3,000 元",
      message: "原表 CG 列有 6 笔各 500 元，费用表对应 Y 列为空。请您确认，是否保留这 6 笔差异，连同原表一起送审？",
      confirm: "保留差异并送审",
      match: /^(?:先)?(?:保留|保留这六笔|保留这6笔|保留全部|保留原表|保留原表差异|保留差异|保留这六笔差异|保留这6笔差异|保留未核差异|保留未核实差异|按原表|按原表保留差异)(?:未核实|先不修改|不改原表|不要改原表|不改动原表)?(?:并|然后)?(?:继续|继续汇报|汇报|按原表继续汇报|送审)?$/,
      doc: "review",
      transfer: "保留 6 笔共 3,000 元延付差异，不改原表。费用表参考应发仍为 2,785,709.77 元。",
    },
    unassigned: {
      heading: "原图 6 有 1 行姓名不清",
      message:
        "小文无法辨认原图 6 的序号 6。要先保留为未归属记录，不分给任何人吗？另有 1 人缺考勤，我会分开处理。",
      confirm: "保留未归属",
      match:
        /^(暂不归属|先不关联|不强配|保持未归属|保留为未归属|先保留|不关联|先保留未归属|(?:先)?保留(?:这条|这笔|未归属记录)?(?:不要|先不|别|不)(?:随便|强行)?(?:分给|分配给|归给|匹配给)(?:别人|其他人|任何人)|先不匹配|保留未归属记录)$/,
      doc: "attendance",
      transfer: "保留原图 6 的未归属记录，不匹配到个人。",
    },
    missing: {
      heading: "另有 1 人缺少考勤",
      message:
        "图 6 的记录已单独留存。另有 1 人缺考勤，可以先按补漏表将法定加班、病假和事假都按 0 天试算吗？",
      confirm: "按补漏表试算",
      match:
        /^(使用模拟补漏|模拟补漏|按补漏表模拟|同意模拟补漏|按补漏表试算|同意模拟|仅用于模拟|按模拟补漏|允许模拟补漏)$/,
      doc: "missing",
      transfer: "暂按独立补漏表试算，保留考勤待核标记。",
    },
  };
  const project = (code) => Office.projects[code];
  const periodOf = code => project(code).period;
  const monthLabel = code => periodOf(code) === "2026-09" ? "9 月" : "8 月";
  const currentA = () => readA(periodOf("A"));
  const issue = (code) =>
    code === "A"
      ? "meals"
      : code === "B"
        ? (project(code).decisions?.onsite ? "deferred" : "onsite")
        : project(code).decisions?.unassigned
          ? "missing"
          : "unassigned";
  const question = (code) => {
    const item = questions[issue(code)];
    if (code === "A") {
      const meal = currentA().meal;
      return { ...item, ...(project(code).finding || inspect(code)), transfer:"按跨期单列 " + meal + " 元，不改变应发工资。" };
    }
    return project(code).finding ? { ...item, ...project(code).finding } : item;
  };
  const prompt = (code) => {
    const p = project(code);
    if (!p.started) return p.period === "2026-09" ? "9 月试算沿用 8 月的班次和其他工资项。您可以先更正考勤，再安排试算。" : "我已备好 " + p.name + " 的资料。现在开始算薪吗？";
    return waitingFor(p) || stepNote(code) || p.summary;
  };
  function stepNote(code) {
    const p=project(code);
    return p.active && !p.intakePaused && !p.workPaused && p.stepNote?.turn===p.messages.length
      ? p.stepNote.text : "";
  }
  const title = (code) => {
    const p = project(code);
    if (!p.started) return p.name + " · " + monthLabel(code) + "工资";
    if (p.done) return p.archived ? "本月试算已归档" : waitingFor(p) ? "小审已完成复核" : "复核完成 · 待确认归档";
    return p.waiting ? question(code).heading : p.status;
  };
  // Early stages precede the existing post-decision phase indices.
  const paperwork = {
    A: [
      "小文正在核对考勤、用餐明细和人员编号。",
      "核对夜餐、考核及扣款规则",
      "核算本月应发工资",
      "复核个人餐费",
    ],
    B: [
      "小文正在按工号核对薪资表和人员名册。",
      "匹配城市工资标准",
      "核对驻场出勤依据",
    ],
    C: ["小文正在逐张比对考勤转录和人员编号。"],
  };
  const roleFiles = ["attendance", "rules", "salary", "review"];
  // Reading a rule document holds the current timer without creating a
  // decision. A restored page keeps the remaining preview time, not a stale
  // modal lock from the previous browser session.
  const readingRules = new Map();
  const rulesPreviewMs = 10000;
  function rulesReady(code) {
    const p = project(code);
    return !!(p.started && (p.rulesReady || (p.role > 1 && !p.awaitingInput) || p.done));
  }
  function rules(code) {
    const p = project(code);
    return {
      active: !!(p.started && p.active && !p.waiting && !p.done && p.role === 1),
      ready: rulesReady(code),
      reading: readingRules.has(code),
    };
  }
  function readRules(code, open, owner = "document") {
    const state = rules(code);
    const readers = readingRules.get(code) || new Set();
    if (!state.active || !state.ready || typeof open !== "boolean" || readers.has(owner) === open) return false;
    const p = project(code);
    // A reader can move from the expanded policy to a source table. Keep the
    // pause until the last of those views closes, regardless of teardown order.
    if (open) {
      readers.add(owner);
      if (state.reading) return true;
      readingRules.set(code, readers);
      Office.save(code, {rulesRemaining:Math.max(0, p.nextAt - Date.now()), nextAt:null});
    } else {
      readers.delete(owner);
      if (readers.size) return true;
      readingRules.delete(code);
      Office.save(code, {nextAt:Date.now() + (p.rulesRemaining ?? rulesPreviewMs), rulesRemaining:null});
    }
    schedule(code);
    return true;
  }
  const ruleTitle = code => RuleDocument?.title(code) || code + " 公司 · " + monthLabel(code) + "薪资规则";
  function verifyRules(code) {
    const title = ruleTitle(code);
    const details = {
      A: "核对了 12 项薪资规则，包括岗位底薪、年休考核、夜餐补助和餐费单列。",
      B: project(code).onsiteSupplied ? "已匹配 7 个城市的月薪标准，7 人均已补交满月出勤记录，本月延付 0 元。" :
        "核对了 7 个城市的驻场月薪标准。实际出勤和延付金额还要确认。",
      C: project(code).batchRuleVersion ? "已按 V" + project(code).batchRuleVersion + " 核对病假扣款，按病假天数 × 日工资 × 20% 计算。" :
        "核对了日工资的折算规则，按每月 21.75 天计算。病假条款引用了事假天数，扣减比例暂按 20% 试算，仍需确认。",
    };
    const summary = "小规" + details[code];
    record(code, {rulesReady:true, status:"小规 · 生效规则已核对", summary},
      [message("阿岚",summary)], ["小规 · " + title], [
        entry(code,"规则","小规","","核对《" + title + "》","rules",{
          document:"rules", source:title, result:details[code],
        }),
      ]);
    notify(code, rulesPreviewMs);
  }
  const intakeMs = 3600;
  const intakeNames = ["读取原件", "匹配表头", "清理空行", "核对编号", "整理成果"];
  const aSources = ["attendance", "meals", "deductions", "attendance", "rooms"];
  function intake(code) {
    const p = project(code);
    const active = !!(p.started && p.active && !p.dispatching && !p.waiting && !p.done &&
      p.role === 0 && p.phase === -paperwork[code].length && !p.decisions?.unassigned);
    const step = active ? p.intakeStep ?? 0 : p.started && !p.dispatching ? 4 : 0;
    return {active, step, paused: active && !!p.intakePaused};
  }
  function arrange(code, step) {
    const sample = IntakeData?.sample(code);
    const docKey = code === "A" ? aSources[step] : "attendance";
    const sheet = sample?.sheets.find(s => s.key === docKey);
    const part = sample?.batchSteps?.[step] || sheet?.steps[step];
    const title = part?.title || intakeNames[step];
    const summary = part?.summary || sample?.summary || paperwork[code][0];
    const status = "小文 · " + title;
    // Put the changing details in the activity log. Only handoffs and questions
    // are spoken by the secretary; the work timer never drives voice playback.
    record(code, {
      role:0, phase:-paperwork[code].length, dispatching:false, intakeStep:step,
      intakePaused:false, intakeRemaining:null, intakeTitle:title, stageDoc:docKey,
      docKey, status, summary,
      stepNote:{turn:project(code).messages.length,text:part?.detail || summary},
    }, [], [status + "　" + summary], [
      entry(code,"整理","小文","",title + " · " + summary,docKey,{
        source:sheet?.source || sample?.name || Docs.list(code).find(d=>d.key===docKey)?.title,
        result:part?.detail || summary,
      }),
    ]);
    notify(code, intakeMs);
  }
  function pauseIntake(code, paused, request) {
    const state = intake(code);
    if (!state.active || typeof paused !== "boolean" || state.paused === paused) return false;
    const p = project(code);
    const remaining = paused ? Math.max(0, (p.nextAt ?? Date.now()) - Date.now()) : p.intakeRemaining ?? intakeMs;
    const action = paused ? "暂停" : "继续";
    const title = p.intakeTitle || intakeNames[state.step];
    const status = (paused ? "已暂停 · " : "小文 · ") + title;
    const reply = "小文已" + action + "整理，当前步骤是" + title + "。";
    record(code,{intakePaused:paused, intakeRemaining:paused ? remaining : null, status},
      [...(request ? [message("我",request)] : []), message("阿岚",reply)],
      ["小文 · " + action + "整理"], [
        entry(code,action,"我","小文",action + "整理资料",p.stageDoc,{result:status}),
      ]);
    notify(code,remaining);
    return true;
  }
  const stepMs = 4800;
  const workReaders = new Map();
  const stepModule = role => role === 2 ? PayrollSteps : AuditSteps;
  function work(code, role) {
    const p = project(code);
    const active = !!(p.started && p.active && !p.prechecking && p.role === role && !p.waiting && !p.done);
    const waiting = !!(p.waiting && p.role === role);
    const ready = !!(p.started && !p.awaitingInput && !p.prechecking && (p.done || p.role > role || (role === 3 && waiting)));
    const stage = p.workProgress?.[role];
    return {
      active, waiting, ready, done:p.done, dispatched:p.started,
      step:stage?.step ?? (ready ? Math.max(0,(stepModule(role)?.steps(code)?.length || 1) - 1) : 0),
      total:stage?.total || 0, title:stage?.title || "",
      paused:active && !!p.workPaused,
      reading:active && workReaders.has(code),
    };
  }
  function showStep(code, index) {
    const p = project(code), role = p.role;
    const steps = stepModule(role)?.steps(code) || [];
    const step = steps[index];
    if (!step) return false;
    const actor = roles[role][1];
    const document = role === 2 ? "payroll" : "audit";
    const key = step.key || roleFiles[role];
    const summary = step.summary || step.title;
    const status = actor + " · " + step.title;
    const progress = {step:index, total:steps.length, title:step.title};
    record(code, {
      workProgress:{...p.workProgress,[role]:progress},
      workPaused:false, workRemaining:null, status, summary, stageDoc:key, docKey:key,
      stepNote:{turn:p.messages.length,text:step.detail || summary},
    }, [], [status + "　" + summary], [
      entry(code,role===2?"试算":"复核",actor,"",step.title + " · " + summary,key,{
        document, step:index, source:step.title, result:step.detail || summary,
      }),
    ]);
    notify(code, stepMs);
    return true;
  }
  function holdWorkClock(code) {
    const p = project(code);
    if (p.workPaused || workReaders.has(code)) {
      Office.save(code,{workRemaining:p.workRemaining ?? Math.max(0,p.nextAt - Date.now()), nextAt:null});
    }
    schedule(code);
  }
  function readWork(code, role, open, owner = "expanded") {
    if (!work(code,role).active || typeof open !== "boolean") return false;
    const readers = workReaders.get(code) || new Set();
    if (readers.has(owner) === open) return false;
    if (open) readers.add(owner);
    else readers.delete(owner);
    if (readers.size) workReaders.set(code,readers);
    else workReaders.delete(code);
    holdWorkClock(code);
    return true;
  }
  function pauseWork(code,role,paused,request) {
    const state = work(code,role);
    if (!state.active || typeof paused !== "boolean" || state.paused === paused) return false;
    const p = project(code);
    const actor = roles[role][1], action = paused ? "暂停" : "继续";
    const title = state.title || p.status;
    const reply = actor + "已" + action + "处理「" + title + "」。";
    record(code,{workPaused:paused,status:actor + (paused?"已暂停 · ":" · ") + title},
      [...(request ? [message("我",request)] : []),message("阿岚",reply)], [reply],
      [entry(code,action,"我",actor,action + title,p.stageDoc,{result:reply})]);
    holdWorkClock(code);
    window.dispatchEvent(new CustomEvent("office:progress",{detail:{code}}));
    return true;
  }
  const idleCards = [
    ["整理资料", "考勤与名册"],
    ["匹配规则", "计薪标准"],
    ["工资试算", "工资明细"],
    ["复核", "核对差异"],
  ];
  const reports = (code) =>
    cases[code].tasks.map(([metric, detail, key], i) => {
      const p = project(code);
      if (code === "A") {
        const a = currentA();
        if (i === 1) return ["V" + a.version, "每班 " + a.rate + " 元", "rules"];
        if (i === 2) metric = money(a.total);
        if (i === 3) metric = money(a.meal);
        if (p.prechecking && i === 3) return ["算前核实", p.checkTitle, p.stageDoc];
        if (p.prechecking && i === 2) return [...idleCards[i], key];
      }
      if (p.awaitingInput && i === p.role && i < 2 && code !== "A") {
        const gate = gateForProject(p);
        const label = {supply:"待补件", approve:"待审核", validate:"待校验", publish:"待发布"};
        return [label[gate?.stage] || "待核对", i ? "第 2 条 · 病假扣款" : "7 人 · 驻场出勤", p.stageDoc];
      }
      if (p.awaitingInput && i === 3) return ["算前核实", p.status, p.stageDoc];
      if (i === 1 && p.batchRuleVersion) return ["V" + p.batchRuleVersion, "病假按病假天数扣减", "rules"];
      if (p.awaitingInput && i > 0) return [...idleCards[i], roleFiles[i]];
      if (!p.started || (!p.done && i > p.role && !p.decisions?.meals))
        return [...idleCards[i], roleFiles[i]];
      if (i === 1 && rules(code).active)
        return [rulesReady(code) ? "文档就绪" : "核对中", "薪资规则", "rules"];
      if (i >= 2 && p.role===i && p.active) {
        const stage=work(code,i);
        if (stage.total) return [i===2?"工资试算":"逐项复核","第 "+(stage.step+1)+" / "+stage.total+" 步",p.stageDoc];
      }
      if (p.active && p.phase < 0) {
        if (i === 0 && intake(code).active)
          return [p.intakeTitle || intakeNames[0], "第 " + (intake(code).step + 1) + " / 5 步", p.stageDoc];
        if (code === "A" && i < p.role) return [metric, detail, key];
        if (i === p.role)
          return [
            p.dispatching ? "待接单" : "核对中",
            idleCards[i][1],
            p.stageDoc,
          ];
        return [idleCards[i][0], "已交接", roleFiles[i]];
      }
      if (code === "C" && !i && p.decisions?.unassigned)
        return [
          "1 人",
          p.decisions.missing ? "按补漏表试算" : "待补考勤",
          "missing",
        ];
      if (code === "B" && i === 2 && p.decisions?.onsite)
        return ["7 人", p.onsiteSupplied ? "满月出勤已核实" : "按满月试算", "onsite"];
      if (code === "A" && i === 3 && p.decisions?.meals)
        return [money(84 + currentA().meal), "餐费合计", "review"];
      return [metric, detail, key];
    });
  const primary = (code) => {
    const p = project(code);
    if (p.done) return code === "A" ? "review" : "salary";
    if (!p.started) return "attendance";
    return p.active || !p.waiting
      ? p.stageDoc || "attendance"
      : question(code).doc;
  };
  const roleState = (code, i) => {
    const p = project(code);
    if (!p.started || (code === "A" && i === 1 && p.role !== 1)) return "摸鱼中";
    if (p.prechecking && i === 2) return "待接手";
    if (p.dispatching) return "待接手";
    if ((p.awaitingInput || (p.done && !p.archived)) && i === p.role) return "待确认";
    if (p.awaitingInput && i > 0) return "待接手";
    if (p.done || p.role > i) return "已核对";
    if (p.role < i) return "待接手";
    if (i === 1 && rulesReady(code)) return "已核对";
    if (intake(code).paused || p.workPaused) return "已暂停";
    return p.active ? "工作中" : p.held ? "已暂停" : "待确认";
  };
  function actorState(code, i) {
    const p = project(code);
    if ((p.awaitingInput || (p.done && !p.archived)) && i === p.role) return "waiting";
    if (!p.started || p.done || p.dispatching || i !== p.role) return "idle";
    return p.waiting || intake(code).paused || p.workPaused ? "waiting" : p.active ? "working" : "idle";
  }
  // Save the source with its reply. A later decision may point to another worksheet.
  const message = (from, text, basis) => ({
    from:from === "我" ? getAccount().name : from, text, ...(basis && {basis}),
  });
  const gateBasis = code => code === "B" ? {key:"onsite",focus:{key:"onsite",rowIndex:0,column:5}} :
    {key:"rules", focus:{key:"rules", rowIndex:2, column:2}};
  function evidence(code) {
    const p = project(code);
    if (p.waiting) {
      const target = Docs.evidence?.(issue(code)) || {key:question(code).doc,focus:issue(code)};
      return code === "A" ? {...target, label:"用餐表 G13 · " + currentA().meal + " 元"} : target;
    }
    if (gateForProject(p)) return gateBasis(code);
    return {key: primary(code)};
  }
  const remaining = {
    meals: "请核对原始餐单，确认这笔跨期餐费属于哪个月。",
    onsite: "7 人暂按满月、不延付试算，实际出勤和延付仍待核实。",
    deferred: "6 笔 3,000 元差异未核实，7 人驻场出勤仍待补证。",
    unassigned: "图 6 序号 6 姓名仍待辨认。",
    missing: "图 6 姓名仍待辨认，C-012 的考勤和 0 元基础工资标准仍待核实。",
  };
  function entry(code,type,from,to,work,key,extras={}) {
    const doc = Docs.list(code).find(d=>d.key===key);
    const ref = extras.issueId ? Docs.evidence?.(extras.issueId) : null;
    return { at:Date.now(), period:periodOf(code), batch:code === "A" ? currentA().batch : undefined, type, from:from === "我" ? getAccount().name : from, to, work,
      source:ref?.label || doc?.title || "", key:ref?.key || key, focus:extras.issueId || "",
      issue:"", issueId:"", decision:"", result:"", unresolved:"", ...extras,
      outstanding:extras.unresolved || "" };
  }
  function history(code) {
    const p=project(code);
    const older = p.events.slice(0,p.legacyEventCount ?? p.events.length).map(work=>({
      at:null, type:"历史", from:"", to:"", work:work.replace(/^(?:我|总经理)(?=\s*[·→])/,actorName), issue:"", result:"", source:"",
      decision:"", unresolved:"", outstanding:"", focus:"", issueId:"", key:"",
    }));
    return [...older,...(p.journal || [])];
  }
  function record(code, patch, messages = [], events = [], entries = []) {
    const p = project(code);
    Office.save(code, {
      ...patch,
      messages: [...(p.messages || []), ...messages],
      events: [...p.events, ...events],
      legacyEventCount:p.legacyEventCount ?? p.events.length,
      journal:[...(p.journal || []), ...entries],
    });
  }
  // Looking at an office, desk or file never starts a payroll request.
  function begin(code) {
    return project(code);
  }
  function start(code, request) {
    if (isInactive(code)) return false;
    const p = project(code);
    if (!p || p.started || !request?.trim()) return false;
    const intent = Office.intent(request);
    if (
      !intent.payroll ||
      intent.denied || (intent.period && intent.period !== p.period) ||
      intent.codes.some((c) => c !== code)
    )
      return false;
    const summary = code === "A"
      ? "我先请小文核对 A 公司 " + monthLabel(code) + "的四份资料。" + (p.period === "2026-09" ? "本次试算沿用 8 月的班次和其他工资项。" : "")
      : "我来安排 " + p.name + " 8 月的工资核算，先请小文核对 " + p.count + " 人的资料。";
    record(
      code,
      {
        started: true,
        chooseProject: false,
        dispatching: true,
        phase: -paperwork[code].length - 1,
        active: true,
        waiting: false,
        role: 0,
        docKey: "attendance",
        stageDoc: "attendance",
        status: "阿岚正在派单",
        summary,
      },
      [message("我", request), message("阿岚", summary)],
      [getAccount().name + " · " + request, "阿岚 → 小文　核对 " + p.name + " " + monthLabel(code) + "资料"],
      [entry(code,"委托","我","阿岚","核算 "+p.name+" " + monthLabel(code) + "工资，共 "+p.count+" 人。","attendance",{result:"已接单"}),
       entry(code,"交接","阿岚","小文","请按人员编号核对 "+p.count+" 人的当期资料。","attendance",{result:"已派单"})],
    );
    notify(code, 1450);
    return true;
  }
  // The two human approvals are distinct from individual evidence questions.
  // Neither has an active timer, and both persist across routes and reloads.
  // A month has one live revision. Editing a source invalidates an older
  // pending review, but keeps its evidence and handoff history.
  setAEditGuard(period => {
    const p = project("A");
    return !isInactive("A") && p.period === period && !p.takenBy && !p.archived && !p.active && getAccount().id === sales.id;
  });
  // A question changes the conversation and its trace only. A correction
  // hands off through the same source event as a board edit.
  function relayA(from, to, work, key, type) {
    if (!from || from === to) return [];
    const log = [entry("A",type,"阿岚",to,work,key)];
    if (from !== "阿岚") log.unshift(entry("A",type,from,"阿岚",work,key));
    return log;
  }
  function replyA(code, text, role) {
    if (code !== "A") return;
    const p = project(code);
    const selected = role === 2 && document.querySelector?.("[data-pay-employee]")?.value;
    const parsed = aRequest(text,selected);
    if (!parsed) return;
    const {period,codes,dateMismatch} = Office.intent(text);
    const actor = role == null ? "阿岚" : roles[role][1];
    let reply = parsed.reply, basis;
    let target = actor;
    const log = [];
    if (dateMismatch || (period && period !== p.period) || codes.some(c => c !== "A"))
      reply = "我正在核对 A 公司 " + monthLabel(code) + "的资料。请先切换到要更正的公司和月份。";
    if (!reply && parsed.query) {
      target = "小财";
      log.push(...relayA(actor,target,"解释 " + parsed.query + " 的工资明细。","salary","转问"));
      const a = currentA();
      const e = a.employees.find(v => v.id === parsed.query);
      if (e && !a.blocker) basis = {key:"salary", focus:{key:"salary", id:e.id, column:8}};
      reply = !e ? "我在本月名册里没找到 " + parsed.query + "，请您再核对一下工号。" : a.blocker ||
        e.id + " 的夜餐补助是 " + money(e.amount) + "。按第 " + a.version + " 版规则第 7 条计算，" +
          e.nights + " 班 × " + e.rate + " 元。计入补助后，" + monthLabel(code) + "预计应发 " + money(e.gross) + "。";
    }
    if (!reply) {
      if (p.archived) reply = "这批工资已归档，我保留了原记录，未作修改。";
      else if (p.active) reply = "这批工资还在处理。等小审请您核对时，再告诉我要改哪一项。";
      else {
        try {
          const source = actor + "对话" + (role != null && role !== 0 ? " · 阿岚转小文" : "");
          basis = parsed.field === "meal" ? {key:"meals",focus:{key:"meals",id:"A-011",sourceRow:13,column:6}} :
            {key:"attendance",focus:{key:"attendance",id:parsed.id,column:3}};
          const draft = requestCorrection(p.period,{...parsed,origin:actor,source},update => {
            if (p !== project("A")) return;
            const messages = [];
            if (update && role != null && role !== 0) messages.push(message(actor,"我已请阿岚转给小文更正资料。"));
            const result = update
              ? (role == null ? "小文已更新" : "我已更新") + "第 " + update.batch + " 批资料。" + updateText(update) +
                (p.started ? "。复查后再交给小审核实。" : "。工作台已同步，等您安排算薪。")
              : "我保留了原来的资料，本次没有更改。";
            messages.push({...message(update && role != null ? "小文" : actor,result,basis),direct:true});
            record(code, {}, messages);
            window.dispatchEvent(new CustomEvent("office:progress",{detail:{code}}));
            if (role == null) window.dispatchEvent(new CustomEvent("a:reviewed",{detail:{result,period:p.period}}));
          });
          reply = updateText(draft) + "，" + (draft.delta ? "预计应发" + (draft.delta > 0 ? "增加 " : "减少 ") + money(Math.abs(draft.delta)) : "应发不变") + "。请先核对更正影响。";
        } catch(e) { reply = e.message; }
      }
    }
    const messages = [message("我",text)];
    if (target !== actor && role != null) {
      messages.push(message(actor,"我已请阿岚转给" + target + "解释明细。"));
    }
    messages.push({...message(role == null ? actor : target,reply,basis),direct:true});
    record(code, {}, messages, [], log);
    window.dispatchEvent(new CustomEvent("office:progress",{detail:{code}}));
    return reply;
  }
  function updateText(change) {
    if(change.field==="rule") return "夜餐补助每班 " + change.from + " → " + change.to + " 元";
    const field = change.field === "meal" ? "跨期餐费 G13" : "夜班数";
    return change.edits.length > 1 ? "本次更正 " + change.edits.length + " 处资料" :
      change.id + " " + field + " " + change.from + " → " + change.to + (change.field === "meal" ? " 元" : " 班");
  }
  window.addEventListener("a:changed", ({detail}) => {
    const p = project("A");
    if (detail.period !== p.period) return;
    const title = updateText(detail);
    const key = detail.field === "meal" ? "meals" : "attendance";
    const reason = "第 " + detail.batch + " 批 · " + detail.reason;
    const log = relayA(detail.origin,"小文",title,key,"交接");
    log.push(entry("A","更正",detail.by,"小文",title,key,{
      decision:detail.reason, source:detail.source + " · 第 " + detail.batch + " 批",
      result:p.done ? "已撤回原结果，等待重新核实。" : "提交第 " + detail.batch + " 批资料。",
    }));
    if (!p.started) {
      record("A",{},[],[title],log);
      window.dispatchEvent(new CustomEvent("office:progress",{detail:{code:"A"}}));
      return;
    }
    const summary = title + "。小文正在复查更正的资料。";
    if (!detail.origin || detail.origin === "小文")
      log.push(entry("A","交接","阿岚","小文","复查本期更正，重新提交小审核实",key,{result:reason}));
    record("A",{
      ...(detail.reopened ? {archived:false,archivedAt:null} : {}),
      role:0, phase:-4, intakeStep:4, intakeTitle:"复查修订", awaitingInput:false,
      active:true, waiting:false, done:false, held:false, dispatching:false, finding:null,
      prechecking:false, decisions:{}, inputConfirmed:false, reviewSubmittedAt:null,
      workProgress:{}, workRemaining:null, status:"小文 · 复查修订", summary, stepNote:null,
      stageDoc:key, docKey:key, rechecking:true,
    },[],[title],log);
    notify("A",2400);
  });

  function precheck(index) {
    const a = currentA(), p = project("A");
    const checks = [
      ["核实名册", "核对 " + p.period + " 的 " + a.employees.length + " 名员工和四份资料，检查工号与班次。", "attendance"],
      ["核实考勤", "共 " + a.nights + " 个夜班。用餐表 G13 有 " + money(a.meal) + " 跨期餐费，试算后再核对。", "meals"],
      ["核对版本", a.blocker || "适用 V" + a.version + "，夜餐每班 " + a.rate + " 元。请核实识别结果。", "attendance"],
    ];
    if (index >= checks.length) {
      const summary = a.blocker || "小审已核对名册、考勤和第 " + a.version + " 版规则的适用范围。本月共 " + a.nights + " 个夜班，您确认后我就请小财试算。";
      record("A", {
        prechecking:false, active:false, awaitingInput:true, status:"待确认识别结果", summary, stepNote:null,
      }, [message("阿岚",summary,{key:"attendance"})], ["小审 → 阿岚　请确认识别结果"], [
        entry("A","请示","阿岚",sales.name,summary,"attendance",{result:"等待人工确认"}),
      ]);
      return notify("A",0);
    }
    const [checkTitle,summary,key] = checks[index];
    const {events,entries} = index === 0 ? handoff("A",0,3,"算前核实",summary,key) : {events:[],entries:[]};
    entries.push(entry("A","核对","小审","","算前 · " + checkTitle,key,{result:summary}));
    record("A",{
      phase:-3, role:3, prechecking:true, rechecking:false, checkIndex:index, checkTitle, status:"小审 · " + checkTitle,
      active:true, summary, docKey:key, stageDoc:key, stepNote:{turn:p.messages.length,text:summary},
    },[],events,entries);
    notify("A",2700);
  }
  function recordGate(code, action, summary, patch = {}, source) {
    const p = project(code);
    const gate = gateForProject({...p,...patch});
    const key = code === "B" ? "onsite" : "rules";
    const worker = code === "B" ? "小文" : "小规";
    const recipient = gate?.owner === "manager" ? manager.name : sales.name;
    const status = gate?.title || "待确认识别结果";
    record(code, {
      ...patch, summary, status, role:gate ? 1 : 3, stageDoc:gate ? key : "attendance",
      docKey:gate ? key : "attendance",
    }, [message("我",action), message("阿岚",summary,gateBasis(code))], [getAccount().name + " · " + action, summary], [
      entry(code,"决策","我","阿岚",action,key,{decision:action, ...(source && {source}), result:summary}),
      entry(code,"交接","阿岚",worker,action,key),
      entry(code,code === "B" ? "整理" : "规则",worker,"阿岚",summary,key),
      ...(!gate ? [entry(code,"交接","阿岚","小审","重新核对算前资料",key),
        entry(code,"核对","小审","阿岚",summary,key)] : []),
      entry(code,"请示","阿岚",recipient,gate?.message || "请核对识别结果。",key,{result:status}),
    ]);
    notify(code,0);
  }
  function requestInput(code) {
    const p = project(code);
    const gate = gateForProject({...p,awaitingInput:true});
    if (gate) {
      const rule = gate.kind === "rule";
      const key = rule ? "rules" : "onsite";
      const worker = rule ? "小规" : "小文";
      record(code, {
        role:rule ? 1 : 0, active:false, awaitingInput:true, status:gate.title,
        summary:gate.message, docKey:key, stageDoc:key,
      }, [message("阿岚",gate.message,gateBasis(code))], ["小审 → 阿岚　" + gate.title,"阿岚 → " + worker + "　" + gate.title], [
        entry(code,"交接","小文","阿岚","提交识别结果。","attendance"),
        entry(code,"交接","阿岚","小审","核对人员、考勤与生效规则。","attendance"),
        entry(code,"核对","小审","阿岚",gate.title,key,{issue:gate.title,result:"暂停核算"}),
        entry(code,"交接","阿岚",worker,gate.title,key),
        entry(code,"请示","阿岚",gate.owner === "manager" ? manager.name : sales.name,gate.message,key,{issue:gate.title,result:"等待处理"}),
      ]);
      return notify(code,0);
    }
    const summary = "小文整理了 " + p.count + " 人的资料，小审已核对。请您确认识别结果，我再安排试算。";
    const version = code === "C" ? {batchRuleVersion:ruleVersions("C",true).at(-1).version} : {};
    record(code, {
      ...version, role: 3, active: false, awaitingInput: true, status: "待确认识别结果", summary,
      docKey: "attendance", stageDoc: "attendance",
    }, [message("阿岚", summary, {key:"attendance"})], ["小文 → 阿岚　提交识别结果", "阿岚 → 小审　算前核实", "阿岚 · 请确认识别结果"], [
      entry(code, "交接", "小文", "阿岚", "提交 " + p.count + " 人的识别结果。", "attendance"),
      entry(code, "交接", "阿岚", "小审", "核对当月人数与识别结果。", "attendance"),
      entry(code, "核对", "小审", "阿岚", "已核对识别结果。", "attendance"),
      entry(code, "请示", "阿岚", sales.name, "请确认本月资料。", "attendance", { result: "等待人工确认" }),
    ]);
    notify(code, 0);
  }
  function confirmInput(code) {
    const p = project(code);
    if (!p?.awaitingInput || getAccount().id !== decisionOwner(p)?.id || p.active || p.waiting || p.done || p.held) return false;
    if (gateForProject(p)) return false;
    if (code === "A") {
      try { lockA(p.period); }
      catch (e) {
        record(code, {summary:e.message}, [message("阿岚",e.message)]);
        notify(code,0);
        return false;
      }
    }
    const decision = "确认识别结果";
    const version = code === "C" ? {batchRuleVersion:ruleVersions(code,true).at(-1).version} : {};
    record(code, { ...version, role: code === "A" ? 3 : 0, awaitingInput: false, inputConfirmed: true },
      [message("我", decision)], [getAccount().name + " · " + decision], [
        entry(code, "决策", "我", "阿岚", decision, "attendance", { decision, result: "按确认的资料继续" }),
      ]);
    run(code, code === "A" ? -2 : p.phase + 1);
    return true;
  }
  // A manager keeps custody across processing steps until explicitly returning the batch.
  function takeOver(code, take) {
    const p = project(code);
    if (!p || getAccount().id !== manager.id || !p.started || p.archived || p.active ||
      !(p.awaitingInput || p.waiting || (p.done && !take)) || gateForProject(p) || !!p.takenBy === take) return false;
    const work = take ? "接管本次核对" : "交还本次核对";
    const text = manager.name + (take ? "已接管" : "已交还") + p.name + "当前待确认事项。";
    record(code,{takenBy:take ? manager.id : null, ...(!take && p.done ? {summary:"已交还业务员，请确认本期结果并归档。",reviewSubmittedAt:Date.now()} : {})},[message("阿岚",text)],[text],[
      entry(code,"交接",take ? sales.name : manager.name,take ? manager.name : sales.name,work,p.stageDoc,{result:text}),
    ]);
    notify(code,0);
    return true;
  }
  function archive(code) {
    const p = project(code);
    if (!p?.done || getAccount().id !== sales.id || p.takenBy || p.archived || p.active || p.waiting || p.held || p.awaitingInput) return false;
    const required = { A: ["meals"], B: ["onsite", "deferred"], C: ["unassigned", "missing"] };
    if (!required[code]?.every(key => p.decisions[key])) return false;
    if (code === "A") archiveA(p.period);
    const decision = "确认归档";
    const summary = p.name + " " + monthLabel(code) + "试算结果及核对记录已归档。";
    record(code, { archived: true, archivedAt: Date.now(), status: "已归档", summary },
      [message("我", decision), message("阿岚", summary)], [getAccount().name + " · " + decision], [
        entry(code, "归档", "我", "阿岚", "复核确认并归档", "review", { decision, result: summary }),
      ]);
    notify(code, 0);
    return true;
  }
  // Specialists report to the secretary. Only she assigns the next task.
  function handoff(code, from, role, status, summary, docKey) {
    const recipient = roles[role][1];
    const sender = from == null ? null : roles[from][1];
    if (sender === recipient) return {
      events: [recipient + "　" + status],
      entries: [entry(code, "核对", recipient, "", summary, docKey, { result: status })],
    };
    const events = ["阿岚 → " + recipient + "　" + status];
    const entries = [entry(code, "交接", "阿岚", recipient, summary, docKey, { result: status })];
    if (sender) {
      events.unshift(sender + " → 阿岚　提交核对结果");
      entries.unshift(entry(code, "交接", sender, "阿岚", "提交核对结果。", project(code).stageDoc));
    }
    return { events, entries };
  }
  function prepare(code, phase) {
    const p = project(code);
    const role = paperwork[code].length + phase;
    const recheck = code === "C" && p.decisions.unassigned;
    const docKey = recheck
      ? "missing"
      : code === "B" && role === 2
        ? "onsite"
        : roleFiles[role];
    const status = recheck
      ? "小文正在核对缺勤依据"
      : roles[role][1] + ["核对资料", "正在核对生效规则", "核算工资", "复核明细"][role];
    const a = code === "A" ? currentA() : null;
    const exchanges = {
      A: [
        "小文正在核对 11 人的考勤、用餐明细和人员编号。",
        "",
        a && "我已请小财按第 " + a.version + " 版规则试算。" + a.nights + " 个夜班的补助预计共 " + money(a.allowance) + "。",
        a && "小财算出 11 人预计应发 " + money(a.total) + "，餐费另列。我已请小审核对工资表和餐单。",
      ],
      B: [
        "小文正在核对原薪资表的 252 个工号及驻场名册。",
        "我已把 252 名员工和 7 名驻场的名册转给小规，按城市匹配驻场月薪。",
        "我已将小规核过的 7 个城市月薪标准转给小财，请他核对驻场出勤与延付依据。",
      ],
      C: ["小文正在逐张比对 14 张考勤转录和 22 人名册。"],
    };
    const summary = recheck
      ? "图 6 的记录已单独留存。我已请小文按 22 人的名册逐一核对考勤。"
      : exchanges[code][role];
    const { events, entries } = handoff(code, role <= 1 ? null : p.role, role, status, summary, docKey);
    record(
      code,
      {
        phase,
        role,
        summary,
        status,
        docKey,
        stageDoc: docKey,
        dispatching: false,
        active: true,
        waiting: false,
        finding: null,
      },
      [message("阿岚", summary)],
      events, entries,
    );
  }
  // Inspect the de-identified document rows only after the responsible
  // employee has received the relevant work. No answer is inferred from a file.
  function inspect(code) {
    const records = code === "A" ? currentA().data : PayrollRecords[code];
    switch (issue(code)) {
      case "meals": {
        const extra = records.meals.find((row) => row[2] === "跨期待核");
        const current =
          extra &&
          records.meals.find((row) => row[1] === extra[1] && row[2] === "当期");
        if (!current) return;
        const gross = records.salary.reduce((sum, row) => sum + row[3], 0);
        return {
          heading: "跨期餐费 " + extra[6] + " 元",
          message: `${extra[1]} 本月餐费 ${current[6]} 元，G${extra[0]} 另有 ${extra[6]} 元跨期补扣。请您确认是否在 ${monthLabel(code)}单列补扣。两笔合计 ${current[6] + extra[6]} 元，预计应发 ${gross.toLocaleString("zh-CN")} 元不变。`,
        };
      }
      case "onsite": {
        const staff = records.filter((row) => row[2] === "驻场");
        if (!staff.length || !staff.every((row) => row[3] > 0 && row[16] === 0))
          return;
        return {
          heading: staff.length + " 名驻场人员待核算",
          message: `小财核对了《驻场月薪标准》F2:G8，${staff.length} 人月薪合计 ${money(staff.reduce((sum, row) => sum + row[3], 0))}，但还缺出勤记录。可以先按满月、本月不延付试算吗？`,
        };
      }
      case "deferred": {
        const diff=records.filter(r=>r[16] > 0 && r[19] == null);
        if (!diff.length) return;
        const sum=diff.reduce((total,r)=>total+r[16],0);
        return {
          heading: diff.length+" 笔延付差异，合计 "+money(sum),
          message: `小审查到原表 CG 列第 ${diff.map(r=>r[0]).join("、")} 行有延付，费用表 Y 列却是空白。我把这 ${diff.length} 笔共 ${money(sum)} 的差异单列，连同原表一起送审，可以吗？`,
        };
      }
      case "unassigned": {
        const row = records.time.find((row) => row[1] === "待归属");
        if (!row) return;
        return {
          heading: `原图 ${row[0]} 有 1 行姓名不清`,
          message: `小文核对《考勤纸质转录》时，看不清原图 ${row[0]} 序号 ${row[2]} 的姓名。这条先单独保留，不计入个人出勤，可以吗？`,
        };
      }
      case "missing": {
        const gaps = records.salary.filter(
          (row) => !records.time.some((other) => other[1] === row[1]),
        );
        if (gaps.length !== 1 || gaps[0][1] !== records.missing[1]) return;
        const [, id, holiday, sick, personal] = records.missing;
        return {
          heading: "另有 1 人缺少考勤",
          message: `小文还发现 ${id} 缺考勤，不能用刚才那条记录补上。《独立补漏表》C2:E2 暂列法定加班 ${holiday} 天、病假 ${sick} 天、事假 ${personal} 天。可以先按这份表试算，保留考勤待核标记吗？`,
        };
      }
    }
  }
  function requestDecision(code) {
    const p = project(code);
    const finding = inspect(code);
    if (!finding) {
      const summary = "本期资料与计薪规则对不上，我已暂停核算。请您先核对原表。";
      record(
        code,
        {
          active: false,
          waiting: false,
          held: true,
          status: "资料待核实",
          summary,
        },
        [message("阿岚", summary)],
        ["阿岚 · " + summary],
        [entry(code,"暂停","阿岚",sales.name,summary,primary(code),{issue:"资料未通过校验",result:"暂停计算",unresolved:summary})],
      );
      return;
    }
    const issueId=issue(code);
    const docKey = Docs.evidence?.(issueId)?.key || questions[issueId].doc;
    record(
      code,
      {
        finding,
        active: false,
        waiting: true,
        held: false,
        docKey,
        status: finding.heading,
        summary: finding.message,
      },
      [message("阿岚", finding.message, Docs.evidence(issueId))],
      [
        roles[p.role][1] + " → 阿岚　" + finding.heading,
        "阿岚请示 · " + finding.message,
      ],
      [entry(code,"核对",roles[p.role][1],"阿岚",finding.heading,docKey,
          {issueId,issue:finding.heading,result:"发现差异，暂停当前步骤"}),
       entry(code,"请示","阿岚",p.takenBy ? manager.name : sales.name,finding.message,docKey,
          {issueId,issue:finding.heading,result:"等待确认",unresolved:code==="A" ? "请核实跨期餐费所属期" : outstanding(code, issueId)})],
    );
  }
  function applyStage(code, phase, first) {
    const p = project(code);
    const work = cases[code].steps[phase];
    if (!work) {
      const finish = code === "B" && p.onsiteSupplied ?
        "259 人的费用表参考应发 ¥2,785,709.77。7 名驻场人员已补齐满月考勤，延付 0 元，月薪合计 ¥37,465。另有 6 笔延付差异单列送审。" :
        code === "A" ? "跨期 " + currentA().meal + " 元已单列，两笔餐费共 " + money(84 + currentA().meal) + "。本期预计应发 " + money(currentA().total) + "。" : cases[code].finish;
      const result = finish + (p.takenBy ? "小审已复核，请交还业务员确认归档。" : "小审已复核，请确认本期结果并归档。");
      record(
        code,
        {
          active: false,
          waiting: false,
          done: true,
          reviewSubmittedAt: Date.now(),
          finding: null,
          role: 3,
          status: "待确认归档",
          summary: result,
          docKey: code === "A" ? "review" : "salary",
        },
        [message("阿岚", result, {key:"salary"})],
        ["小审 → 阿岚　复核完成", "阿岚汇报 · " + result],
        [entry(code,"交接","小审","阿岚","复核 "+p.count+" 人的试算结果。","review",
          {result}),
         entry(code,"汇报","阿岚",p.takenBy ? manager.name : sales.name,p.name+" " + monthLabel(code) + "工资试算完成。","salary",
          {result})],
      );
      return;
    }
    const [role, status, description, docKey] = work;
    const summary = code === "A" && role === 3 ? "小财复算后，预计应发 " + money(currentA().total) + "。我已请小审再核对用餐表第 13 行。" : description;
    const { events, entries } = handoff(code, p.role, role, status, summary, docKey);
    record(
      code,
      {
        phase,
        stageDoc: docKey,
        finding: null,
        active: true,
        waiting: false,
        done: false,
        role,
        status: role === 1 ? "小规正在核对生效规则" : status,
        summary,
        docKey,
      },
      [message("阿岚", first ? "收到，" + summary : summary)],
      events, entries,
    );
  }
  function outstanding(code, key) {
    if (key === "deferred" && project(code).onsiteSupplied) return "6 笔共 3,000 元延付差异已单列，保留原表待核。";
    return remaining[key];
  }
  function answer(code, raw) {
    const p = project(code);
    const text = raw.trim();
    if (!text) return;
    const q = text.replace(/[，。！、,.!\s]/g, "");
    const key = issue(code),
      item = question(code);
    const isEvidence =
      /为什么|凭据|依据|来源|怎么看|哪一行|查一下|原始|核对资料|查看|明细/.test(
        q,
      );
    const mine = message("我", text);
    const reply = (response, patch = {}, events = [], basis) =>
      record(code, patch, [mine, message("阿岚", response, basis)], events, patch.held ?
        [entry(code,"暂停","我","阿岚","暂缓处理，等待核实。",item.doc,
          {issueId:key,issue:item.heading,decision:text,result:"保留当前步骤",unresolved:outstanding(code, key)})] : []);
    const intent = Office.intent(text);
    if (replyA(code,text)) return;
    if (intent.dateMismatch || (intent.period && intent.period !== p.period))
      return reply("当前是 " + p.period + " 的资料。请在工作台切换工资月份后再办理。", {
        chooseProject: false,
      });
    if (intent.payroll) {
      if (intent.codes.length > 1 || intent.codes.some((c) => c !== code))
        return reply(
          "这里是 " + p.name + " 的项目。其他公司的任务，请回到首页告诉我。",
          { chooseProject: false },
        );
      if (!intent.codes.length && !p.started)
        return reply("要我安排" + p.name + "的 " + monthLabel(code) + "工资核算吗？", {
          chooseProject: true,
        });
      if (Office.dispatch(code, text)) return;
      return reply(prompt(code));
    }
    if (
      !p.started &&
      p.chooseProject &&
      /^(确认|同意|是的|是|好的|可以)$/.test(q)
    )
      return Office.dispatch(code, "帮我算一下" + p.name + "的工资");
    if (!p.started && intent.denied)
      return reply("好的，暂不安排核算。", { chooseProject: false });
    if (!p.started)
      return reply(
        "我已备好 " + p.name + " 的资料，等您安排算薪。",
        { chooseProject: false },
      );
    if (intake(code).active) {
      if (/^(?:请|先)?(?:让小文)?暂停(?:一下|整理|整理资料)?$/.test(q) && pauseIntake(code,true,text)) return;
      if (/^(?:请|让小文)?(?:继续|恢复)(?:整理|整理资料)?$/.test(q) && pauseIntake(code,false,text)) return;
    }
    if (p.role>=2 && p.active && !p.prechecking) {
      if (/^(?:请|先)?暂停(?:一下|计算|核算|试算|复核)?$/.test(q) && pauseWork(code,p.role,true,text)) return;
      if (/^(?:请)?(?:继续|恢复)(?:计算|核算|试算|复核)?$/.test(q) && pauseWork(code,p.role,false,text)) return;
    }
    // Text, voice and quick replies all reach the same role check. Looking
    // at underlying evidence remains available to both accounts.
    const gate = gateForProject(p);
    if (gate) {
      const next = waitingFor(p) || "请先打开「" + gate.action + "」核对";
      return reply(gate.message + next + "。", {}, [], gateBasis(code));
    }
    const blocked = waitingFor(p);
    if (blocked && !(p.waiting && isEvidence)) return reply(blocked + "。");
    if (p.awaitingInput && /^(确认识别结果|确认资料并计算)$/.test(q)) return confirmInput(code);
    if (p.done && q === "确认归档" && archive(code)) return true;
    if (!p.waiting) return reply(prompt(code));
    if (isEvidence) {
      reply(item.message, { docKey: primary(code) }, [], evidence(code));
      window.dispatchEvent(new CustomEvent("office:evidence",{detail:{code}}));
      return;
    }
    if (
      /^(暂停|暂缓|先暂停|暂不确认|先核实|暂停核实|先暂停核实|先暂停一下|退回|退回核实|等我核实|不同意|先不算|等补资料)$/.test(
        q,
      )
    )
      return reply(
        "我已暂停，等您确认后从这里继续。",
        { held: true, status: "已暂停 · " + item.heading },
        [getAccount().name + " · " + text, "阿岚 · 暂停处理"],
      );
    const accepted =
      q === item.confirm.replace(/[，。！、,.!\s]/g, "") ||
      item.match.test(q) ||
      (key === "meals" && text.replace(/\s/g,"") === "本月补扣" + currentA().meal + "元") ||
      /^(确认|同意|可以|好的|按你说的办|按建议处理)$/.test(q);
    if (!accepted) return reply("我还没改动这笔记录。" + item.message);
    record(
      code,
      { held: false, decisions: { ...p.decisions, [key]: text } },
      [mine],
      [getAccount().name + " · " + text, "阿岚 → " + roles[p.role][1] + "　" + item.transfer],
      [entry(code,"决策","我","阿岚",item.transfer,item.doc,
          {issueId:key,issue:item.heading,decision:text,result:item.transfer,unresolved:key==="meals" ? "跨期餐费已单列，所属月份仍需核对原始餐单。" : outstanding(code, key)}),
       entry(code,"交接","阿岚",roles[p.role][1],item.transfer,item.doc,
          {issueId:key, result:"按确认结果继续"})],
    );
    if (key === "unassigned") return run(code, -1, true);
    if (key === "deferred") return run(code, cases.B.steps.length, true);
    run(code, 0, true);
  }

  // Timers belong to the project, not the route. Switching views only swaps
  // the UI subscriber. A project awaiting a decision never owns a timer.
  const timers = new Map();
  // Reading a document is not a payroll instruction. Nested dialogs share
  // the remaining delay and never append a pause/resume to the audit trail.
  const previews = new Map();
  function holdPreview(code) {
    const p = project(code);
    if (!p.active || !p.nextAt) return () => {};
    if (!previews.has(code)) {
      previews.set(code, {count:0, deadline:p.nextAt, since:Date.now()});
      clearTimeout(timers.get(code));
      timers.delete(code);
    }
    const hold = previews.get(code);
    hold.count++;
    let closed = false;
    return () => {
      if (closed || project(code) !== p) return;
      closed = true;
      if (--hold.count) return;
      previews.delete(code);
      if (p.active && p.nextAt === hold.deadline)
        Office.save(code, {nextAt:Date.now() + Math.max(0, hold.deadline - hold.since)});
      schedule(code);
    };
  }
  function schedule(code) {
    clearTimeout(timers.get(code));
    timers.delete(code);
    if (previews.has(code)) return;
    const p = project(code);
    if (!p.started || !p.active || p.waiting || p.done || intake(code).paused || readingRules.has(code) || p.workPaused || workReaders.has(code)) return;
    if (p.workRemaining != null && p.role>=2)
      Office.save(code,{nextAt:Date.now()+p.workRemaining,workRemaining:null});
    if (p.rulesRemaining != null && rules(code).active) {
      Office.save(code,{nextAt:Date.now() + p.rulesRemaining, rulesRemaining:null});
    }
    const phase = p.phase;
    const delay = p.nextAt ? Math.max(0, p.nextAt - Date.now()) : 0;
    timers.set(
      code,
      setTimeout(() => {
        const state = intake(code);
        if (p !== project(code) || !p.active || p.waiting || p.done || state.paused || p.phase !== phase || readingRules.has(code) || p.workPaused || workReaders.has(code)) return;
        if (state.active && state.step < 4) return arrange(code, state.step + 1);
        if (code === "A" && p.prechecking) return precheck(p.checkIndex+1);
        if (state.active && !p.inputConfirmed) return code === "A" ? precheck(0) : requestInput(code);
        if (rules(code).active && !rulesReady(code)) return verifyRules(code);
        if (p.role>=2 && showStep(code,(p.workProgress?.[p.role]?.step ?? -1) + 1)) return;
        run(code, phase + 1);
      }, delay),
    );
  }
  let sourceOpen=false;
  function resumeSource() {
    const p=project("A");
    if(sourceOpen || !p.awaitingSource || getAccount().id!==sales.id) return;
    sourceOpen=true;
    const cancel = draft => {
      sourceOpen=false;
      if(p===project("A") && p.awaitingSource) {
        Office.save("A",{sourceDraft:draft || p.sourceDraft});
        notify("A",0);
      }
    };
    chooseASource(p, result=>{
      sourceOpen=false;
      if(p!==project("A") || !p.awaitingSource || getAccount().id!==sales.id) return;
      applySource(p.period,result);
      record("A",{awaitingSource:false,sourceDraft:null,sourceReview:result,active:true},
        [message("小文",result.summary)], [result.summary],
        [entry("A","核对",result.by,"小文",result.summary,"attendance",{
          source:result.mode==="images"?"考勤影像与工作表":"月度四表",result:"已确认资料来源"})]);
      arrange("A",0);
    },cancel).catch(error=>{
      cancel();
      if(p===project("A")) record("A",{summary:error.message},[message("小文",error.message)]);
    });
  }
  function run(code, phase, first = false) {
    const current=project(code);
    if(code==="A" && phase===-paperwork.A.length && current.dispatching &&
        current.period==="2026-08" && !current.groupId && typeof HTMLDialogElement!=="undefined" &&
        getAccount().id===sales.id) {
      const summary="请选用整理后的月度表，或先核对原始影像。";
      record(code,{active:false,dispatching:false,awaitingSource:true,status:"待选择资料",summary},
        [message("阿岚",summary)]);
      notify(code,0);
      return resumeSource();
    }
    if (phase === -paperwork[code].length && !project(code).decisions?.unassigned)
      return arrange(code,0);
    if (phase < 0) prepare(code, phase);
    else if (!first && code === "B" && phase === cases.B.steps.length && !project(code).decisions.deferred)
      requestDecision(code);
    else if (!first && phase === 0 && project(code).onsiteSupplied)
      applyStage(code, 1, false);
    else if (!first && phase === 0 && project(code).phase === -1)
      requestDecision(code);
    else applyStage(code, phase, first);
    const p = project(code);
    if (p.active && p.role >= 2) {
      const module = stepModule(p.role);
      const restart = (code === "A" && p.decisions.meals) ||
        (code === "B" && p.role === 2 && p.decisions.onsite && !p.onsiteSupplied);
      if (showStep(code,restart ? module?.resumeAt?.(code) ?? 0 : 0)) return;
    }
    notify(code, 4600);
  }
  function notify(code, duration) {
    // Keep the parallel handoffs visible without making the operator wait
    // for three full-length walkthroughs. Human approvals never time out.
    if (project(code).groupId) duration = Math.min(duration, 1150);
    Office.save(code, {
      nextAt: project(code).active && !intake(code).paused ? Date.now() + duration : null,
    });
    schedule(code);
    window.dispatchEvent(
      new CustomEvent("office:progress", { detail: { code } }),
    );
  }
  window.addEventListener("office:period", () => {
    readingRules.delete("A");
    workReaders.delete("A");
    previews.delete("A");
    schedule("A");
  });
  Object.keys(Office.projects).forEach(schedule);
  function connect(code, draw) {
    const onProgress = (event) => {
      if (event.detail.code === code) draw();
    };
    window.addEventListener("office:progress", onProgress);
    return {
      render: draw,
      report(text, response, basis) {
        record(code, {}, [message("我",text), {...message("阿岚",response,basis),direct:true}]);
        draw();
      },
      answer(text) {
        const before = project(code).active;
        answer(code, text);
        if (before === project(code).active) draw();
      },
      close() {
        window.removeEventListener("office:progress", onProgress);
      },
    };
  }
  return {
    project,
    resumeSource,
    get operatorName() { return getAccount().name; },
    actorName,
    decisionOwner,
    takeOver,
    waitingFor,
    holdPreview,
    confirmInput,
    recordGate,
    archive,
    answer,
    replyA,
    prompt,
    stepNote,
    title,
    reports,
    start,
    begin,
    connect,
    question,
    primary,
    roleState,
    actorState,
    history,
    evidence,
    intake,
    pauseIntake,
    rules,
    rulesReady,
    readRules,
    ruleTitle,
    work,
    pauseWork,
    readWork,
  };
})();
