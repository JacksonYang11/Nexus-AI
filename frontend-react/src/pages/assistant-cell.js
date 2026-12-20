import { calculateA } from "../aCalculation.js";
import { readA } from "../aPayroll.js";
import { Docs } from "../runtime.js";
import { personnelSheet } from "./Personnel.jsx";

// Resolve the question against the current sheet, never a cached cell value.
// The employee list uses salary columns, except in months with a roster only.
export function explainCell(view,company,selection) {
  const {code,key,employeeId:id,field} = view;
  const sheet = key==="people" ? personnelSheet(company) :
    Docs.list(code).some(d=>d.key===key) && Docs.data(code,key);
  if (!sheet) return {text:"这家公司当月没有这份资料。"};
  // A cross-month request is read before the new route mounts. Read the
  // requested period directly instead of reusing the visible sheet's rows.
  const run = code==="A" && sheet.period && sheet.period!==view.month ? readA(view.month) : null;
  const data = run?.data[({people:"salary",attendance:"time"})[key] || key];
  const rows = Array.isArray(data) ? data : sheet.rows;
  const rowIndex = view.rowIndex ?? rows.findIndex(row=>row[1]===id);
  const entry = rows[rowIndex];
  if (!entry || entry[1]!==id) return {text:"在《"+sheet.title+"》里没找到 "+id+"，请核对员工编号或月份。"};
  const column = field ? sheet.columns.indexOf(field) : 1;
  if (column<0) return {text:"《"+sheet.title+"》里没有“"+field+"”这一列，请核对字段。"};
  const value = entry[column];
  const label = sheet.columns[column];
  const cell = {code,key,id,month:view.month,rowIndex,column,field:label,value};
  const focus = {...view,column,field:label,rowIndex};
  const source = selection?.id===id && selection.key===key && selection.column===column &&
    selection.month===view.month && selection.coordinate;
  const amount = sheet.amount?.includes(column);
  const shown = value==null || value==="" ? "未填" : String(value)+(amount ? " 元" : "");
  let text = column===1 ? "已定位 "+id+" 在《"+sheet.title+"》中的记录。" :
    id+" 的"+label+"为 "+shown+"。";
  let basis = source ? selection.source+" · "+source : sheet.title+" · "+label;
  let link;
  if (code==="A" && ["salary","people"].includes(key) && sheet.amount?.includes(column)) {
    const person=calculateA(run || readA(view.month)).rows.find(person=>person.id===id);
    if (person && field==="休假扣减") {
      const days=person.leave.length;
      text=id+" 的休假扣减是 "+person.absence+" 元。";
      text+=days
        ? "工作日年休 "+days+" 天，工作质量扣 "+person.qualityLeave+" 元，安全考核扣 "+person.safetyLeave+" 元。"
        : "考勤里没有计入扣减的工作日年休。";
      if (!days && person.qualityDeduction) text+="另有质量扣款 "+person.qualityDeduction+" 元。";
      if (!days && person.mealPrior) text+="跨期餐费 "+person.mealPrior+" 元单列。";
      basis="考勤表第 "+person.attendanceRow+" 行 · 年休折算 "+days+" 天";
      if (days) basis+="。"+person.quality+" 和 "+person.safety+" 两项分别乘 "+days+" ÷ 21.75，按分取整后相加。";
      if (view.month==="2026-09") basis+=" 本月试算沿用 8 月排班。";
      link={key:"attendance",field:"年休折算"};
    } else if (person && field==="预计应发") {
      basis="基本工资 "+person.base+" ＋ 考核 "+person.assessment+" ＋ 夜餐 "+person.night+
        " − 质量扣款 "+person.qualityDeduction+" − 休假扣减 "+person.absence+
        " ＋ 年休核增 "+person.shared+" ＋ 法定加班 "+person.holiday+"。";
    } else if (person && field==="G 原表应发") {
      basis="8 月逐人对账表 · G"+person.referenceRow;
    } else if (person && field==="夜餐") {
      basis="考勤表第 "+person.attendanceRow+" 行 · "+person.nights+" 班 × "+person.rate+" 元。";
      link={key:"attendance",field:"夜班"};
    } else if (person && field==="质量扣款" && person.charges.length) {
      basis="质量扣款表 · "+person.charges.map(item=>"第 "+item[0]+" 行 "+item[2]+" 元").join("、");
      link={key:"deductions",field:"D 扣款金额"};
    }
  }
  return {text,basis,cell,focus,link:link && {...link,section:"payroll",code,employeeId:id}};
}
