import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import * as X from "xlsx";
import {readA} from "../src/aPayroll.js";
import {calculateA} from "../src/aCalculation.js";
import {workbookBytes, validMapping, detectTemplate, reportData} from "../src/aReports.js";

function sample(kind) {
  const name=kind==="salary"?"月度费用":"季度劳务餐补";
  const bytes=readFileSync(new URL("../../测试用薪酬数据/A单位/公司基础资料/A单位"+name+"输出模板.xlsx",import.meta.url));
  return detectTemplate(X,bytes,kind);
}

test("A 工资分项、法定加班和分摊按确认记录复算",()=>{
  const run=readA("2026-08");
  const base=calculateA(run);
  assert.equal(base.gross,50105);
  assert.equal(base.shared,base.absence);
  assert.equal(base.qualityDeduction,60);
  assert.equal(base.night,915);
  run.data.time[0][5]=1;
  const next=calculateA(run);
  assert.equal(next.rows[0].holiday,122);
  assert.equal(next.gross,50227);
});

test("两种模板均按应发范围输出，表外金额留空，保留客户格式",()=>{
  const run=readA("2026-08");
  const data=reportData("salary",run);
  const layout=sample("salary");
  assert.ok(validMapping("salary",layout));
  for(const template of [null,layout]){
    const bytes=workbookBytes(X,"salary",data,template);
    const book=X.read(bytes,{bookFiles:true});
    assert.deepEqual(book.SheetNames,["2026-08"]);
    const sheet=book.Sheets["2026-08"];
    assert.equal(sheet.L16.v,50105);
    for(let i=5;i<16;i++){
      assert.equal(sheet["B"+i].v,run.employees[i-5].id);
      assert.equal(sheet["L"+i].v,run.employees[i-5].gross);
      for(const col of ["M","N","AD","AE","AF"]) assert.equal(sheet[col+i],undefined);
    }
    if(template){
      const xml=new TextDecoder().decode(book.files["xl/worksheets/sheet1.xml"].content);
      assert.match(xml,/<c r="M5" s="\d+"\/>/);
      assert.doesNotMatch(xml,/<f>/);
    }
  }
});

test("季度只列已提供月份，三餐不重复计入个人扣款",()=>{
  const run=readA("2026-08");
  const layout=sample("meals");
  assert.ok(validMapping("meals",layout));
  const data=reportData("meals",run);
  for(const template of [null,layout]){
    const book=X.read(workbookBytes(X,"meals",data,template));
    assert.deepEqual(book.SheetNames,["2026-07","2026-08","2026-09"]);
    assert.match(book.Sheets["2026-07"].A1.v,/缺少/);
    assert.equal(book.Sheets["2026-07"].J15,undefined);
    assert.equal(book.Sheets["2026-08"].J15.v,1453.9);
    assert.equal(book.Sheets["2026-08"].J14.v,350.7);
  }
  const later=reportData("meals",readA("2026-09"),[{period:run.period,data:{meals:run.data.meals}}]);
  assert.equal(later[1].totals.at(-1),1453.9);
  assert.throws(()=>reportData("meals",{...run,mealRates:[null,12.3,7.3]}),/请补充/);
});

test("映射人工调整生效，重复列和缺列禁止导出",()=>{
  const layout=sample("salary");
  const data=reportData("salary",readA("2026-08"));
  [layout.columns[3],layout.columns[4]]=[layout.columns[4],layout.columns[3]];
  const sheet=X.read(workbookBytes(X,"salary",data,layout)).Sheets["2026-08"];
  assert.equal(sheet.D5.v,650);
  assert.equal(sheet.E5.v,2500);
  for(const choice of [0,4,layout.width+1]){
    layout.columns[1]=choice;
    assert.throws(()=>workbookBytes(X,"salary",data,layout),/列号/);
  }
});
