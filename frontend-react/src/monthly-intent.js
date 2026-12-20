import { aRequest } from "./aConversation.js";
import { intent } from "./intent.js";
import { changeIntent } from "./pages/rule-parse.js";

const tables = [
  [/考勤|出勤|班次表/, "attendance"],
  [/用餐|餐费/, "meals"],
  [/扣款/, "deductions"],
  [/月度指标|月指标/, "rooms"],
  [/复核|核对报告/, "review"],
  [/驻场/, "onsite"],
  [/补漏/, "missing"],
  [/(?:工资|薪资)(?!核算|所属月|月份|工作台)|应发/, "salary"],
];

// Both secretary inputs resolve the destination before any write or dispatch.
// A missing company or worksheet must never fall back to another client's data.
export function monthlyView(input, active, rows) {
  const text = input.normalize("NFKC").replace(/\s/g,"").toUpperCase();
  const open = /打开|查看|进入|调出|切到|切换到|看看|看一下|给我看|我想看|查一下|预览/.test(text);
  if (!open || /原件|原图|文件柜|客户资料|资料视图|批量|全部公司|所有公司|进度|状态|到哪|导出|上传|补录|更正/.test(text)) return;
  if (changeIntent(text) && !/规则(?:变更|修改)(?:记录|历史|详情|差异)?[。!?]*$/.test(text)) return;
  if (/[ABC](?:[-—]\d{1,3}|\d{3}(?!\d|月))/.test(text)) return; // keep employee-level inquiries in the chat
  const section = /规则|条款|薪资标准/.test(text) ? "rules" :
    /员工档案|员工表|花名册/.test(text) ? "people" :
    /报表模板|输出模板/.test(text) ? "templates" :
    /交接记录|归档记录/.test(text) ? "history" : "payroll";
  const key = section === "payroll" ? tables.find(([pattern])=>pattern.test(text))?.[1] : undefined;
  if (section === "payroll" && !key && !/工作台|公司详情|当期算薪|算薪|薪资核算|公司[。!?]*$/.test(text)) return;
  // A relative lookup follows the selected payroll month, not the system clock.
  const month = rows[0]?.month;
  const lookup = month ? text.replace(/(上|下)个?月/g, (_,direction)=>{
    const [year,value] = month.split("-").map(Number);
    return new Date(Date.UTC(year,value - 1 + (direction==="上" ? -1 : 1),1)).toISOString().slice(0,7);
  }) : text;
  const context = intent(lookup);
  if (context.denied) return { text:"我会保留当前页面。" };
  const named = rows.filter(row=>text.includes(row.name.normalize("NFKC").replace(/\s/g,"").toUpperCase()));
  if (named.length > 1 || context.codes.length > 1)
    return { text:"请告诉我先看哪一家公司的资料。" };
  if (!named.length && /(?:[A-Z]+|[\u4e00-\u9fff]{2,8})公司|客户\d+/.test(text) && !/本公司|这家公司|当前公司/.test(text))
    return { text:"没找到这家公司，请核对公司名称。" };
  const row = named[0] || rows.find(r=>r.code === (context.codes[0] || active));
  if (!row) return { text:"请先选择一家有档案的公司。" };
  if (context.dateMismatch || (context.period === "2026-09" && row.code !== "A"))
    return { text:"这个月份暂无对应资料，请核对工资所属月。" };
  return { code:row.code, section, key, period:context.period };
}

export function openMonthlyView(target, office, docs) {
  if (target.text) return target;
  const {code, section, key, period} = target;
  if (key && !docs.list(code).some(d=>d.key===key))
    return {text:"这家公司的资料中没有这张表，请核对文件名称。"};
  if (period) office.changePeriod(period);
  office.company(code, section, key ? {key} : undefined);
}

// A record lookup is read-only. Keep it separate from task dispatch and from
// general worksheet navigation so that write requests still go to the owners.
const employeeFields = [
  [/休假扣|年休扣|年假扣|休假考核/, "休假扣减"],
  [/年休核增|同岗核增/, "年休核增"],
  [/质量扣款|质量扣减/, "质量扣款"],
  [/工作质量/, "工作质量"],
  [/原表应发/, "G 原表应发"],
  [/应发|工资多少/, "预计应发"],
  [/夜餐/, "夜餐"],
  [/夜班/, "夜班", "attendance"],
  [/年假|年休/, "年休折算", "attendance"],
  [/基本工资|底薪/, "基本工资"],
  [/绩效/, "绩效"],
  [/岗位/, "岗位"],
];

export function employeeQuestion(input, active, rows, selected) {
  const text = input.normalize("NFKC").replace(/\s/g,"").toUpperCase();
  const ids = [...text.matchAll(/([A-Z])[-—]?(\d{3})(?!\d)/g)];
  const lookup = /依据|来源|为什么|为何|多少|怎么算|怎么来|解释|这笔|这个数|这项|这一格|怎么扣|怎么得/.test(text);
  const field = employeeFields.find(([pattern])=>pattern.test(text));
  if (!ids.length && !lookup && !(field && selected && /查|看|呢/.test(text))) return;
  if (changeIntent(text) || /上传|补录|更正|修改|调整|导出|提交|发布|批量|算薪|规则/.test(text)) return;
  if (ids.length > 1) return {text:"请一次告诉我一个员工编号。"};
  const [token,company,number] = ids[0] || [];
  const id = token ? company+"-"+number : selected?.id;
  if (!id) return lookup ? {text:"请点选要核对的单元格，或告诉我员工编号。"} : undefined;
  const query = token ? text.replace(token,company+"公司") : text;
  const view = monthlyView("查看"+query+"工作台",active,rows);
  if (!view || view.text) return view;
  if (company && view.code!==company) return {text:"员工编号与公司不一致，请核对后再查。"};
  const period = view.period || rows.find(row=>row.code===view.code)?.month;
  const same = selected?.code===view.code && selected.id===id && period===selected.month;
  if (!company && !same) return lookup ? {text:"请重新选择这个月要查看的员工。"} : undefined;
  if (!token && !field && !view.key && !selected.key) return {text:"请再点选要查的字段。"};
  const people = view.section==="people" || (!token && same && selected.key==="people" && !view.key && !field?.[2]);
  const key = people ? "people" : field?.[2] || (field ? "salary" : view.key || (same && selected.key) || "salary");
  let label = field?.[1] || (same && selected.key===key ? selected.field : undefined);
  if (view.code!=="A" && field) {
    if (view.code==="B") label=({"预计应发":"X 参考应发","基本工资":"BH 底薪","绩效":"BT 当月绩效"})[label] || label;
    if (view.code==="C") label=({"基本工资":"B 基础标准","年休折算":"年假"})[label] || label;
  }
  return {...view,section:key==="people"?"people":"payroll", key, employeeId:id, field:label,
    rowIndex:same && selected.key===key ? selected.rowIndex : undefined};
}


// Only propose a correction for the selected A run. ProjectFlow performs
// the permission/state checks and opens the existing impact review.
export function correctionProposal(input, row, selected) {
  const match=selected?.code===row?.code && selected?.month===row?.month;
  const id=match && /^A-\d{3}$/.test(selected?.id) ? selected.id : undefined;
  const draft=aRequest(input,id);
  if (!draft || draft.query) return;
  const request=intent(input);
  const normalized=input.normalize("NFKC").replace(/\s/g,"").toUpperCase();
  if (row?.code!=="A" || !row.project || request.dateMismatch ||
      (request.period && row.month!==request.period) || request.codes.some(c=>c!==row.code) ||
      /[B-Z]公司|[B-Z][-—]\d+|客户公司\d+/.test(normalized))
    return {text:"请先打开要更正的 A 公司和工资所属月。"};
  if (draft.reply) return {text:draft.reply};
  return {instruction:draft.field==="nights" && !/A[-—]?\d/.test(normalized) ? draft.id+" "+input : input};
}
