import test from "node:test";
import assert from "node:assert/strict";
import { noticesFor } from "../src/accounts.js";
import { boardRows, dispatchBatch, readProfiles } from "../src/boardState.js";
import { tasksFor } from "../src/insights.js";

Object.defineProperty(globalThis, "localStorage", {value: {getItem: () => null}});

const september = "2026-09";
const august = "2026-08";
const sales = {id:"sales"};
const manager = {id:"manager"};
const project = (period, state) => ({code:"A", name:"A 公司", period, count:11, ...state});

test("September keeps the directory complete and only offers A for payroll", () => {
  const projects = { A:project(september), B:{code:"B"}, C:{code:"C"} };
  const rows = boardRows(september, projects, readProfiles());
  assert.equal(rows.length,32);
  assert.deepEqual(rows.filter(r=>r.project).map(r=>r.code),["A"]);
  assert.equal(rows[0].payroll.period,september);
  const dispatched = [];
  dispatchBatch(september,["A","B","C"],{projects,dispatch:code=>dispatched.push(code)});
  assert.deepEqual(dispatched,["A"]);
  projects.A = project(september,{started:true,prechecking:true});
  let row = boardRows(september, projects, [])[0];
  assert.equal(row.owner,"小审");
  assert.deepEqual(tasksFor(row,sales),[]);
  projects.A = project(september,{started:true,awaitingInput:true});
  row = boardRows(september, projects, [])[0];
  assert.equal(tasksFor(row,sales)[0].action,"核对资料");
  assert.deepEqual(tasksFor(row,manager),[]);
});

test("notices locate each month's current A batch and preserve rule history links", () => {
  const rows = [{code:"A",name:"A 公司",versions:[{version:2,at:10,submittedAt:9}]}];
  const periods = [august,september].map((period,i)=>({
    project:project(period,{started:true,done:true,reviewSubmittedAt:1234}), batch:i+1,
  }));
  const notices = account => noticesFor(account,rows,{},periods);
  const pending = notices(manager);
  assert.equal(new Set(pending.map(item=>item.id)).size,2);
  assert.match(pending.find(n=>n.period===september).detail,/第 2 批/);
  Object.assign(periods[1].project,{done:false,awaitingInput:true});
  periods[1].batch++;
  assert.deepEqual(notices(manager).map(item=>item.period),[august]);
  assert.match(notices(sales).find(n=>n.period===september).detail,/第 3 批/);
  assert.deepEqual(notices(sales).find(n=>n.destination==="rules").focus,{version:2});
});
