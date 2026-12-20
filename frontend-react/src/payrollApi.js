// Local implementation of the payroll service. React consumes Promise results
// and a single workbench snapshot. Keep user files and the roster tab-local.
import { getAccount } from "./accounts.js";
import { firstStatus, firstNotices } from "./firstPayroll.js";
import { deliveryDeadline } from "./insights.js";
import { recordPublished, recordReview } from "./batchRules.js";
import { Office, ProjectFlow, Docs } from "./runtime.js";
import { dataset } from "./localData.js";
import { resetTestData } from "./dataStore.js";
import {
  registerRuleSource, checkRule, runRuleValidation, releaseRules, reviewRules, storeDraft,
  isInactive, disableProfile, clientHistory, addProfile, removeProfile, boardRows, DEMO_MONTH,
  dispatchBatch, startGroup, readProfiles, saveDelivery, storeSetup, month
} from "./boardState.js";

for (const {code} of dataset.clients) registerRuleSource(code,Docs.ruleSource(code));
const rosters = new Map();

function withMonthlyStatus(row) {
  if (!row.setup || row.project) return row;
  const first = firstStatus(row);
  const base = {...row, roster:rosters.get(row.code), first, firstNotices:firstNotices(row)};
  if (!first) return base;
  const {state, status, owner, issue, count} = first;
  const result = {...base, state, status, owner, issue, count:count || row.count};
  return {...result, ...deliveryDeadline(result)};
}

// Events invalidate the same snapshot for the office, company form, bell and
// dashboard. Even a rejected release can have new formula checks to display.
function mutation(save) {
  return async (...args) => {
    try { return await save(...args); }
    finally { window.dispatchEvent(new Event("office:board")); }
  };
}

export const payrollApi = {
  async workbench(period) {
    const records = boardRows(period, Office.projects, readProfiles()).map(withMonthlyStatus);
    const rows = [], inactive = [];
    for (const row of records) {
      const hasRecords = !!row.project?.started || !!row.firstNotices?.length ||
        (row.code === "A" && dataset.monthsA.some(m=>Office.projectAt(m)?.started));
      if (isInactive(row.code)) inactive.push({...row,inactive:true,history:clientHistory(row.code)});
      else rows.push({...row,hasRecords});
    }
    return {month:period,rows,inactive};
  },
  createCompany:mutation(name=>addProfile(name,Office.projects)),
  deleteCompany:mutation(code=>{
    const result = removeProfile(code);
    rosters.delete(code);
    return result;
  }),
  disableCompany:mutation(disableProfile),
  saveSetup:mutation((code,details,roster)=>{
    const result = storeSetup(code,details);
    if (roster !== undefined) rosters.set(code,roster);
    return result;
  }),
  setDelivery:mutation((code,period,data)=>{
    if (!Object.hasOwn(Office.projects,code) && !readProfiles().some(row=>row.code===code))
      throw new Error("客户不存在");
    return saveDelivery(code,period,data);
  }),
  saveRuleDraft:mutation(storeDraft),
  checkRule:mutation(checkRule),
  runRuleValidation:mutation((code,expected)=>{
    const draft = runRuleValidation(code,expected);
    if (code === "C") recordReview(draft,true);
    return draft;
  }),
  decideRules:mutation((code,expected,reason)=>{
    const result = reviewRules(code,expected,reason);
    if (code === "C") recordReview(result);
    return result;
  }),
  publishRules:mutation((code,expected)=>{
    const version = releaseRules(code,expected);
    if (code === "C") recordPublished(version);
    return version;
  }),
  start:mutation((period,codes)=>{
    if (period !== month) return [];
    if (getAccount().id === "manager" && codes.length === 1)
      return dispatchBatch(period,codes,Office);
    return startGroup(period,codes,Office);
  }),
  confirmInput:mutation(code=>month === (Office.projects[code]?.period || DEMO_MONTH) && ProjectFlow.confirmInput(code)),
  archive:mutation(code=>month === (Office.projects[code]?.period || DEMO_MONTH) && ProjectFlow.archive(code)),
  async resetTestData() {
    await resetTestData();
    rosters.clear();
  },
};
