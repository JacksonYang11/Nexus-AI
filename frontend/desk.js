// Document selection is per company and workspace. Sheet-level filters,
// scrolling and zoom are managed by Docs, including after a remount.
function deskCache(code, role, patch) {
  const id = "nexus:workroom:v2:" + code + ":" + role;
  try {
    const prior = JSON.parse(sessionStorage.getItem(id)) || {};
    if (!patch) return prior;
    sessionStorage.setItem(id, JSON.stringify({ ...prior, ...patch }));
  } catch {}
  return {};
}
function workEvidence(code, role, initialKey) {
  const pane = byId("evidence"),
    area = byId("sourceTable"),
    modal = byId("sourceModal");
  const full = byId("expandSource"),
    resume = byId("resumeFollow");
  const flow = !!byId("delivery"),
    space = flow ? "flow" : role;
  const remembered = deskCache(code, space);
  const project = ProjectFlow.project(code);
  let key,
    version,
    smallScroll,
    automatic,
    currentlyChanging = false;
  let lock = flow ? remembered.lock : null;
  let followTarget, intake;
  const signal = new AbortController();
  const listen = (target, name, fn, opts = {}) =>
    target.addEventListener(name, fn, { ...opts, signal: signal.signal });
  const valid = (value) => Docs.list(code).some((doc) => doc.key === value);
  const stamp = () =>
    [
      project.started,
      project.waiting,
      project.done,
      Object.keys(project.decisions),
    ].join("|");
  const save = () => {
    // A temporary source trail only exists while this evidence pane is
    // mounted. Reopening the project should resume its previous follow mode.
    deskCache(code, space, { key, lock: trail.length ? trail[0].lock : lock });
    if (!flow && history.state?.sheet !== key)
      history.replaceState({ ...history.state, sheet: key }, "");
  };
  function refreshTools() {
    resume.hidden = !flow || !lock;
    if (flow) pane.dataset.mode = lock ? "manual" : "follow";
    if (!key) return;
    const owner = Docs.list(code).find((d) => d.key === key)?.role ?? role;
    const link = byId("sourceOwner");
    link.textContent = "来源 · " + roles[owner][1];
    link.title = "查看" + roles[owner][1] + "的工位";
    link.onclick = () => Office.desk(code, owner, key);
    link.hidden = !flow && owner === role;
  }
  function manual(reason = "manual") {
    if (!flow || currentlyChanging || lock === reason) return;
    lock = reason;
    refreshTools();
    save();
  }
  function select(next) {
    key = next;
    area.dispatchEvent(new Event("work:sheet"));
    version = stamp();
    refreshTools();
    save();
  }
  function open(next, focus, force = false) {
    if (!valid(next)) return false;
    const changed = next !== key || version !== stamp();
    if (!changed && !force && (!focus || automatic === focus)) return true;
    if (next !== key) byId("evidenceDetail").hidden = true;
    currentlyChanging = true;
    try {
      if (!focus || !Docs.focus?.(area, code, focus))
        Docs.mount(area, code, role, next);
      select(area.querySelector(".pay-doc")?.dataset.key || next);
      automatic = focus;
    } finally {
      currentlyChanging = false;
    }
    return true;
  }
  const ruleButton = document.createElement("button");
  ruleButton.hidden = true;
  ruleButton.id = "toggleRuleDocument";
  resume.before(ruleButton);
  const ruleView = document.createElement("section");
  ruleView.hidden = true;
  ruleView.id = "ruleDocumentPane";
  pane.append(ruleView);
  let disposeRule,
    rulePinned = false,
    hadRules = false,
    returnRule = false;
  const ready = () => window.RuleDocument && (ProjectFlow.rulesReady?.(code) || (!flow && !project.started && role>=2));
  function updateRuleButton() {
    ruleButton.hidden =
      !ready() ||
      (!returnRule &&
        ruleView.hidden &&
        !(!flow && role === 1) &&
        key !== "rules");
    ruleButton.textContent = !ruleView.hidden
      ? "核对条款"
      : returnRule
        ? "返回规则文档"
        : "规则文档";
  }
  function closeRule() {
    if (ruleView.hidden) return;
    ruleView.hidden = true;
    delete pane.dataset.rule;
    disposeRule?.();
    disposeRule = null;
    ruleView.replaceChildren();
    updateRuleButton();
  }
  let ruleLock = null,
    sourcePaused = false;
  function holdSource() {
    if (!returnRule) ruleLock = lock;
    returnRule = true;
    if (ProjectFlow.readRules?.(code, true, "source")) sourcePaused = true;
  }
  function releaseSource() {
    if (sourcePaused) ProjectFlow.readRules?.(code, false, "source");
    sourcePaused = false;
  }
  function readRule(explicit = true, expand = false) {
    if (!ready()) return false;
    if (!ruleView.hidden) {
      if (expand) disposeRule?.expand?.();
      return true;
    }
    if (returnRule) {
      releaseSource();
      lock = ruleLock;
      refreshTools();
      save();
    }
    if (explicit) {
      if (!ProjectFlow.rules?.(code)?.active) manual();
      if (pane.dataset.intake) intake?.leave();
    }
    ruleView.hidden = false;
    pane.dataset.rule = "open";
    returnRule = false;
    disposeRule = RuleDocument.mount(ruleView, code, {
      flow,
      showSource(next, focus) {
        holdSource();
        api.reveal(next, focus);
        updateRuleButton();
      },
    });
    updateRuleButton();
    if (expand) disposeRule?.expand?.();
    if (
      explicit &&
      !expand &&
      matchMedia("(max-width:900px)").matches &&
      !modal.open
    )
      pane.scrollIntoView({ block: "start" });
    return true;
  }
  ruleButton.onclick = () => {
    if (ruleView.hidden) {
      readRule();
      return;
    }
    rulePinned = true;
    holdSource();
    manual();
    closeRule();
    open("rules");
  };
  function syncRules(allow) {
    const state = ProjectFlow.rules?.(code);
    if (allow && flow) {
      if (state?.active && state.ready && !project.waiting) readRule(false);
      else {
        returnRule = false;
        closeRule();
      }
    }
    if (
      allow &&
      !flow &&
      role === 1 &&
      !rulePinned &&
      !hadRules &&
      state?.ready &&
      (state.active || key === "rules")
    )
      readRule(false);
    hadRules = state?.ready;
    updateRuleButton();
  }

  // Calculations and review share a navigation stack. Opening a source or a
  // related rule must not consume the time left on the displayed work step.
  const workPane = document.createElement("section");
  workPane.id = "roleStepPane";
  workPane.hidden = true;
  pane.append(workPane);
  const backStep = document.createElement("button");
  backStep.id = "backToSteps";
  backStep.hidden = true;
  resume.before(backStep);
  const trail = [];
  let mountedRole, disposeSteps, frozenRole, showingDecision = false;
  const moduleFor = n => n === 2 ? window.PayrollSteps : window.AuditSteps;
  const stepName = n => n === 2 ? "工资试算" : "复核报告";
  const heading = byId("workHeading");
  let priorHeading;
  function backLabel(){
    backStep.hidden = !trail.length;
    if (trail.length) backStep.textContent = "返回" + stepName(trail.at(-1).role);
    if (mountedRole != null) heading.textContent = stepName(mountedRole);
  }
  function clearSteps(){
    if (mountedRole == null) return;
    disposeSteps?.();
    disposeSteps = null;
    mountedRole = null;
    workPane.hidden = true;
    delete pane.dataset.steps;
    heading.textContent = priorHeading;
    workPane.replaceChildren();
  }
  function holdStep(reason="work"){
    if (mountedRole == null) return;
    if(project.waiting)showingDecision=true;
    if (!trail.length && project.active && project.role>=2 &&
        ProjectFlow.readWork(code,project.role,true,"source")) frozenRole=project.role;
    trail.push({role:mountedRole, lock});
    manual(reason);
    clearSteps();
    backLabel();
  }
  function releaseSteps(){
    if(frozenRole!=null) ProjectFlow.readWork(code,frozenRole,false,"source");
    frozenRole=null;
    trail.length=0;
    backLabel();
  }
  function showDecision(){
    if(!project.waiting) return;
    const panel = byId("briefing") || byId("workInput");
    panel.scrollIntoView({behavior:reduced.matches?"instant":"smooth",block:"nearest"});
    main.querySelector(".work-choices button")?.focus({preventScroll:true});
  }
  function showSteps(n, step, expand=false) {
    const component=moduleFor(n);
    if(!component?.mount || n<2 || n>3)return false;
    if(!ruleView.hidden)closeRule();
    if(pane.dataset.intake)intake?.leave();
    if(mountedRole!==n) {
      clearSteps();
      priorHeading=heading.textContent;
      mountedRole=n;
      pane.dataset.steps=n;
      workPane.hidden=false;
      const related=(next,index)=>{
        if(!moduleFor(next))return;
        holdStep();
        showSteps(next,index);
      };
      disposeSteps=component.mount(workPane,code,{
        flow, showDecision,
        showSource:(key,focus)=>api.reveal(key,focus,project.waiting?"decision":"work"),
        showRules(chapter){
          if(!ready())return api.reveal("rules");
          holdStep();
          readRule(false);
          if(chapter!=null)disposeRule?.go?.(chapter);
        },
        showPayroll:index=>related(2,index),
        showAudit:index=>related(3,index),
      });
      backLabel();
    } else disposeSteps?.refresh?.();
    if (Number.isInteger(step)) disposeSteps?.go?.(step);
    if (expand) disposeSteps?.expand?.();
    return true;
  }
  function syncSteps(allow){
    if(showingDecision && !project.waiting){
      showingDecision=false;
      lock=null;
      releaseSource();
      returnRule=false;
      closeRule();
      releaseSteps();
      allow=true;
    }
    if(!allow || trail.length) {
      disposeSteps?.refresh?.();
      return;
    }
    const n=flow ? project.role : role;
    if(n>=2 && (!flow || project.started))showSteps(n);
    else clearSteps();
  }
  backStep.onclick=()=>{
    const previous=trail.pop();
    if(!previous)return;
    releaseSource();
    returnRule=false;
    closeRule();
    lock=previous.lock;
    if(!trail.length)releaseSteps();
    showingDecision=false;
    showSteps(previous.role);
    backLabel();
    refreshTools();
    save();
  };
  function follow(next, focus) {
    followTarget = { next, focus };
    if (lock === "decision" && !project.waiting) lock = null;
    if (!lock && !modal.open) open(next, focus);
    else if (key && version !== stamp()) open(key);
    intake?.sync(!lock && !modal.open);
    syncRules(!lock && !modal.open);
    syncSteps(!lock && !modal.open);
    refreshTools();
    save();
  }
  resume.onclick = () => {
    releaseSource();
    releaseSteps();
    showingDecision=false;
    returnRule = false;
    lock = null;
    const current = followTarget || { next: ProjectFlow.primary(code) };
    open(current.next, current.focus, true);
    intake?.sync(true, true);
    syncRules(true);
    syncSteps(true);
    refreshTools();
    save();
  };
  function toggle() {
    const expanded = pane.classList.toggle("enlarged");
    full.innerHTML =
      icon(expanded ? "close" : "expand") + (expanded ? "返回" : "放大");
    full.setAttribute("aria-expanded", expanded);
    if (expanded) {
      manual();
      smallScroll = window.scrollY;
      modal.append(pane);
      modal.showModal();
    } else {
      modal.close();
      modal.before(pane);
      window.scrollTo(0, smallScroll);
    }
    full.focus({ preventScroll: true });
  }
  full.onclick = toggle;
  modal.oncancel = (e) => {
    e.preventDefault();
    toggle();
  };
  listen(area, "docs:change", (e) => {
    if (!currentlyChanging) {
      manual();
      select(e.detail.key);
      automatic = null;
    }
  });
  // User input, rather than programmatic scrolling to a highlighted cell,
  // locks automatic following. Keyboard-only readers get the same behavior.
  for (const name of [
    "wheel",
    "touchmove",
    "pointerdown",
    "keydown",
    "change",
    "docs:cell",
  ])
    listen(area, name, () => manual(), { passive: true });
  const chosen =
    flow && lock && valid(remembered.key)
      ? remembered.key
      : valid(initialKey)
        ? initialKey
        : ProjectFlow.reports(code)[role][2];
  open(chosen);
  const api = {
    open,
    follow,
    current: () => key,
    revealRules: () => {
      if(!ready())return false;
      holdStep();
      return readRule(true,true);
    },
    revealSteps(n,step,expand=true) {
      if(mountedRole!==n)holdStep();
      if(trail.length && trail.at(-1).role===n)backStep.click();
      if(mountedRole==null && flow && project.role!==n)manual();
      return showSteps(n,step,expand);
    },
    syncDesk() {
      open(key);
      intake?.sync(!modal.open);
      syncRules(!modal.open);
      syncSteps(!modal.open);
    },
    showTable() {
      intake?.leave();
    },
    close() {
      clearSteps();
      releaseSteps();
      releaseSource();
      closeRule();
      intake?.close();
      if (code === "A") window.RawRecognition?.close();
      signal.abort();
    },
    reveal(next, focus, reason = "manual") {
      if(mountedRole!=null){
        showingDecision=project.waiting && reason==="decision";
        holdStep(showingDecision?"decision":"work");
      }
      if (!ruleView.hidden) {
        holdSource();
        rulePinned = true;
        closeRule();
      }
      if (pane.dataset.intake) intake?.leave();
      if(!trail.length)manual(reason);
      open(next, focus, !!focus);
      if (focus) {
        const origin = area.querySelector(".pd-origin");
        if (origin?.hidden) area.querySelector(".pd-basis")?.click();
        // Revealing the basis can shrink the scroll area after Docs.focus has
        // positioned the cell, especially for the last row on a phone.
        const cell = area.querySelector(".pd-selected");
        const box = cell?.closest(".pd-scroll");
        if (box) {
          const gap = cell.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom;
          if (gap > 0) box.scrollTop += gap + 8;
        }
      }
      if (matchMedia("(max-width:900px)").matches && !modal.open)
        pane.scrollIntoView({
          block: "start",
          behavior: reduced.matches ? "instant" : "smooth",
        });
    },
  };
  if ((flow || role === 0) && window.Intake && window.IntakeData) {
    intake = Intake.mount(code, {
      flow,
      pane,
      manual,
      current: api.current,
      open,
    });
  }
  bindWorkBar(code, api);
  return api;
}

function evidencePane() {
  return `<section id="evidence" aria-label="项目文档">
    <div class="evidence-tools">
       <h2 id="workHeading">项目资料</h2>
       <button id="sourceOwner"></button>
       <button id="resumeFollow" hidden>${icon("back")}回到当前进度</button>
       <button id="expandSource" aria-expanded="false">${icon("expand")}放大</button>
    </div>
    <div id="roleActions" hidden></div>
    <div id="sourceTable"></div>
    <section id="evidenceDetail" hidden aria-live="polite"></section>
  </section><dialog id="sourceModal" aria-label="放大文档"></dialog>`;
}
function workBar(code) {
  return `<div class="work-bar">
    <button id="returnWork">${icon("back")}返回</button>
    <span>${safe(ProjectFlow.project(code).name)}<span class="work-period">　/　2026.08</span></span>
    <button id="workLog">${icon("list")}交接记录</button>
  </div>
  <dialog id="historyPanel" aria-label="交接记录">
    <div class="work-bar"><h2>${safe(ProjectFlow.project(code).name)} · 交接记录</h2><button aria-label="关闭交接记录">${icon("close")}</button></div>
    <div class="history-tabs"><button data-tab="timeline">交接时间线</button><button data-tab="issues">问题复盘</button></div>
    <div class="history-body"></div>
  </dialog>`;
}
function displayMoment(at) {
  if (!at || !Number.isFinite(new Date(at).getTime())) return "时间未记录";
  return new Date(at).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}
function bindWorkBar(code, evidence) {
  byId("returnWork").onclick = () => Office.back();
  if (!evidence) return;
  const history = byId("historyPanel"),
    body = history.querySelector(".history-body");
  let tab = "timeline";
  history.querySelector(".work-bar button").onclick = () => history.close();
  function render() {
    const entries =
      ProjectFlow.history?.(code) ||
      ProjectFlow.project(code).events.map((work) => ({ work, type: "历史" }));
    const tabs = history.querySelectorAll("[data-tab]");
    for (const button of tabs) {
      button.setAttribute("aria-pressed", button.dataset.tab === tab);
      button.onclick = () => {
        tab = button.dataset.tab;
        body.scrollTop = 0;
        render();
      };
    }
    const groups = new Map();
    for (const [index, event] of entries.entries()) {
      if (!event.issue && !event.decision && !event.issueId) continue;
      const id = event.issueId || event.focus || event.issue || "未决";
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push({ ...event, index });
    }
    const source = (e, i) =>
      e.key || e.focus
        ? `<button class="history-link" data-event="${i}">${icon("list")}${safe(e.source || "查看依据")}${icon("arrow")}</button>`
        : "";
    const description = (label, text) =>
      text ? `<p><span>${label}</span>${safe(text)}</p>` : "";
    const actors = (e) => [e.from, e.to].filter(Boolean).map(ProjectFlow.actorName).join(" → ");
    if (tab === "timeline") {
      body.innerHTML =
        entries
          .map(
            (e, i) => `<article>
        <div class="moment"><time>${displayMoment(e.at)}</time><small>${safe(e.type)}</small></div>
        <b>${safe(actors(e))}</b><div>${safe(e.work)}</div>
        ${description("问题", e.issue !== e.work && e.issue)}
        ${description(ProjectFlow.operatorName + "的决定", e.decision !== e.work && e.decision)}
        ${description("处理结果", e.result !== e.work && e.result)}
        ${description("仍待核实", e.unresolved)}
        ${source(e, i)}
      </article>`,
          )
          .join("") || '<p class="empty-log">暂无交接记录</p>';
    } else {
      const final = entries.findLast(
        (e) => e.unresolved && !e.issueId && e.type === "汇报",
      );
      const recap =
        [...groups.values()]
          .map((group) => {
            const issue = group.find((e) => e.issue) || group[0];
            const decision =
              group.findLast((e) => e.type === "决策" && e.decision) ||
              group.findLast((e) => e.decision);
            const unresolved = group.findLast((e) => e.unresolved)?.unresolved;
            const last = decision?.result
              ? decision
              : group.findLast((e) => e.result);
            const origin = group.find((e) => e.focus || e.key);
            return `<article>
          <div class="moment"><time>${displayMoment(issue.at)}</time><small>${safe(actors(issue))}</small></div>
          <b>${safe(issue.issue || issue.work)}</b>
          ${description(ProjectFlow.operatorName + "的决定", decision?.decision)}
          ${decision ? `<time>${displayMoment(decision.at)}</time>` : ""}
          ${description("处理结果", last?.result)}
          ${description("仍待核实", unresolved)}
          ${origin ? source(origin, origin.index) : ""}
        </article>`;
          })
          .join("") || '<p class="empty-log">暂无记录在案的问题</p>';
      body.innerHTML =
        (final ? description("汇总待核", final.unresolved) : "") + recap;
    }
    body.querySelectorAll("[data-event]").forEach(
      (button) =>
        (button.onclick = () => {
          const e = entries[+button.dataset.event];
          history.close();
          if (e.document === "rules" && evidence.revealRules()) return;
          if (e.document === "payroll" && evidence.revealSteps(2,e.step))return;
          if (e.document === "audit" && evidence.revealSteps(3,e.step))return;
          evidence.reveal(e.key || Docs.evidence?.(e.focus)?.key, e.focus);
        }),
    );
  }
  const update = (event) => {
    if (event.detail.code === code && history.open) render();
  };
  byId("workLog").onclick = () => {
    render();
    history.showModal();
    window.addEventListener("office:progress", update);
    history.onclose = () =>
      window.removeEventListener("office:progress", update);
  };
  const close = evidence.close;
  evidence.close = () => {
    window.removeEventListener("office:progress", update);
    close();
  };
}
function workReply() {
  return `<div class="work-choices"></div>
    <form id="workInput"><input type="text" aria-label="回复阿岚" placeholder="回复阿岚…" autocomplete="off" maxlength="150">
      <button aria-label="发送给阿岚">${icon("send")}</button>
    </form>`;
}
function paintReply(code, session, evidence) {
  const p = ProjectFlow.project(code);
  const actions = main.querySelector(".work-choices");
  actions.replaceChildren();
  function choice(text, fn) {
    const b = document.createElement("button");
    b.textContent = text;
    b.onclick = fn;
    actions.append(b);
  }
  if (!p.started) {
    if (p.chooseProject) {
      choice("核算" + p.name + "工资", () =>
        session.answer("帮我算一下" + p.name + "的工资"),
      );
      choice("暂不安排", () => session.answer("暂不安排"));
    }
  } else if (p.waiting) {
    const q = ProjectFlow.question(code);
    choice(q.confirm, () => session.answer(q.confirm));
    choice("查看依据", () => {
      const target = ProjectFlow.evidence?.(code);
      evidence.reveal(target?.key || q.doc, target?.focus, "decision");
    });
    if (code === "A" && q.doc === "meals" && !p.decisions?.meals)
      choice("核对凭证", () =>
        RawRecognition.open({results:true, issueCell:"G13"}),
      );
    if (!p.held) choice("先暂停", () => session.answer("先暂停"));
  } else {
    choice(p.done ? "查看工资表" : "查看当前资料", () =>
      evidence.reveal(p.done ? "salary" : ProjectFlow.primary(code)),
    );
    if (p.done) choice("核算报告", () => evidence.revealSteps(3));
  }
  const form = byId("workInput");
  form.elements[0].placeholder = p.started
    ? "回复阿岚…"
    : "帮我算一下" + p.name + "的工资";
  form.onsubmit = (event) => {
    event.preventDefault();
    const q = form.elements[0].value.trim();
    if (!q) return;
    form.reset();
    session.answer(q);
  };
}

// Questions are tied to a role and its supporting document. Manager decisions
// always go through the secretary, including when viewing a different desk.
const deskQuestions = {
  A: [
    [
      "资料覆盖了多少人？",
      "11 人的 31 日考勤共 61 个夜班，另有 12 笔用餐记录。用餐表第 12、13 行的脱敏编号相同，分别记录当期和跨期餐费。",
      "attendance",
    ],
    [
      "餐费按哪条规则处理？",
      "第 14、16 条要求看 G 列个人缴纳，H 列是独立餐补。跨期 104 元单独核对，不改变当月应发。",
      "rules",
    ],
    [
      "应发怎么算？",
      "模拟应发合计 50,105 元。基本工资加三项考核和夜餐，减质量扣款及休假扣减，再加同岗核增。61 个夜班按每班 15 元计 915 元。",
      "salary",
    ],
    [
      "104 元从哪来？",
      "用餐表第 13 行 G 列模拟补扣 104 元，上一行当期为 84 元。两行个人缴纳合计 188 元，独立餐补不计入。",
      "review",
    ],
  ],
  B: [
    [
      "薪资表覆盖多少人？",
      "领航表第 18 至 269 行共 252 个工号。另有 7 名驻场，合并后共 259 人。I 列是文字岗位，BP 列是岗位津贴。",
      "attendance",
    ],
    [
      "保障和延付如何处理？",
      "需补差时先取消延付，再计算差额。主任保障 5,000 元，中途入离职不补差。半年绩效 BU 仅展示，BD 不在岗不重复扣款。",
      "rules",
    ],
    [
      "驻场工资怎么算？",
      "驻场月工资基础的 F 列共 7 人，标准合计 37,465 元。按满月、G 列延付为 0 模拟，不能把打包服务费用作工资。",
      "onsite",
    ],
    [
      "哪几笔延付有差异？",
      "CG 列有 91 人延付 45,500 元，参考 Y 列为 85 人、42,500 元。6 笔各 500 元对应空白，需进一步核实。",
      "review",
    ],
  ],
  C: [
    [
      "哪些考勤未核实？",
      "14 张转录覆盖 21 人，原图 6 序号 6 单独保留。C-012 缺少可确认的原图，暂用独立补漏表核对，不能认领这条疑行。",
      "attendance",
    ],
    [
      "缺勤按什么规则折算？",
      "按 21.75 天折算日工资。法定加班计 3 倍，事假扣 1 倍。病假扣 20% 为模拟口径，原文字段仍待确认。",
      "rules",
    ],
    [
      "基础工资是多少？",
      "19 人有基础表，另 3 人仅有模拟标准。22 人基础合计 91,320 元，C-012 的零标准仍待核实，尚不能确定应发。",
      "salary",
    ],
    [
      "费用分表有重复吗？",
      "9 月汇总 B10 与 B11 同名，23 行对应 22 个唯一姓名。后勤 6 人、形式外包 16 人，保留分行并核对。",
      "review",
    ],
  ],
};

function mountDesk(code, role, key) {
  const project = ProjectFlow.project(code);
  const [id, name, job, tone] = roles[role];

  const report = ProjectFlow.reports(code)[role];
  const saved = deskCache(code, role);
  const initial = history.state?.sheet || key || saved.key || report[2];
  main.innerHTML = `<section id="desk" class="work-page" style="--tone:${tone}">
    ${workBar(code)}
    <div class="work-columns">
      <section class="desk-side">
        <div class="work-profile" data-actor="${role}" role="button" tabindex="0" aria-expanded="false" aria-haspopup="dialog" aria-label="展开${name}的岗位对话">
          <div><small id="workState"></small><h1>${name}</h1><span>${job}</span></div>
        </div>
        <div id="workPeers">${roles.map(([, n, r], i) => `<button data-role="${i}" aria-pressed="${i === role}">${n}<small>${r.slice(0, 2)}</small></button>`).join("")}</div>
        <div class="work-discussion">
          <div class="task-line"><b id="assignment"></b><button id="taskFile">工作资料 ${icon("arrow")}</button></div>
          <div id="dialogue" role="log"></div>
          <button class="desk-ask">${icon("chat")}${deskQuestions[code][role][0]}</button>
          ${workReply()}
        </div>
      </section>
      ${evidencePane()}
    </div>
    <dialog id="deskChat" aria-label="${name} · ${job}"><button id="foldDeskChat">${icon("back")}返回工位</button></dialog>
  </section>`;
  const actor = EmployeeDesk.make(id, { name, state: "work" }, true);
  deskActors.set(role, actor);
  main.querySelector(".work-profile").append(actor.el);
  actor.until = performance.now() + 750;
  const evidence = workEvidence(code, role, initial);
  deskOperations(code, role, evidence);
  const flowLink = document.createElement("button");
  flowLink.textContent = "项目进度";
  flowLink.onclick = () => Office.flow(code);
  byId("workLog").before(flowLink);
  const profile = main.querySelector(".work-profile"),
    side = profile.parentElement;
  const chat = byId("deskChat"),
    input = byId("workInput").elements[0];
  const log = byId("dialogue");
  let scrollYBefore = 0;
  input.value = saved.draft || "";
  input.oninput = () => deskCache(code, role, { draft: input.value });
  input.form.addEventListener("submit", () =>
    deskCache(code, role, { draft: "" }),
  );
  function toggleChat() {
    const expand = !chat.open;
    const bottom = log.scrollHeight - log.scrollTop - log.clientHeight;
    profile.setAttribute("aria-expanded", expand);
    profile.setAttribute(
      "aria-label",
      (expand ? "收起" : "展开") + name + "的岗位对话",
    );
    if (expand) {
      scrollYBefore = window.scrollY;
      chat.append(side);
      chat.showModal();
      input.focus({ preventScroll: true });
    } else {
      chat.close();
      byId("sourceModal").parentElement.prepend(side);
      window.scrollTo(0, scrollYBefore);
      profile.focus({ preventScroll: true });
    }
    log.scrollTop = log.scrollHeight - log.clientHeight - bottom;
  }
  profile.onclick = toggleChat;
  profile.onkeydown = (event) => {
    if (["Enter", " "].includes(event.key)) {
      event.preventDefault();
      toggleChat();
    }
  };
  chat.oncancel = (event) => {
    event.preventDefault();
    toggleChat();
  };
  byId("foldDeskChat").onclick = toggleChat;
  const reveal = evidence.reveal;
  evidence.reveal = (...args) => {
    if (chat.open) toggleChat();
    reveal(...args);
  };
  main.querySelectorAll("#workPeers button").forEach((btn, i) => {
    btn.onclick = () => {
      if (i === role) return;
      Office.desk(
        code,
        i,
        deskCache(code, i).key || ProjectFlow.reports(code)[i][2],
      );
    };
  });
  byId("taskFile").onclick = () =>
    evidence.reveal(ProjectFlow.reports(code)[role][2]);
  const [sample, info, source] = deskQuestions[code][role];
  const previewQuestion = "有哪些工作资料？";
  const previewInfo = Docs.list(code)
    .filter((d) => d.role === role)
    .map((d) => d.title)
    .join("、");
  const preview = () =>
    !project.started ||
    (project.active && project.phase < 0) ||
    (!project.done && role > project.role);
  function paintLocalProgress(event) {
    const local = !project.waiting && event?.detail;
    const [metric, detail] = ProjectFlow.reports(code)[role];
    const state = local?.running
      ? "working"
      : ProjectFlow.actorState(code, role);
    byId("workState").textContent =
      local?.status || ProjectFlow.roleState(code, role);
    byId("assignment").textContent = local?.title || detail + " · " + metric;
    profile.dataset.state = state;
    byId("workPeers").querySelector('[data-role="0"]').dataset.state = state;
    actor.person.state = state === "working" ? "work" : "idle";
    actor.chat = state === "waiting";
  }
  if (role === 0)
    byId("evidence").addEventListener("intake:local", paintLocalProgress);
  const session = ProjectFlow.connect(code, () => {
    const [metric, detail] = ProjectFlow.reports(code)[role];
    byId("assignment").textContent = detail + " · " + metric;
    byId("workState").textContent = ProjectFlow.roleState(code, role);
    const state = ProjectFlow.actorState(code, role);
    main.querySelector(".work-profile").dataset.state = state;
    main.querySelectorAll("#workPeers button").forEach((button, i) => {
      button.dataset.state = ProjectFlow.actorState(code, i);
      button.style.setProperty("--tone", roles[i][3]);
    });
    actor.person.state = state === "working" ? "work" : "idle";
    actor.chat = state === "waiting";
    main.querySelector(".desk-ask").innerHTML =
      icon("chat") + (preview() ? previewQuestion : sample);
    const log = byId("dialogue");
    log.innerHTML = project.messages
      .map(
        ({ from, text }) =>
          `<div class="${from === "我" ? "outgoing" : ""}"><b>${safe(from)}</b><p>${safe(text)}</p></div>`,
      )
      .join("");
    if (!project.messages.length)
      log.innerHTML = `<div><b>阿岚</b><p>${safe(ProjectFlow.prompt(code))}</p></div>`;
    log.scrollTop = log.scrollHeight;
    paintReply(code, deskSession, evidence);
    evidence.syncDesk();
  });
  const deskSession = {
    answer(raw) {
      const text = raw.trim();
      if (!text) return;
      const intent = Office.intent(text);
      if (intent.payroll || intent.dateMismatch) return session.answer(text);
      if (
        text === sample ||
        text === previewQuestion ||
        /哪些|多少|凭据|依据|怎么算|如何|什么|怎么|明细|为何|为什么|哪来|覆盖|哪几|哪条|[?？]/.test(
          text,
        )
      ) {
        Office.save(code, {
          messages: [
            ...project.messages,
            { from: "我", text },
            {
              from: name,
              text: preview() ? "我的工作资料包括" + previewInfo + "。" : info,
            },
          ],
        });
        evidence.reveal(
          preview() ? ProjectFlow.reports(code)[role][2] : source,
        );
        session.render();
        return;
      }
      session.answer(text);
    },
  };
  main.querySelector(".desk-ask").onclick = () =>
    deskSession.answer(preview() ? previewQuestion : sample);
  session.render();
  return () => {
    session.close();
    evidence.close();
  };
}

// These selectors point to the loaded, de-identified records. No decisions
// or payroll fields are changed by a source lookup, filter or comparison.
function deskOperations(code, role, evidence) {
  const bar = byId("roleActions"),
    drawer = byId("evidenceDetail"),
    area = byId("sourceTable");
  const data = (key) => Docs.data(code, key);
  const read = () => data(evidence.current());
  const display = (value) => (value == null ? "未填写" : money(value));
  const keyOf = (record) => record?.[1];
  const pane = byId("evidence");
  const names = ["资料核对", "计薪规则", "工资明细", "差异复核"];
  byId("workHeading").textContent = names[role];
  bar.hidden = false;
  const mem = deskCache(code, role);
  function button(parent, label, action) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.onclick = action;
    parent.append(b);
    return b;
  }
  const tool = (label, action) => button(bar, label, action);
  function close() {
    drawer.hidden = true;
    drawer.replaceChildren();
  }
  function show(title, copy, links = []) {
    drawer.innerHTML = `<div class="trace-title"><b>${safe(title)}</b><button aria-label="关闭详情">${icon("close")}</button></div>
      <div class="trace-text">${safe(copy)}</div><div class="trace-links"></div>`;
    drawer.querySelector("button").onclick = close;
    const linksEl = drawer.querySelector(".trace-links");
    for (const [label, action] of links) button(linksEl, label, action);
    drawer.hidden = false;
    drawer.scrollTop = 0;
  }
  function view(key, filter, focus) {
    close();
    // A deliberate lookup before the secretary reports a finding selects
    // the source cell without marking it as a pending decision.
    if (
      typeof focus === "string" &&
      !ProjectFlow.project(code).decisions[focus] &&
      ProjectFlow.evidence(code)?.focus !== focus
    ) {
      const rows = data(key).rows;
      const [rowIndex, column] = {
        meals: () => [rows.findIndex((row) => row[0] === 13), 6],
        onsite: () => [0, 3],
        deferred: () => [
          rows.findIndex((row) => row[2] > 0 && row[3] == null),
          3,
        ],
        unassigned: () => [
          rows.findIndex((row) => row[0] === 6 && row[2] === 6),
          1,
        ],
        missing: () => [0, 2],
      }[focus]();
      focus = { key, rowIndex, column };
    }
    evidence.open(key, focus, true);
    const select = area.querySelector(".pd-filter");
    if (
      select &&
      filter !== undefined &&
      Array.from(select.options).some((o) => o.value === filter)
    ) {
      select.value = filter;
      select.dispatchEvent(new Event("change"));
    }
  }
  function source() {
    const d = read();
    show(d.title + " · " + d.rows.length + " 行", d.source + "\n" + d.note);
  }
  function inspect() {
    const d = read();
    const count = d.rows.filter((row) => row.some((v) => v == null)).length;
    const fields = d.columns.filter((_, i) =>
      d.rows.some((row) => row[i] != null && row[i] !== ""),
    );
    show(
      "识别字段 · " + fields.length + " / " + d.columns.length + " 列",
      fields.slice(0, 13).join(" · ") +
        (fields.length > 13 ? " 等" : "") +
        "\n" +
        count +
        " 行含未转录或未提供的字段。空白与零值分别保留。",
    );
  }
  function audit() {
    if (code === "A") {
      const meals = data("meals").rows,
        additional = meals.find((row) => String(row[2]).includes("跨期"));
      if (!additional) return source();
      const normal = meals.find(
        (row) => row[1] === additional[1] && row[2] === "当期",
      );
      if (!normal) return source();
      const affected = normal[1];
      show(
        affected + " · 两笔个人餐费",
        `当期 G${normal[0]}　${display(normal[6])}　＋　跨期 G${additional[0]}　${display(additional[6])}　＝　${display(normal[6] + additional[6])}\n个人缴纳与 H 列餐补分开，不改变模拟应发。`,
        [
          ["用餐表 G" + additional[0], () => view("meals", undefined, "meals")],
          [
            "核对应发",
            () =>
              view("salary", undefined, {
                key: "salary",
                id: affected,
                column: 3,
              }),
          ],
        ],
      );
    } else if (code === "B") {
      const rows = data("review").rows;
      const changed = rows.filter((r) => r[2] !== (r[3] || 0));
      const sum = (i) => rows.reduce((s, r) => s + (r[i] || 0), 0);
      show(
        "原表与参考表 · " + changed.length + " 笔差异",
        "CG 延付 " +
          display(sum(2)) +
          "　/　Y 参考延付 " +
          display(sum(3)) +
          "　/　相差 " +
          display(sum(2) - sum(3)) +
          "\n参考列空白不能证明已取消延付。点击编号核对两张表。",
        changed.map((r) => [
          r[1],
          () =>
            view("salary", undefined, { key: "salary", id: r[1], column: 4 }),
        ]),
      );
    } else {
      const [summary, logistics, outsourced] = data("review").rows;
      show(
        "9 月费用表 · 8 月工资所属期",
        [summary, logistics, outsourced]
          .map((r) => r[0] + "　" + r[2])
          .join("\n"),
        [
          [
            "查看汇总",
            () =>
              view("review", undefined, {
                key: "review",
                rowIndex: 0,
                column: 2,
              }),
          ],
          ["核实补漏", () => view("missing", undefined, "missing")],
          ["核查基础标准", () => view("salary", "无基础表")],
        ],
      );
    }
  }
  function amount({ key, row, column, source: origin, coordinate }) {
    const d = data(key);
    if (!row || !d.amount?.includes(column)) return;
    const id = keyOf(row),
      value = row[column];
    const title = id + "　" + d.columns[column] + "　" + display(value);
    const links = [];
    let note = d.note;
    if (key === "salary" && code === "A") {
      const [
        ,
        ,
        ,
        gross,
        basic,
        perf,
        quality,
        safety,
        night,
        deduction,
        absence,
        added,
      ] = row;
      const terms = [
        basic,
        perf,
        quality,
        safety,
        night,
        deduction,
        absence,
        added,
      ];
      const shown =
        terms.every((v) => typeof v === "number") &&
        Math.round(
          (basic +
            perf +
            quality +
            safety +
            night -
            deduction -
            absence +
            added) *
            100,
        ) === Math.round(gross * 100);
      note = `考勤第 ${row[0]} 行 · 主数据第 ${row[12]} 行 · 原表对账 G${row[13]}　${display(row[14])}`;
      if (shown)
        note +=
          "\n" +
          terms
            .map(
              (n, i) =>
                (i === 0 ? "" : i === 5 || i === 6 ? " − " : " + ") +
                d.columns[i + 4] +
                " " +
                n,
            )
            .join("") +
          " = " +
          display(gross);
      else note += "\n分项与应发尚未核平。";
      links.push([
        "考勤原行",
        () =>
          view("attendance", undefined, { key: "attendance", id, column: 3 }),
      ]);
      if (deduction)
        links.push([
          "质量扣款",
          () =>
            view("deductions", undefined, { key: "deductions", id, column: 2 }),
        ]);
    } else if (key === "salary" && code === "B") {
      const onsite = row[2] === "驻场";
      const input = onsite ? "onsite" : "attendance";
      note = `费用表 X${row[6]}　${display(row[3])} 为参考应发。\n${onsite ? "驻场月工资基础" : "单位薪资原表"}第 ${row[0]} 行　${onsite ? "固定月薪" : "BH 底薪"} ${display(row[13])}　${onsite ? "G 模拟延付" : "CG 延付"} ${display(row[4])}　参考 Y ${display(row[5])}`;
      if (!onsite)
        note += `　当月绩效 ${display(row[16])}　缺勤应扣 O ${display(row[11])}。半年绩效仅供查看。`;
      links.push(
        [
          "查看基础行",
          () =>
            view(input, undefined, {
              key: input,
              id,
              column:
                column === 4 ? (onsite ? 4 : 16) : Math.max(3, column - 10),
            }),
        ],
        [
          "延付对照",
          () => view("review", undefined, { key: "review", id, column: 2 }),
        ],
      );
    } else if (key === "salary" && code === "C") {
      note = `模拟基础 C${row[0]}　${display(row[2])}　原始标准 ${row[4] ? "B" + row[4] + " " + display(row[5]) : "未提供"}　费用参考 ${row[6]}\n${row[3]}。此处仅核对基础标准，应发金额待确认。`;
      if (row[3] === "缺原图")
        links.push(["独立补漏", () => view("missing", undefined, "missing")]);
      else
        links.push([
          "考勤转录",
          () =>
            view("attendance", undefined, { key: "attendance", id, column: 1 }),
        ]);
    } else if (key === "onsite") {
      note = `基础表 F${row[0]}　${display(row[3])}　G${row[0]} 延付 ${display(row[4])}　费用表 X${row[6]}　${display(row[7])}\n满月与零延付均为模拟假设。`;
      links.push([
        "全员薪资对照",
        () => view("salary", undefined, { key: "salary", id, column: 3 }),
      ]);
    } else if (code === "B" && key === "review") {
      note = `${row[4] === "驻场模拟" ? "驻场模拟 G" : "原表 CG"}${row[0]}　${display(row[2])}　参考 Y${row[5]}　${display(row[3])}\n${row[4]}。参考延付无值时保留空白。`;
      links.push([
        "全员薪资对照",
        () => view("salary", undefined, { key: "salary", id, column: 4 }),
      ]);
    }
    links.push(["查看来源", source]);
    if (coordinate && origin) note = origin + " · " + coordinate + "\n" + note;
    show(title, note, links);
  }
  if (role === 0) {
    tool("查看来源", source);
    tool("识别字段", inspect);
    const [label, key, filter] = {
      A: ["筛跨期餐费", "meals", "跨期人员"],
      B: ["筛缺勤记录", "attendance", "有缺勤"],
      C: ["筛待归属", "attendance", "待归属"],
    }[code];
    tool(label, () => view(key, filter));
    tool("全部记录", () => view(evidence.current(), ""));
  }
  if (role === 1) {
    const d = data("rules");
    const select = document.createElement("select");
    select.setAttribute("aria-label", "选择计薪条款");
    d.rows.forEach((row) => select.add(new Option(row[1], row[1])));
    if (mem.clause && d.rows.some((row) => row[1] === mem.clause))
      select.value = mem.clause;
    bar.append(select);
    const mapping = {
      A: [
        ["岗位人员", "salary", ""],
        ["考核工资适用人员", "rooms", ""],
        ["有夜班人员", "attendance", "有夜班"],
        ["有年休人员", "attendance", "有年休"],
        ["有休假扣减人员", "salary", "有休假扣减"],
        ["用餐人员", "meals", ""],
      ],
      B: [
        ["单位原表人员", "attendance", ""],
        ["有缺勤人员", "attendance", "有缺勤"],
        ["涉及补差人员", "salary", "补差"],
        ["驻场人员", "onsite", ""],
        ["费用表个人扣款", "salary", ""],
      ],
      C: [
        ["已转录人员与待归属行", "attendance", ""],
        ["法定加班、事假记录", "attendance", ""],
        ["有病假记录的人员", "attendance", ""],
        ["原图转录范围", "attendance", ""],
        ["后勤与形式外包", "review", ""],
      ],
    }[code];
    const rule = () => {
      const i = select.selectedIndex;
      const [scope, target, filter] = mapping[i];
      const [basis, title, text] = d.rows[i];
      deskCache(code, role, { clause: title });
      view("rules", undefined, { key: "rules", rowIndex: i, column: 2 });
      show(basis + " · " + title, text + "\n适用范围　" + scope, [
        [data(target).title, () => view(target, filter)],
      ]);
    };
    select.onchange = rule;
    tool("适用范围", rule);
    tool("关联标准", () => {
      const [, target, filter] = mapping[select.selectedIndex];
      view(target, filter);
    });
    tool("规则来源", () => {
      view("rules");
      source();
    });
  }
  if (role === 2) {
    const groups = {
      A: [
        ["模拟应发", "salary", ""],
        ["质量扣款", "salary", "有扣款"],
        ["休假扣减", "salary", "有休假扣减"],
      ],
      B: [
        ["参考应发", "salary", ""],
        ["驻场月薪", "onsite", ""],
        ["补差", "salary", "补差"],
        ["延付差异", "salary", "延付差异"],
      ],
      C: [
        ["模拟基础", "salary", ""],
        ["无基础表", "salary", "无基础表"],
        ["零标准", "salary", "零标准"],
      ],
    }[code];
    const groupsUI = groups.map(([label, key, filter]) =>
      tool(label, () => view(key, filter)),
    );
    const updateGroup = () => {
      const chosen = area.querySelector(".pd-filter")?.value || "";
      const key = area.querySelector(".pd-file")?.value;
      groupsUI.forEach((btn, i) =>
        btn.setAttribute(
          "aria-pressed",
          groups[i][1] === key && groups[i][2] === chosen,
        ),
      );
    };
    area.addEventListener("change", updateGroup, true);
    area.addEventListener("work:sheet", updateGroup);
    updateGroup();
    const hint = document.createElement("span");
    hint.textContent = "点金额看来源";
    bar.append(hint);
  }
  if (role === 3) {
    tool("对比差异", audit);
    const targets = {
      A: [["餐费原行", "meals"]],
      B: [
        ["延付差异", "deferred"],
        ["驻场标准", "onsite"],
      ],
      C: [
        ["疑行转录", "unassigned"],
        ["独立补漏", "missing"],
      ],
    }[code];
    targets.forEach(([label, issue]) =>
      tool(label, () => view(Docs.evidence(issue).key, undefined, issue)),
    );
    tool("复核表", () => view("review", ""));
  }
  area.addEventListener("docs:cell", (e) => amount(e.detail));
  area.addEventListener("docs:change", close);
  pane.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !drawer.hidden && !byId("sourceModal").open) {
      e.preventDefault();
      close();
    }
  });
}
