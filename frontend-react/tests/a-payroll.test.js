import test from "node:test";
import assert from "node:assert/strict";
import { File } from "node:buffer";
import { readA, lockA, archiveA, changeA, requestCorrection, setAEditGuard } from "../src/aPayroll.js";
import { setAccount } from "../src/accounts.js";
import { IntakeData, attendanceCorrections } from "../src/shared/intake-data.js";
import { PayrollRecords } from "../src/shared/records.js";

const storage = new Map();
Object.defineProperty(globalThis, "localStorage", {value:{
  getItem: key=>storage.get(key) ?? null,
  setItem: (key,value)=>storage.set(key,value),
  removeItem: key=>storage.delete(key),
}});
test.beforeEach(()=>{
  storage.clear();
  setAccount("sales");
  setAEditGuard(()=>true);
});
const aug = "2026-08", sep = "2026-09";
const reason = "核对当月纸质班次";
const edit = {id:"A-002",field:"nights",value:5,reason};
const line = "第 7 条　夜餐补助　夜班数 × 18 元。";
const policy = {
  version:2,scope:"原有夜餐补助资格人员",effectiveDate:"2026-09-01",
  summary:line,items:[{status:"confirmed",kind:"changed",text:line}],
  approvedAt:1,validation:{ok:true},
};
const publish = (...rules)=>storage.set("nexus:rules:v1:A",JSON.stringify(rules));
test("Only published, applicable rules affect the monthly A roster and a confirmed run freezes that edition",()=>{
  publish({...policy,stage:"review"});
  assert.equal(readA(sep).total,50105);
  publish({...policy,effectiveDate:"2026-10-01"});
  assert.equal(readA(sep).total,50105);
  publish(policy);
  assert.equal(readA(aug).total,50105);
  assert.equal(readA(aug).employees[1].amount,60);
  assert.equal(readA(sep).employees[1].amount,72);
  assert.equal(readA(sep).total,50288);
  assert.match(readA(sep).note,/8 月/);
  assert.equal(lockA(sep).version,2);
  publish({...policy,version:3,scope:"部门一"});
  const changed = changeA(sep,edit);
  assert.equal(changed.version,2);
  assert.equal(changed.total,50306);
  assert.equal(changed.employees[1].amount,90);
  assert.equal(changed.data.salary[1][8],90);
  assert.equal(changed.data.time[1][3],5);
  assert.equal(readA(aug).data.time[1][3],4);
  assert.equal(PayrollRecords.A.salary[1][8],60);
  assert.equal(readA(sep).changes[0].beforeEmployees[1].amount,72);
  assert.equal(readA(sep).changes[0].delta,18);
  const meal = changeA(sep,{id:"A-011",field:"meal",value:98.5,reason:"更正跨期餐费"});
  assert.equal(meal.total,50306);
  assert.equal(meal.changes.at(-1).beforeMeal,104);
  assert.equal(meal.data.meals.at(-1)[6],98.5);
  assert.equal(meal.changes.at(-1).delta,0);
  assert.equal(readA(aug).meal,104);
  archiveA(sep);
  assert.throws(()=>changeA(sep,{...edit,value:7}),/归档/);
  assert.equal(readA(sep).batch,3);
});
test("Missing approvals, unsupported conditions and partial-month rates block confirmation",()=>{
  for (const overrides of [{scope:"A-003"}, {effectiveDate:"2026-09-15"}, {approvedAt:null}, {validation:{ok:false}}, {items:[]}]) {
    publish({...policy,...overrides});
    assert.ok(readA(sep).blocker);
    assert.throws(()=>lockA(sep));
    assert.equal(readA(sep).locked,false);
  }
});
test("A stale batch, invalid entries or insufficient permissions cannot change the projection",()=>{
  for(const overrides of [{id:"B-001"},{value:31},{value:""},{value:2.5},{field:"meal"},{reason:" "},{expectedBatch:2}])
    assert.throws(()=>changeA(sep,{...edit,...overrides}));
  assert.throws(()=>changeA(sep,{edits:[edit,edit],reason}));
  setAccount("manager");
  assert.throws(()=>changeA(sep,edit));
  setAccount("sales");
  setAEditGuard(()=>false);
  assert.throws(()=>changeA(sep,edit));
  assert.equal(readA(sep).batch,1);
});
async function readForm(rows){
  const doc=await IntakeData.read(new File(["员工编号,工资所属期,夜班次数\n"+rows],"考勤.csv"));
  return attendanceCorrections(doc.sheets[0],readA(sep));
}
test("Attendance input is a reviewed patch per sheet, rejects wrong months and never persists original uploads",async()=>{
  for (const invalid of ["B-002,2026-09,7","A-002,2026-08,5","A-002,2026-09,31","A-002,2026-09,","A-002,2026-09,4\nA-002,2026-09,6"])
    await assert.rejects(readForm(invalid));
  const edits=await readForm("A-002,2026-09,5\nA-003,2026-09,19");
  assert.equal(readA(sep).batch,1);
  assert.deepEqual(edits.map(e=>e.cell),["C2","C3"]);
  const result=changeA(sep,{edits,expectedBatch:1,reason});
  assert.equal(result.batch,2);
  assert.equal(result.changes[0].edits.length,2);
  assert.equal(result.changes[0].delta,result.total-50105);
  assert.ok(!storage.get("nexus:payroll:A:v1:"+sep).includes("工资所属期"));
});

test("An imported patch stays provisional, rechecks its version and cannot be applied twice",async()=>{
  globalThis.window = new EventTarget();
  let review;
  window.addEventListener("a:review",event=>{review=event.detail});
  const edits=await readForm("A-002,2026-09,6\nA-003,2026-09,7");
  const preview=()=>requestCorrection(sep,{edits,reason,expectedBatch:1});
  const draft=preview();
  assert.equal(draft.delta,15);
  assert.equal(draft.beforeEmployees[1].amount,60);
  assert.equal(storage.size,0);
  review.cancel();
  review.confirm();
  assert.equal(storage.size,0);
  preview();
  publish(policy);
  assert.throws(()=>review.confirm(),/规则已更新/);
  assert.equal(readA(sep).batch,1);
  assert.equal(preview().delta,18);
  const old=review;
  preview();
  review.confirm();
  review.confirm();
  assert.throws(()=>old.confirm(),/资料已更新/);
  assert.equal(readA(sep).batch,2);
  assert.equal(readA(sep).employees[1].amount,108);
  assert.equal(readA(sep).employees[2].amount,126);
  assert.throws(()=>changeA(sep,{...edit,expectedFrom:4}),/原值不一致/);
  delete globalThis.window;
});
