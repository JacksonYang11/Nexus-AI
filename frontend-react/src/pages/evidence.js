import { tabStore } from "../dataStore.js";
// The document widgets own the contents of these stable React mount points.
// A single controller owns focus, navigation through evidence and pause leases.
import { bindFormZoom } from "../shared/form-zoom.js";
import "../styles/form-zoom.css";
import {
  byId, main, roles, reduced, icon, Office, Docs, ProjectFlow, RuleDocument,
  PayrollSteps, AuditSteps, Intake, RawRecognition,
} from "../runtime.js";

// Document selection is per company and workspace. Sheet-level filters,
// scrolling and zoom are managed by Docs, including after a remount.
export function deskCache(code, role, patch) {
  const id = "nexus:workroom:v2:" + code + ":" + role + (ProjectFlow.project(code)?.period === "2026-09" ? ":09" : "");
  try {
    const prior = JSON.parse(tabStore.getItem(id)) || {};
    if (!patch) return prior;
    tabStore.setItem(id, JSON.stringify({ ...prior, ...patch }));
  } catch {}
  return {};
}
export function workEvidence(code, role, initialKey) {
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
      project.period,
      project.journal?.filter(e => e.type === "更正").length,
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
  const ruleButton = byId("toggleRuleDocument");
  const ruleView = byId("ruleDocumentPane");
  let disposeRule,
    rulePinned = false,
    hadRules = false,
    returnRule = false;
  const ready = () => (ProjectFlow.rulesReady?.(code) || (!flow && !project.started && role>=2));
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
  const workPane = byId("roleStepPane");
  const backStep = byId("backToSteps");
  const trail = [];
  let mountedRole, disposeSteps, frozenRole, showingDecision = false;
  const moduleFor = n => n === 2 ? PayrollSteps : AuditSteps;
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
    byId("workInput")?.querySelector("input")?.click();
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
    if(n>=2 && !project.prechecking && !project.awaitingInput && (!flow || project.started))showSteps(n);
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
  const zoom = bindFormZoom(pane, modal, full, expanded => {
    pane.classList.toggle("enlarged", expanded);
    full.innerHTML = icon(expanded ? "close" : "expand") + (expanded ? "收起" : "放大");
    full.setAttribute("aria-expanded", expanded);
    if (expanded) manual("reader");
    else if (lock === "reader") resume.click();
  }, () => {
    // The specialist readers know how to hold their own step timers.
    if (disposeSteps && workPane.querySelector('[data-pay-expand],[data-au="expand"]')) {
      disposeSteps.expand();
      return true;
    }
    if (disposeRule) {
      disposeRule.expand();
      return true;
    }
    return false;
  });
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
  if (code === "A") listen(window, "a:changed", () => {
    if (key) open(key, automatic, true);
  });
  const api = {
    open,
    signal: signal.signal,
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
      if (code === "A") RawRecognition?.close();
      signal.abort();
      zoom.dispose();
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
  if (flow || role === 0) {
    intake = Intake.mount(code, {
      flow,
      pane,
      manual,
      current: api.current,
      open,
    });
  }
  return api;
}
