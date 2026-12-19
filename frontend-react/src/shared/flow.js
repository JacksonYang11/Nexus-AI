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
// The documents are read-only. A decision changes the simulated workflow only.
export const ProjectFlow =  (() => {
  // Keep legacy journal labels stable. New entries capture the actual writer
  // and the assigned recipient, even when a timer fires after a role switch.
  const actorName = name => /^(我|总经理(?: · 我)?)$/.test(name) ? "张总" : name;
  const sales = accounts.find(a => a.id === "sales");
  const manager = accounts.find(a => a.id === "manager");
  function decisionOwner(p) {
    if (p.done && !p.archived) return manager;
    return p.awaitingInput || p.waiting ? sales : null;
  }
  function waitingFor(p) {
    const owner = decisionOwner(p);
    if (!owner || owner.id === getAccount().id) return "";
    const action = p.done ? "复核归档" : p.awaitingInput ? "确认识别结果" : "核对差异";
    return "等待" + owner.role + owner.name + action;
  }
  const cases = {
    A: {
      tasks: [
        ["4 份资料", "11 人 · 已整理", "attendance"],
        ["12 项口径", "已配置 · 模拟", "rules"],
        ["¥50,105", "应发合计", "salary"],
        ["¥104", "跨期餐费", "review"],
      ],
      evidence:
        "8 月用餐表第 12 行个人餐费 84 元，第 13 行跨期补扣 104 元。两项合计 188 元，餐费单列。",
      finish:
        "已把跨期补扣 104 元记入餐费核对记录，两笔餐费合计 188 元。模拟应发合计仍为 ¥50,105。",
      steps: [
        [
          2,
          "核对工资表",
          "我已请小财按你确认的口径单列跨期补扣，核对应发工资，餐费单独列示。",
          "salary",
        ],
        [
          3,
          "复核餐费",
          "小财向我核报应发合计 ¥50,105。我请小审再比对用餐表第 13 行。",
          "review",
        ],
      ],
    },
    B: {
      tasks: [
        ["252 + 7", "按工号合并", "attendance"],
        ["7 个城市", "匹配月薪标准", "rules"],
        ["7 人", "驻场月薪", "onsite"],
        ["259 人", "应发核对", "review"],
      ],
      evidence:
        "原薪资表有 252 个工号，另有 7 名驻场。驻场按城市固定月薪计算，不能使用打包费用。满月和本月延付为 0 都是模拟假设。",
      finish:
        "7 名驻场按满月、零延付模拟，月薪合计 ¥37,465。259 人费用表参考应发 ¥2,785,709.77，6 笔延付差异待核。",
      steps: [
        [
          2,
          "匹配驻场标准",
          "我已请小财按城市月薪核对 7 名驻场，保留满月、零延付的模拟标记。",
          "onsite",
        ],
        [
          3,
          "复核 259 个工号",
          "我把小财提交的 252 名员工和 7 名驻场的明细转给小审，按工号核对延付。",
          "review",
        ],
      ],
    },
    C: {
      tasks: [
        ["原图 6", "姓名待归属", "attendance"],
        ["21.75 天", "核对缺勤口径", "rules"],
        ["22 人", "基础工资模拟", "salary"],
        ["分表核对", "保留未决项", "review"],
      ],
      evidence:
        "原图 6 的序号 6 姓名不清，无法确定归属。另有 1 人缺考勤，独立补漏表中的假设不能用来认领原图记录。",
      finish:
        "已保留原图 6 的未归属记录。缺考勤的 1 人按独立补漏模拟。22 人基础工资合计 ¥91,320，含 1 人零标准，仍需核实。",
      steps: [
        [
          0,
          "标记模拟补漏",
          "我让小文保留原图疑行，另列补漏依据，不把两条记录合并。",
          "missing",
        ],
        [
          1,
          "核对假别口径",
          "我请小规核对小文提交的补漏表。仅该条记录按法定加班、病假、事假均为 0 天模拟。",
          "rules",
        ],
        [
          2,
          "汇总基础工资",
          "我已请小财按小规核对的口径试算。22 人中有 1 条零标准，我会在结果中保留提示。",
          "salary",
        ],
        [
          3,
          "复核分表",
          "我收到小财的基础工资明细，已请小审比对分表，保留未归属记录及模拟说明。",
          "review",
        ],
      ],
    },
  };
  const questions = {
    meals: {
      heading: "跨期餐费 104 元",
      message:
        "小审核对了用餐表第 12、13 行，本月 84 元，另有 104 元跨期补扣。按跨期单列、合计 188 元处理吗？应发 ¥50,105 不变。",
      confirm: "确认跨期补扣",
      match:
        /^(本月补扣|本月补扣104元|同意补扣|本月扣除|8月补扣|跨期补扣|按跨期单列|单列|确认跨期|按跨期处理|确认补扣|确认归属)$/,
      doc: "meals",
      transfer: "按跨期单列 104 元，不改变应发工资。",
    },
    onsite: {
      heading: "7 名驻场人员待核算",
      message:
        "小财拿到了 7 名驻场的月薪标准，缺少出勤依据。是否按满月、本月延付 0 元模拟试算？",
      confirm: "按满月模拟",
      match:
        /^(按满月|满月|按满月试算|按?满月(?:本月)?延付(?:0元?|为0元?|零)(?:模拟|模拟试算)?|同意模拟|按假设试算)$/,
      doc: "onsite",
      transfer: "7 名驻场按满月、延付 0 元模拟，标注假设。",
    },
    deferred: {
      heading: "6 笔延付差异，合计 3,000 元",
      message: "原表 CG 列有 6 笔各 500 元，费用表对应 Y 列为空。是否保留差异，按原表继续汇报？",
      confirm: "保留差异，继续汇报",
      match: /^(?:先)?(?:保留|保留这六笔|保留这6笔|保留全部|保留原表|保留原表差异|保留差异|保留这六笔差异|保留这6笔差异|保留未核差异|保留未核实差异|按原表|按原表保留差异)(?:未核实|先不修改|不改原表|不要改原表|不改动原表)?(?:并|然后)?(?:继续|继续汇报|汇报|按原表继续汇报)?$/,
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
        "原图疑行已单独保留。另有 1 人缺考勤，补漏表暂列法定加班、病假、事假均为 0 天。仅用于本次模拟，可以吗？",
      confirm: "使用模拟补漏",
      match:
        /^(模拟补漏|按补漏表模拟|同意模拟补漏|按补漏表试算|同意模拟|仅用于模拟|按模拟补漏|允许模拟补漏)$/,
      doc: "missing",
      transfer: "仅按独立补漏表模拟，保留缺考勤标记。",
    },
  };
  const project = (code) => Office.projects[code];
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
    return project(code).finding ? { ...item, ...project(code).finding } : item;
  };
  const prompt = (code) => {
    const p = project(code);
    if (!p.started) return "资料已备好。告诉我什么时候开始算薪。";
    return waitingFor(p) || stepNote(code) || p.summary;
  };
  function stepNote(code) {
    const p=project(code);
    return p.active && !p.intakePaused && !p.workPaused && p.stepNote?.turn===p.messages.length
      ? p.stepNote.text : "";
  }
  const title = (code) => {
    const p = project(code);
    if (!p.started) return p.name + " · 8 月工资";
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
  const ruleTitle = code => RuleDocument?.title(code) || code + " 公司 · 8 月薪资规则";
  function verifyRules(code) {
    const title = ruleTitle(code);
    const details = {
      A: "已核对 12 项模拟口径，含岗位底薪、年休考核、夜餐补助和餐费单列。",
      B: "已匹配 7 个城市的驻场月薪标准，实际出勤和延付仍须核实。",
      C: "已列明 21.75 天折算与模拟补漏口径，未归属记录仍单独保留。",
    };
    const summary = "小规已核对生效规则。" + details[code];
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
    const active = !!(p.started && p.active && p.role === role && !p.waiting && !p.done);
    const waiting = !!(p.waiting && p.role === role);
    const ready = !!(p.started && !p.awaitingInput && (p.done || p.role > role || (role === 3 && waiting)));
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
    ["匹配规则", "计薪口径"],
    ["工资试算", "工资明细"],
    ["复核", "核对差异"],
  ];
  const reports = (code) =>
    cases[code].tasks.map(([metric, detail, key], i) => {
      const p = project(code);
      if (p.awaitingInput && i === 3) return ["算前核实", "待确认识别结果", "attendance"];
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
          p.decisions.missing ? "模拟补漏" : "考勤待补漏",
          "missing",
        ];
      if (code === "B" && i === 2 && p.decisions?.onsite)
        return ["7 人", "满月模拟", "onsite"];
      if (code === "A" && i === 3 && p.decisions?.meals)
        return ["¥188", "餐费合计", "review"];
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
    if (!p.started) return "摸鱼中";
    if (p.dispatching) return "待接手";
    if ((p.awaitingInput || (p.done && !p.archived)) && i === 3) return "待确认";
    if (p.awaitingInput && i > 0) return "待接手";
    if (p.done || p.role > i) return "已核对";
    if (p.role < i) return "待接手";
    if (i === 1 && rulesReady(code)) return "已核对";
    if (intake(code).paused || p.workPaused) return "已暂停";
    return p.active ? "工作中" : p.held ? "已暂停" : "待确认";
  };
  function actorState(code, i) {
    const p = project(code);
    if ((p.awaitingInput || (p.done && !p.archived)) && i === 3) return "waiting";
    if (!p.started || p.done || p.dispatching || i !== p.role) return "idle";
    return p.waiting || intake(code).paused || p.workPaused ? "waiting" : p.active ? "working" : "idle";
  }
  const message = (from, text) => ({ from: from === "我" ? getAccount().name : from, text });
  function evidence(code) {
    const p = project(code);
    if (p.waiting) return Docs.evidence?.(issue(code)) || {key: question(code).doc,focus:issue(code)};
    return {key: primary(code)};
  }
  const remaining = {
    meals: "104 元为本次模拟口径，实际所属期仍须原件确认。",
    onsite: "7 人满月和延付为零均为假设，出勤仍待核实。",
    deferred: "6 笔 3,000 元差异未核实，7 人驻场出勤仍待补证。",
    unassigned: "图 6 序号 6 姓名仍待辨认。",
    missing: "原图疑行独立保留，C-012 缺考勤且基础标准为零，仍须核实。",
  };
  function entry(code,type,from,to,work,key,extras={}) {
    const doc = Docs.list(code).find(d=>d.key===key);
    const ref = extras.issueId ? Docs.evidence?.(extras.issueId) : null;
    return { at:Date.now(), type, from:from === "我" ? getAccount().name : from, to, work,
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
    const p = project(code);
    if (!p || p.started || !request?.trim()) return false;
    const intent = Office.intent(request);
    if (
      !intent.payroll ||
      intent.denied ||
      intent.codes.some((c) => c !== code)
    )
      return false;
    const summary = code === "A"
      ? "收到，我先请小文整理 A 公司 8 月的四份资料。"
      : "收到，我来安排 " + p.name + " 8 月的工资核算。小文，请先核对本期资料。";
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
      [getAccount().name + " · " + request, "阿岚 → 小文　核对 " + p.name + " 8 月资料"],
      [entry(code,"委托","我","阿岚","核算 "+p.name+" 8 月工资，共 "+p.count+" 人。","attendance",{result:"已接单"}),
       entry(code,"交接","阿岚","小文","请按人员编号核对 "+p.count+" 人的当期资料。","attendance",{result:"已派单"})],
    );
    notify(code, 1450);
    return true;
  }
  // The two human approvals are distinct from individual evidence questions.
  // Neither has an active timer, and both persist across routes and reloads.
  function requestInput(code) {
    const p = project(code);
    const summary = "我已将小文整理的 " + p.count + " 人的资料转给小审，算前核实已完成。请核对识别结果，确认后再继续。";
    record(code, {
      role: 3, active: false, awaitingInput: true, status: "待确认识别结果", summary,
      docKey: "attendance", stageDoc: "attendance",
    }, [message("阿岚", summary)], ["小文 → 阿岚　提交识别结果", "阿岚 → 小审　算前核实", "阿岚 · 请确认识别结果"], [
      entry(code, "交接", "小文", "阿岚", "提交 " + p.count + " 人的识别结果。", "attendance"),
      entry(code, "交接", "阿岚", "小审", "核对当月人数与识别结果。", "attendance"),
      entry(code, "核对", "小审", "阿岚", "已核对识别结果。", "attendance"),
      entry(code, "请示", "阿岚", sales.name, "请确认本期输入。", "attendance", { result: "等待人工确认" }),
    ]);
    notify(code, 0);
  }
  function confirmInput(code) {
    const p = project(code);
    if (!p?.awaitingInput || getAccount().id !== sales.id || p.active || p.waiting || p.done || p.held) return false;
    const decision = "确认识别结果";
    record(code, { role: 0, awaitingInput: false, inputConfirmed: true },
      [message("我", decision)], [getAccount().name + " · " + decision], [
        entry(code, "决策", "我", "阿岚", decision, "attendance", { decision, result: "按确认的资料继续" }),
      ]);
    run(code, p.phase + 1);
    return true;
  }
  function archive(code) {
    const p = project(code);
    if (!p?.done || getAccount().id !== manager.id || p.archived || p.active || p.waiting || p.held || p.awaitingInput) return false;
    const required = { A: ["meals"], B: ["onsite", "deferred"], C: ["unassigned", "missing"] };
    if (!required[code]?.every(key => p.decisions[key])) return false;
    const decision = "确认归档";
    const summary = p.name + " 8 月试算结果及核对记录已归档。";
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
    const exchanges = {
      A: [
        "小文正在核对 11 人的考勤、用餐明细和人员编号。",
        "小文已核对 11 人考勤、12 笔用餐、3 笔扣款和 797 间散客房。我已请小规核对 12 项生效口径。",
        "小规核对了岗位底薪、年休按分折算和夜餐补助。61 个夜班按每次 15 元算，质量扣款共 60 元。我已请小财试算。",
        "小财核出 11 人模拟应发 50,105 元，餐费另列。我请小审核对工资表和用餐明细。",
      ],
      B: [
        "小文正在核对原薪资表的 252 个工号及驻场名册。",
        "我已把 252 名员工和 7 名驻场的名册转给小规，按城市匹配驻场月薪。",
        "我已将小规核过的 7 个城市月薪标准转给小财，请他核对驻场出勤与延付依据。",
      ],
      C: ["小文正在逐张比对 14 张考勤转录和 22 人名册。"],
    };
    const summary = recheck
      ? "原图疑行已单独保留。我请小文再核对 22 人名册与考勤转录，检查有无缺项。"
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
    const records = PayrollRecords[code];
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
          message: `${extra[1]} 本月餐费 ${current[6]} 元，G${extra[0]} 另有 ${extra[6]} 元跨期补扣。要在 8 月单列，合计 ${current[6] + extra[6]} 元吗？应发 ${gross.toLocaleString("zh-CN")} 元不变。`,
        };
      }
      case "onsite": {
        const staff = records.filter((row) => row[2] === "驻场");
        if (!staff.length || !staff.every((row) => row[3] > 0 && row[16] === 0))
          return;
        return {
          heading: staff.length + " 名驻场人员待核算",
          message: `小财核对了《驻场月薪标准》F2:G8，${staff.length} 人月薪合计 ${money(staff.reduce((sum, row) => sum + row[3], 0))}，但缺少实际出勤依据。是否按满月、本月延付 0 元模拟试算？`,
        };
      }
      case "deferred": {
        const diff=records.filter(r=>r[16] > 0 && r[19] == null);
        if (!diff.length) return;
        const sum=diff.reduce((total,r)=>total+r[16],0);
        return {
          heading: diff.length+" 笔延付差异，合计 "+money(sum),
          message: `小审查到原表 CG 列第 ${diff.map(r=>r[0]).join("、")} 行有延付，费用表 Y 列却是空白。共 ${diff.length} 笔 ${money(sum)}。要保留差异，按原表继续汇报吗？`,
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
          message: `小文还发现 ${id} 缺考勤，不能用刚才那条记录补上。《独立补漏表》C2:E2 暂列法定加班 ${holiday} 天、病假 ${sick} 天、事假 ${personal} 天。仅用于本次模拟，可以吗？`,
        };
      }
    }
  }
  function requestDecision(code) {
    const p = project(code);
    const finding = inspect(code);
    if (!finding) {
      const summary = "资料与本期模拟口径不符，我已暂停核算，请查看资料来源。";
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
      [message("阿岚", finding.message)],
      [
        roles[p.role][1] + " → 阿岚　" + finding.heading,
        "阿岚请示 · " + finding.message,
      ],
      [entry(code,"核对",roles[p.role][1],"阿岚",finding.heading,docKey,
          {issueId,issue:finding.heading,result:"发现差异，暂停当前步骤"}),
       entry(code,"请示","阿岚",sales.name,finding.message,docKey,
          {issueId,issue:finding.heading,result:"等待确认",unresolved:remaining[issueId]})],
    );
  }
  function applyStage(code, phase, first) {
    const p = project(code);
    const work = cases[code].steps[phase];
    if (!work) {
      const result = cases[code].finish + "已提交审核经理" + manager.name + "复核。";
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
        [message("阿岚", result)],
        ["小审 → 阿岚　复核完成", "阿岚汇报 · " + result],
        [entry(code,"交接","小审","阿岚","复核 "+p.count+" 人的本期模拟结果。","review",
          {result}),
         entry(code,"汇报","阿岚",manager.name,p.name+" 8 月工资核算模拟结束。","salary",
          {result})],
      );
      return;
    }
    const [role, status, summary, docKey] = work;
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
    const reply = (response, patch = {}, events = []) =>
      record(code, patch, [mine, message("阿岚", response)], events, patch.held ?
        [entry(code,"暂停","我","阿岚","暂缓处理，等待核实。",item.doc,
          {issueId:key,issue:item.heading,decision:text,result:"保留当前步骤",unresolved:remaining[key]})] : []);
    const intent = Office.intent(text);
    if (intent.dateMismatch)
      return reply("目前只备好了 2026 年 8 月的资料。", {
        chooseProject: false,
      });
    if (intent.payroll) {
      if (intent.codes.length > 1 || intent.codes.some((c) => c !== code))
        return reply(
          "这里是" + p.name + "。如需办理其他公司的工资，请在首页交代给我。",
          { chooseProject: false },
        );
      if (!intent.codes.length && !p.started)
        return reply("要我安排" + p.name + "的 8 月工资核算吗？", {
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
        "还没有安排算薪。你可以直接告诉我「帮我算一下 " + p.name + "的工资」。",
        { chooseProject: false },
      );
    if (intake(code).active) {
      if (/^(?:请|先)?(?:让小文)?暂停(?:一下|整理|整理资料)?$/.test(q) && pauseIntake(code,true,text)) return;
      if (/^(?:请|让小文)?(?:继续|恢复)(?:整理|整理资料)?$/.test(q) && pauseIntake(code,false,text)) return;
    }
    if (p.role>=2 && p.active) {
      if (/^(?:请|先)?暂停(?:一下|计算|核算|试算|复核)?$/.test(q) && pauseWork(code,p.role,true,text)) return;
      if (/^(?:请)?(?:继续|恢复)(?:计算|核算|试算|复核)?$/.test(q) && pauseWork(code,p.role,false,text)) return;
    }
    // Text, voice and quick replies all reach the same role check. Looking
    // at underlying evidence remains available to both accounts.
    const blocked = waitingFor(p);
    if (blocked && !(p.waiting && isEvidence)) return reply(blocked + "。");
    if (p.awaitingInput && q === "确认识别结果") return confirmInput(code);
    if (p.done && q === "确认归档" && archive(code)) return true;
    if (!p.waiting) return reply(prompt(code));
    if (isEvidence) {
      reply(item.message, { docKey: primary(code) });
      window.dispatchEvent(new CustomEvent("office:evidence",{detail:{code}}));
      return;
    }
    if (
      /^(暂停|暂缓|先暂停|暂不确认|先核实|暂停核实|先暂停核实|先暂停一下|退回|退回核实|等我核实|不同意|先不算|等补资料)$/.test(
        q,
      )
    )
      return reply(
        "已暂停。等你确认后，我会从这里继续。",
        { held: true, status: "已暂停 · " + item.heading },
        [getAccount().name + " · " + text, "阿岚 · 暂停处理"],
      );
    const accepted =
      q === item.confirm.replace(/[，。！、,.!\s]/g, "") ||
      item.match.test(q) ||
      /^(确认|同意|可以|好的|按你说的办|按建议处理)$/.test(q);
    if (!accepted) return reply("当前还没有变更。" + item.message);
    record(
      code,
      { held: false, decisions: { ...p.decisions, [key]: text } },
      [mine],
      [getAccount().name + " · " + text, "阿岚 → " + roles[p.role][1] + "　" + item.transfer],
      [entry(code,"决策","我","阿岚",item.transfer,item.doc,
          {issueId:key,issue:item.heading,decision:text,result:item.transfer,unresolved:remaining[key]}),
       entry(code,"交接","阿岚",roles[p.role][1],item.transfer,item.doc,
          {issueId:key, result:"按已确认口径继续"})],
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
      if (closed) return;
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
        if (!p.active || p.waiting || p.done || state.paused || p.phase !== phase || readingRules.has(code) || p.workPaused || workReaders.has(code)) return;
        if (state.active && state.step < 4) return arrange(code, state.step + 1);
        if (state.active && !p.inputConfirmed) return requestInput(code);
        if (rules(code).active && !rulesReady(code)) return verifyRules(code);
        if (p.role>=2 && showStep(code,(p.workProgress?.[p.role]?.step ?? -1) + 1)) return;
        run(code, phase + 1);
      }, delay),
    );
  }
  function run(code, phase, first = false) {
    if (phase === -paperwork[code].length && !project(code).decisions?.unassigned)
      return arrange(code,0);
    if (phase < 0) prepare(code, phase);
    else if (!first && code === "B" && phase === cases.B.steps.length && !project(code).decisions.deferred)
      requestDecision(code);
    else if (!first && phase === 0 && project(code).phase === -1)
      requestDecision(code);
    else applyStage(code, phase, first);
    const p = project(code);
    if (p.active && p.role >= 2) {
      const module = stepModule(p.role);
      const restart = (code === "A" && p.decisions.meals) ||
        (code === "B" && p.role === 2 && p.decisions.onsite);
      if (showStep(code,restart ? module?.resumeAt?.(code) ?? 0 : 0)) return;
    }
    notify(code, 4600);
  }
  function notify(code, duration) {
    Office.save(code, {
      nextAt: project(code).active && !intake(code).paused ? Date.now() + duration : null,
    });
    schedule(code);
    window.dispatchEvent(
      new CustomEvent("office:progress", { detail: { code } }),
    );
  }
  Object.keys(Office.projects).forEach(schedule);
  function connect(code, draw) {
    const onProgress = (event) => {
      if (event.detail.code === code) draw();
    };
    window.addEventListener("office:progress", onProgress);
    return {
      render: draw,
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
    get operatorName() { return getAccount().name; },
    actorName,
    decisionOwner,
    waitingFor,
    holdPreview,
    confirmInput,
    archive,
    answer,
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
