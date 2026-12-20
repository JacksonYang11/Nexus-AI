import { useSyncExternalStore } from "react";
import { Office } from "./runtime.js";
import { month, rememberMonth, DEMO_MONTH } from "./boardState.js";
import { payrollApi } from "./payrollApi.js";
import { isBusinessKey } from "./dataStore.js";

export const {createCompany,deleteCompany,disableCompany,saveSetup,setDelivery,checkRule,
  runRuleValidation,publishRules,saveRuleDraft,decideRules,confirmInput,archive} = payrollApi;

function setMonth(next) {
  if (rememberMonth(next)) window.dispatchEvent(new Event("office:board"));
}
export function reviewCompany(code) {
  setMonth(Office.projects[code]?.period || DEMO_MONTH);
  Office.company(code,"payroll",{collaborate:true});
}

async function load() {
  const result = await payrollApi.workbench(month);
  return {...result,setMonth,createCompany,start:codes=>payrollApi.start(result.month,codes)};
}

// Keep the previous screen mounted during a refresh. A slower answer for a
// previous account or month must never overwrite a newer one.
let snapshot = await load();
let revision = 0, queued = false, midnight;
const subscribers = new Set();
function refresh(event) {
  if (event?.type === "storage" && event.key && !isBusinessKey(event.key)) return;
  revision++;
  if (queued) return;
  queued = true;
  queueMicrotask(async () => {
    const id = revision;
    queued = false;
    try {
      const next = await load();
      if (id !== revision) return;
      snapshot = next;
    } catch (error) {
      if (id !== revision) return;
      snapshot = {...snapshot,error};
    }
    subscribers.forEach(fn=>fn());
  });
}
function nextDay() {
  const next = new Date();
  next.setHours(24,0,0,0);
  midnight = setTimeout(()=>{refresh();nextDay()},next.getTime()-Date.now());
}
const events = ["office:progress","office:board","a:changed","storage"];
function subscribe(fn) {
  subscribers.add(fn);
  if (subscribers.size === 1) {
    events.forEach(name=>window.addEventListener(name,refresh));
    nextDay();
    refresh();
  }
  return () => {
    subscribers.delete(fn);
    if (!subscribers.size) {
      events.forEach(name=>window.removeEventListener(name,refresh));
      clearTimeout(midnight);
    }
  };
}
const current = () => snapshot;
export const useBoard = () => useSyncExternalStore(subscribe,current);
