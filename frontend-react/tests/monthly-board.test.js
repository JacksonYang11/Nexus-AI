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
  const pending = notices(sales).filter(item=>!item.completed);
  assert.ok(notices(manager).every(item=>item.completed));
  assert.equal(new Set(pending.map(item=>item.id)).size,2);
  assert.match(pending.find(n=>n.period===september).detail,/第 2 批/);
  Object.assign(periods[1].project,{done:false,awaitingInput:true});
  periods[1].batch++;
  assert.deepEqual(notices(sales).filter(item=>item.title==="待确认归档").map(item=>item.period),[august]);
  assert.match(notices(sales).find(n=>n.period===september).detail,/第 3 批/);
  assert.deepEqual(notices(sales).find(n=>n.destination==="rules").focus,{version:2});
});

test("超过一天仍能从铃铛查阅归档和规则版本",()=>{
  const at=Date.now()-48*60*60*1000;
  const rows=[
    {code:"A",name:"A 公司",versions:[{version:2,at}]},
    {code:"X1",name:"X1",inactive:true,firstNotices:[{month:september,count:3,archivedAt:at+2}]},
  ];
  for (const actor of [sales,manager]) {
    const notices=noticesFor(actor,rows,{A:project(august,{started:true,archived:true,archivedAt:at+1})});
    assert.ok(notices.every(n=>n.completed));
    assert.deepEqual(notices.map(n=>n.at),[at+2,at+1,at]);
    assert.deepEqual(notices.map(n=>n.period),[september,august,undefined]);
    assert.deepEqual(notices.map(n=>n.destination),["payroll","payroll","rules"]);
    assert.equal(notices[2].focus.version,2);
  }
});

test("A 公司更正期间保留前版已完成通知，重新归档后可各自定位",()=>{
  const rows=[{code:"A",name:"A 公司"}], p=project(august,{started:true,awaitingInput:true,journal:[{type:"归档",batch:1,at:30}]});
  const notices=()=>noticesFor(sales,rows,{},[{project:p,batch:2}]);
  assert.equal(notices().find(n=>n.completed).focus.batch,1);
  Object.assign(p,{awaitingInput:false,done:true,archived:true,archivedAt:60});
  p.journal.push({type:"归档",batch:2,at:61});
  assert.deepEqual(notices().map(n=>[n.focus.batch,n.at,n.destination]),[[2,60,"history"],[1,30,"history"]]);
});
