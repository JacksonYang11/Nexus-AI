import test from "node:test";
import assert from "node:assert/strict";
import {officeNotice,officeTasks,orderTasks,day} from "../src/officeTasks.js";

const month="2026-08";
const rows=["A","B","C"].map(code=>({code,month}));
const projects=rows.map(({code},i)=>({code,started:true,period:month,role:0,journal:[{at:1+i}]}));

test("running cards stay in order as logs arrive and can rotate independently",()=>{
  const tasks=officeTasks(rows,projects);
  assert.deepEqual(tasks.map(t=>t.code),["A","B","C"]);
  assert.deepEqual(orderTasks(tasks,tasks[2].id).map(t=>t.code),["C","A","B"]);
  assert.deepEqual(tasks.map(t=>t.code),["A","B","C"]);
});

test("new client, rule change and payroll coexist, including different months for A",()=>{
  const clients=[rows[0],{...rows[1],setup:{},configured:false},{...rows[2],ruleDraft:{stage:"review"}}];
  const tasks=officeTasks(clients,[projects[0],{...projects[0],period:"2026-09",awaitingSource:true}]);
  assert.equal(new Set(tasks.map(t=>t.id)).size,4);
  assert.deepEqual(new Set(tasks.map(t=>t.type)),new Set(["月度算薪","新建公司","修改规则"]));
  assert.equal(tasks.filter(t=>t.status==="waiting").length,2);
});

test("only completed jobs leave the office at 24 hours",()=>{
  const jobs=[{...projects[0],archived:true,archivedAt:20},{...projects[1],waiting:true},{...projects[2],held:true}];
  assert.deepEqual(officeTasks(rows,jobs,day+19).map(t=>t.status),["waiting","paused","done"]);
  assert.deepEqual(officeTasks(rows,jobs,day+20).map(t=>t.status),["waiting","paused"]);
});

test("rule handoffs track the submitted edition across return and resubmission, not the selected payroll month",()=>{
  const row={...rows[0],versions:[{version:1}]};
  const receipt={stage:"review",at:10,submittedBy:"业务员",changeReason:"夜餐补助"};
  const task=(draft,month="2026-08")=>officeTasks([{...row,month,ruleDraft:draft}],[],day)[0];
  const submitted=task(receipt);
  assert.equal(submitted.edition,2);
  assert.equal(submitted.stage,"规则待审核");
  assert.match(submitted.detail,/夜餐补助/);
  const returned=task({...receipt,stage:"returned",reason:"请补充适用人员",at:20},"2026-09");
  assert.equal(returned.id,submitted.id);
  assert.equal(returned.detail,"请补充适用人员");
  assert.equal(returned.stage,"规则已退回");
  const amended=task({...receipt,returns:[receipt],at:35});
  assert.equal(amended.stage,"已重新提交");
  assert.equal(amended.id,returned.id);
  row.versions.push({version:2,at:60,operator:"经理",effectiveDate:"2026-09-01"});
  const published=task();
  assert.equal(published.id,submitted.id);
  assert.equal(published.status,"done");
  assert.match(published.detail,/2026-09-01/);
  assert.equal(officeTasks([row],[],day+60).length,0);
});

test("rule checks stay on the rail and each submission or return notifies only its recipient",()=>{
  const task=ruleDraft=>officeTasks([{code:"A",versions:[{version:1}],ruleDraft}],[])[0];
  for(let i=0;i<=6;i++) {
    const checking=task({checking:true,at:10+i,items:Array(i).fill({status:"confirmed"})});
    assert.equal(checking.status,"waiting");
    for(const role of ["sales","manager"]) assert.equal(officeNotice(checking,role),undefined);
  }
  const first=task({stage:"review",submittedAt:21,at:22});
  const returned=task({stage:"returned",submittedAt:21,at:23});
  const second=task({stage:"review",submittedAt:24,at:25});
  assert.equal(officeNotice(first,"manager"),21);
  assert.equal(officeNotice(first,"sales"),undefined);
  assert.equal(officeNotice(returned,"manager"),undefined);
  assert.equal(officeNotice(returned,"sales"),23);
  assert.equal(officeNotice(second,"manager"),24);
});
