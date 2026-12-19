import { useCallback, useLayoutEffect, useMemo, useReducer } from "react";
import { Office, ProjectFlow } from "./runtime.js";
import { addProfile, removeProfile, boardRows, DEMO_MONTH, dispatchBatch, readProfiles, saveDelivery, reviewRules, storeDraft, storeSetup, month, rememberMonth } from "./boardState.js";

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

export function deleteCompany(code) {
  const profile = removeProfile(code);
  changed();
  return profile;
}

export function saveSetup(code, details) {
  const setup = storeSetup(code, details);
  changed();
  return setup;
}

export function saveRuleDraft(code, summary, source, stage, expected) {
  const draft = storeDraft(code, summary, source, stage, expected);
  changed();
  return draft;
}

export function decideRules(code, expected, reason) {
  const result = reviewRules(code, expected, reason);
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
  setMonth(DEMO_MONTH);
  Office.company(code);
}

export const confirmInput = code => month === DEMO_MONTH && ProjectFlow.confirmInput(code);
export const archive = code => month === DEMO_MONTH && ProjectFlow.archive(code);

export function useBoard() {
  const [revision, refresh] = useReducer(value => value + 1, 0);
  useLayoutEffect(() => {
    const controller = new AbortController();
    for (const name of ["office:progress", "office:board", "storage"])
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
  const rows = useMemo(() => boardRows(selected, Office.projects, readProfiles()), [revision, selected]);
  const start = useCallback(codes =>
    selected === month ? dispatchBatch(selected, codes, Office) : [], [selected]);
  return { month: selected, setMonth, rows, createCompany, start };
}
