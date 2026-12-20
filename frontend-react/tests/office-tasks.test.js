import test from "node:test";
import assert from "node:assert/strict";
import {noticesFor} from "../src/accounts.js";
import {officeNotice,officeTasks,orderTasks,wheelSlots,day} from "../src/officeTasks.js";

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
  const tasks=officeTasks(clients,[projects[0],{...projects[0],period:"2026-09",awaitingSource:true}],100);
  assert.equal(new Set(tasks.map(t=>t.id)).size,4);
  assert.deepEqual(new Set(tasks.map(t=>t.type)),new Set(["月度算薪","新建公司","修改规则"]));
  assert.equal(tasks.filter(t=>t.status==="waiting").length,2);
});

test("pending and completed cards leave after 24 hours while paused projects stay",()=>{
  const jobs=[{...projects[0],archived:true,archivedAt:20},{...projects[1],waiting:true,journal:[{at:20}]},{...projects[2],held:true}];
  assert.deepEqual(officeTasks(rows,jobs,day+19).map(t=>t.status),["waiting","paused","done"]);
  assert.deepEqual(officeTasks(rows,jobs,day+20).map(t=>t.status),["paused"]);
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
  const task=ruleDraft=>officeTasks([{code:"A",versions:[{version:1}],ruleDraft}],[],100)[0];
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

test("an expired rule check moves to the salesperson's pending notices at the 24-hour boundary",()=>{
  const clients=[{...rows[0],ruleDraft:{version:0,stage:"edit",checking:true,at:100}}];
  const notices=(id,now)=>noticesFor({id},clients,{},[],now);
  assert.equal(officeTasks(clients,[],day+99).length,1);
  assert.equal(notices("sales",day+99).length,0);
  assert.equal(officeTasks(clients,[],day+100).length,0);
  const [notice]=notices("sales",day+100);
  assert.equal(notice.focus.draftAt,100);
  assert.equal(notice.completed,false);
  assert.equal(notice.destination,"rules");
  assert.equal(notices("manager",day+100).length,0);
  clients[0].ruleDraft.checking=false;
  assert.equal(notices("sales",day+100).length,0);
});

test("review expiry preserves the notice identity until a new handoff",()=>{
  const draft={version:0,stage:"review",submittedAt:40,at:50};
  const clients=[{...rows[0],ruleDraft:draft}];
  const notices=now=>noticesFor({id:"manager"},clients,{},[],now).map(item=>item.id);
  assert.equal(officeTasks(clients,[],day+40).length,0);
  assert.deepEqual(notices(day+40),["A:review:40"]);
  assert.deepEqual(notices(day+39),notices(day+40));
  draft.approvedAt=day+41;
  assert.equal(officeTasks(clients,[],day+42).length,1);
  assert.deepEqual(notices(day+42),["A:approved:"+draft.approvedAt]);
});

test("the project wheel wraps without duplicating a company task or changing priority", () => {
  const tasks = Array.from({length:10}, (_,id)=>({id}));
  assert.deepEqual(wheelSlots([], null), []);
  assert.deepEqual(wheelSlots(tasks, 0).map(s=>s.task.id), [7,8,9,0,1,2,3]);
  assert.deepEqual(wheelSlots(tasks, 9).map(s=>s.offset), [-3,-2,-1,0,1,2,3]);
  for (let n=1; n<=7; n++) {
    const slots = wheelSlots(tasks.slice(0,n), n-1);
    assert.equal(new Set(slots.map(s=>s.task.id)).size,n);
    assert.equal(slots.find(s=>s.offset===0).task.id,n-1);
    if(n>=3) assert.ok(slots[0].offset<0 && slots.at(-1).offset>0);
  }
  assert.equal(wheelSlots(tasks, "expired").find(s=>!s.offset).task.id, 0);
});
