import test from "node:test";
import assert from "node:assert/strict";
import { conflicts, recordDecisions, sourceResult } from "../src/shared/a-source.js";
import { RawAData,originalAddress,originalIssueValue } from "../src/shared/raw-a-data.js";

const decide = (rows,method,manual) =>
  recordDecisions([],rows,method,manual,"已核实排班","办理人",42);

test("A 公司优化表与原始影像按员工编号和日期对齐，首次转录保持独立",()=>{
  const proof=RawAData.proofs[0];
  assert.equal(proof.comparisons.length,341);
  assert.equal(conflicts.length,126);
  const before=JSON.stringify(proof);
  const original=sourceResult("images",decide(conflicts,"raw"),"办理人");
  const verified=sourceResult("images",decide(conflicts,"table"),"办理人");
  const prepared=sourceResult("tables",[],"办理人");
  assert.deepEqual(verified.attendance,prepared.attendance);
  assert.equal(Object.keys(verified.attendance).length,11);
  for (const row of proof.rows) {
    assert.deepEqual(original.attendance[row[1]],row.slice(2).map(v=>v==="年休"?"年":v));
  }
  assert.equal(Object.values(verified.attendance).flat().filter(v=>v==="夜").length,61);
  assert.equal(JSON.stringify(proof),before);
});

test("A 公司手工确认和批量选择可组合，保留来源与核对人",()=>{
  const first=conflicts.find(c=>c.cell==="G3");
  const individual=decide([first],"manual","夜");
  const group=recordDecisions(individual,conflicts.filter(c=>c!==first),"table","","以月度表为准","办理人",128);
  const result=sourceResult("images",group,"办理人");
  assert.deepEqual(result.edits,[{id:"A-002",field:"nights",from:4,value:5,cell:"F3:AJ3"}]);
  assert.equal(result.attendance["A-002"][1],"夜");
  assert.equal(result.decisions.find(c=>c.cell==="G3").at,42);
  assert.equal(result.decisions.find(c=>c.cell==="G3").position,"K15");
  assert.equal(result.decisions.length,126);
  assert.equal(sourceResult("tables",group,"办理人").attendance["A-002"][1],"休");
});

test("未核实、无依据或无效标记不得通过",()=>{
  assert.throws(()=>sourceResult("images",decide(conflicts.slice(1),"table"),"办理人"));
  assert.throws(()=>recordDecisions([],conflicts,"manual","休","  ","办理人"));
  assert.throws(()=>decide(conflicts,"manual","?"));
  const inconsistent=decide(conflicts,"table");
  inconsistent[0].mark=inconsistent[0].raw;
  assert.throws(()=>sourceResult("images",inconsistent,"办理人"));
});

test("识别摘要按原表坐标取数，影像和月表的差异格能分别定位",()=>{
  const image = RawAData.proofs.find(item=>item.target==="attendance");
  const table = RawAData.sheets.find(item=>item.key==="attendance");
  for (const diff of image.comparisons.filter(item=>item.status==="diff")) {
    assert.equal(originalAddress(image,diff.rowIndex,diff.columnIndex),diff.position);
    const line = table.rows.findIndex(row=>row[0]===image.rows[diff.rowIndex][1]);
    assert.equal(originalAddress(table,line,diff.columnIndex+3),diff.cell);
  }
  const meal = RawAData.issues.find(item=>item.target==="meals");
  assert.equal(meal.cell,"G13");
  assert.equal(originalIssueValue(meal),104);
});
