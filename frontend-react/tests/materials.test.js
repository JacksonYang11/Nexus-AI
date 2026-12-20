import test from "node:test";
import assert from "node:assert/strict";

const storage = new Map();
Object.defineProperty(globalThis,"localStorage",{value:{
  getItem:key=>storage.get(key) ?? null,
  setItem:(key,value)=>storage.set(key,value),
  removeItem:key=>storage.delete(key),
}});
globalThis.location = {hash:""};
globalThis.window = new EventTarget();
globalThis.document = {querySelectorAll:()=>[]};
globalThis.matchMedia = ()=>({matches:false});
const {Office} = await import("../src/shared/office.js");
window.Office = Office;
const {setAccount} = await import("../src/accounts.js");
const {boardRows} = await import("../src/boardState.js");
const {IntakeData} = await import("../src/shared/intake-data.js");
const {ProjectFlow} = await import("../src/shared/flow.js");
const {materialItems,visibleDocuments} = await import("../src/materials.js");
const readers = {Intake:{files:code=>[IntakeData.sample(code)]}};
const rows = month=>boardRows(month,Office.projects,[]);
const list = month=>materialItems({rows:rows(month)},readers);
const results = month=>list(month).filter(item=>item.code==="A" && item.category==="result");

test("client previews use the actual sheet and tab-local uploads, without creating payroll results",()=>{
  let opened;
  const upload = {name:"补件.pdf",kind:"pdf",uploadedAt:123};
  const items = materialItems({rows:rows("2026-08")},{
    Intake:{files:code=>code==="A" ? [IntakeData.sample(code),upload,{kind:"error"}] : [IntakeData.sample(code)]},
    openPreview:(...args)=>{opened=args},
  });
  assert.equal(items.length,new Set(items.map(item=>item.id)).size);
  assert.ok(!items.some(item=>item.category==="result"));
  const original = items.find(item=>item.id==="A/2026-08/original-meals");
  original.open();
  assert.deepEqual(opened,[IntakeData.sample("A"),1]);
  const added = items.find(item=>item.title===upload.name);
  assert.equal(added.at,123);
  added.open();
  assert.equal(opened[0],upload);
  assert.equal(items.filter(item=>item.status==="已上传").length,1);
  assert.ok(list("2027-01").every(item=>item.category==="base"));
  assert.equal(list("2027-01").filter(item=>item.title==="员工档案").length,3);
});

test("new client files, rule versions, returned draft and monthly results stay separate",()=>{
  const row = {code:"X1",name:"新公司",month:"2026-08",setup:{service:"派遣",attachments:["员工表.xlsx"]},
    versions:[{version:1,at:2},{version:2,at:3}],ruleDraft:{stage:"returned",at:4,reason:"请核对"},
    first:{stage:"trial",total:6000,at:8,count:2,people:[],events:[]}};
  const items = materialItems({rows:[row]},readers);
  assert.ok(items.some(item=>item.detail.includes("员工表.xlsx")));
  assert.deepEqual(items.filter(item=>item.status==="已发布").map(item=>item.at),[3,2]);
  assert.equal(items.find(item=>item.status==="已退回").detail,"请核对");
  assert.ok(items.some(item=>item.status==="已试算"));
  row.first.stale=true;
  assert.ok(!materialItems({rows:[row]},readers).some(item=>item.category==="result"));
});

test("A handoffs show results progressively and a correction withdraws the previous trial", t=>{
  setAccount("sales");
  t.mock.timers.enable({apis:["Date","setTimeout"],now:1000});
  const period="2026-09";
  Office.changePeriod(period);
  const p=Office.projects.A;
  const index=()=>visibleDocuments(rows(period).find(r=>r.code==="A")).map(d=>d.key);
  const advance=()=>{
    for(let n=0;n<60&&p.active;n++) t.mock.timers.tick(15000);
    assert.ok(!p.active);
  };
  assert.ok(list(period).filter(item=>item.category==="source").every(item=>item.code==="A"&&item.month==="2026-08"));
  assert.ok(ProjectFlow.start("A","请算 A 公司 9 月工资"));
  assert.deepEqual(index(),["rules"]);
  advance();
  assert.ok(p.awaitingInput);
  assert.ok(index().includes("attendance")&&!index().includes("salary"));
  assert.ok(ProjectFlow.confirmInput("A"));
  advance();
  assert.ok(p.waiting);
  assert.ok(index().includes("salary")&&!index().includes("review"));
  ProjectFlow.answer("A","确认跨期补扣");
  advance();
  assert.ok(index().includes("review"));
  let correction;
  window.addEventListener("a:review",e=>{correction=e.detail},{once:true});
  ProjectFlow.replyA("A","把 A-002 的夜班改成 6 班",2);
  correction.confirm();
  assert.ok(!index().includes("salary")&&!index().includes("review"));
  assert.ok(results(period).some(item=>item.status==="已更正" && item.detail.includes("63 个夜班")));
  advance();
  assert.ok(ProjectFlow.confirmInput("A"));
  advance();
  ProjectFlow.answer("A","确认跨期补扣");
  advance();
  assert.ok(ProjectFlow.archive("A"));
  assert.ok(results(period).some(item=>item.archived&&item.format==="XLSX"));
  assert.ok(results(period).some(item=>item.archived && item.detail.includes("50,135")));
  Office.changePeriod("2026-08");
  assert.equal(results("2026-08").length,0);
});
