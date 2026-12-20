import { getAccount } from "./accounts.js";
import { firstStatus, firstNotices } from "./firstPayroll.js";
import { deliveryDeadline } from "./insights.js";
import { recordPublished, recordReview } from "./batchRules.js";
import { useCallback, useLayoutEffect, useMemo, useReducer } from "react";
import { Office, ProjectFlow, Docs } from "./runtime.js";
import { registerRuleSource, checkRule as check, runRuleValidation as validate, publishRules as publish, addProfile, removeProfile, boardRows, DEMO_MONTH, dispatchBatch, startGroup, readProfiles, saveDelivery, reviewRules, storeDraft, storeSetup, month, rememberMonth } from "./boardState.js";

for (const code of ["A","B","C"]) registerRuleSource(code, Docs.ruleSource(code));

function changed() {
  window.dispatchEvent(new Event("office:board"));
}

function setMonth(next) {
  if (rememberMonth(next)) changed();
}

function createCompany(name) {
  const code = addProfile(name, Office.projects);
  changed();
  return code;
}

// Keep the three reusable roster columns in this tab only, never persist an uploaded source file.
const rosters = new Map();
export function deleteCompany(code) {
  const profile = removeProfile(code);
  rosters.delete(code);
  changed();
  return profile;
}

export function saveSetup(code, details, roster) {
  const setup = storeSetup(code, details);
  if (roster !== undefined) rosters.set(code, roster);
  changed();
  return setup;
}

function updateRules(action) {
  return (...args) => {
    const result = action(...args);
    changed();
    return result;
  };
}
export const checkRule = updateRules(check);
export const runRuleValidation = updateRules((code, expected) => {
  const draft = validate(code, expected);
  if (code === "C") recordReview(draft, true);
  return draft;
});
export const publishRules = updateRules((code, expected) => {
  const version = publish(code, expected);
  if (code === "C") recordPublished(version);
  return version;
});

export function saveRuleDraft(code, summary, source, stage, expected, details) {
  const draft = storeDraft(code, summary, source, stage, expected, details);
  changed();
  return draft;
}

export function decideRules(code, expected, reason) {
  const result = reviewRules(code, expected, reason);
  if (code === "C") recordReview(result);
  changed();
  return result;
}

export function setDelivery(code, period, data) {
  if (!Object.hasOwn(Office.projects, code) && !readProfiles().some(row => row.code === code))
    throw new Error("客户不存在");
  const delivery = saveDelivery(code, period, data);
  changed();
  return delivery;
}

export function reviewCompany(code) {
  setMonth(Office.projects[code]?.period || DEMO_MONTH);
  Office.company(code);
}

export const confirmInput = code => month === (Office.projects[code]?.period || DEMO_MONTH) && ProjectFlow.confirmInput(code);
export const archive = code => month === (Office.projects[code]?.period || DEMO_MONTH) && ProjectFlow.archive(code);

// Directory clients own separate monthly records. They never borrow an A/B/C project.
export function withMonthlyStatus(row) {
  if (!row.setup || row.project) return row;
  const first = firstStatus(row);
  const base = {...row, roster:rosters.get(row.code), first, firstNotices:firstNotices(row)};
  if (!first) return base;
  const {state, status, owner, issue, count} = first;
  const result = {...base, state, status, owner, issue, count:count || row.count};
  return {...result, ...deliveryDeadline(result)};
}

export function useBoard() {
  const [revision, refresh] = useReducer(value => value + 1, 0);
  useLayoutEffect(() => {
    const controller = new AbortController();
    for (const name of ["office:progress", "office:board", "a:changed", "storage"])
      window.addEventListener(name, refresh, { signal: controller.signal });
    return () => controller.abort();
  }, []);
  // A board left open overnight must cross the due-date boundary even if
  // no one starts a task. Recalculate the next local midnight after DST.
  const today = new Date().toDateString();
  useLayoutEffect(() => {
    const next = new Date();
    next.setHours(24, 0, 0, 0);
    const timer = setTimeout(refresh, next.getTime() - Date.now());
    return () => clearTimeout(timer);
  }, [today]);
  const selected = month;
  const rows = useMemo(() => boardRows(selected, Office.projects, readProfiles()).map(withMonthlyStatus), [revision, selected]);
  const start = useCallback(codes => {
    if (selected !== month) return [];
    if (getAccount().id === "manager" && codes.length === 1)
      return dispatchBatch(selected, codes, Office);
    return startGroup(selected, codes, Office);
  }, [selected]);
  return { month: selected, setMonth, rows, createCompany, start };
}
