import { Docs } from "./shared/documents.js";
import { Office } from "./shared/office.js";
import { roles } from "./shared/ui.js";
import { viewASource } from "./shared/a-source.js";
import { archivesA } from "./aPayroll.js";
import { DEMO_MONTH } from "./boardState.js";

const icons = {
  attendance:"calendar", meals:"compare", deductions:"compare", rooms:"work",
  rules:"list", salary:"sum", onsite:"person", review:"check",
};

// Documents also contains the templates used before dispatch. A template is
// not a result until the relevant handoff in this payroll batch has occurred.
function milestones({ project, payroll }) {
  const log = (project.journal || []).filter(e => !payroll || e.batch === payroll.batch);
  const handedOff = name => log.findLast(e => e.type === "交接" && e.from === name && e.to === "阿岚");
  const source = handedOff("小文");
  const trial = handedOff("小财");
  const ruleCheck = log.findLast(e => e.type === "规则" && e.from === "小规" && !e.to);
  const calculation = log.findLast(e => e.type === "试算" && e.from === "小财");
  return {
    arranged: !!(source || project.prechecking || project.awaitingInput || project.inputConfirmed || project.done),
    calculated: !!(project.done || (project.inputConfirmed && trial && calculation)),
    sourceAt: source?.at, trialAt: calculation?.at, ruleAt:ruleCheck?.at,
    reviewAt: handedOff("小审")?.at || project.reviewSubmittedAt,
  };
}

function correctionFor(row, key) {
  const field = key === "meals" ? "meal" : key === "attendance" ? "nights" : null;
  return field && row.payroll?.changes.findLast(change => change.edits.some(edit => edit.field === field));
}

export function visibleDocuments(row, progress) {
  if (!row?.project) return [];
  const { arranged, calculated } = progress || milestones(row);
  return Docs.list(row.code).filter(({key,role}) => {
    if (key === "rules") return true;
    if (key === "onsite") return arranged;
    if (role === 0) return arranged || correctionFor(row,key);
    if (role === 2) return calculated;
    return row.project.done;
  });
}

function draftStatus(draft) {
  if (draft.approvedAt) return draft.validation?.ok ? "待发布" : "待校验";
  if (draft.stage === "review") return "待审核";
  if (draft.stage === "returned") return "已退回";
  return draft.checking ? "待核对" : "草稿";
}

function records(row, add) {
  const {code, ruleDraft:draft, setup, versions, first} = row;
  if (setup) add("profile",{
    category:"base", title:"公司资料", owner:"小文", status:"已登记", at:setup.updatedAt,
    detail:[setup.service, ...(setup.attachments || [])].join(" · "), icon:"folder",
    open:()=>Office.setup(code,0),
  });
  const headcount = Office.projects[code]?.count || first?.people?.length || row.roster?.length;
  if (headcount) add("people",{
    category:"base", title:"员工档案", owner:"小文", status:"已登记",
    detail:headcount + " 人", icon:"person", open:()=>Office.company(code,"people"),
  });
  if (draft) add("draft",{
    category:"base", title:"规则草稿 · V" + (versions.length + 1),
    owner:"小规", at:draft.at, status:draftStatus(draft), detail:draft.reason || draft.source,
    open:()=>Office.company(code,"rules",{submittedAt:draft.submittedAt}),
    desk:()=>Office.setup(code,1),
  });
  for (const version of versions.slice().reverse()) {
    add("rule-" + version.version,{
      category:"base", title:"薪资规则 · V" + version.version, status:"已发布",
      detail:[version.source,version.effectiveDate && version.effectiveDate + " 起"].filter(Boolean).join(" · "),
      owner:"小规", at:version.at, open:()=>Office.company(code,"rules",{version:version.version}),
      desk:version === versions.at(-1) ? ()=>Office.setup(code,1) : undefined,
    });
  }
}

// New companies have a dedicated monthly workflow. It retains a sheet of
// validated fields, not the workbook bytes, so use its own reader and export.
function firstRun(row, add) {
  const { first, code } = row;
  if (!first || first.stage === "idle") return;
  const open = () => Office.company(code,"payroll");
  const archived = first.stage === "archived";
  const imported = first.events.findLast(e=>e.action==="发起算薪");
  add("intake",{
    category:"source", title:"工资标准与考勤", month:row.month, owner:"小文", icon:"calendar",
    detail:imported?.result || first.status, at:imported?.at, status:first.stale ? "待核对" : first.stage === "check" ? "待确认" : "已整理", open,
  });
  if (first.stale || first.total == null) return;
  add("salary",{
    category:"result", title:"应发工资试算", month:row.month, owner:"小财", icon:"sum",
    detail:first.count+" 人 · ¥"+first.total.toLocaleString("zh-CN"), at:first.at,
    status:archived ? "已归档" : first.stage === "review" ? "已复核" : "已试算", archived, open,
  });
}

function originals(row, add, { Intake, openPreview }) {
  const {code, month} = row;
  const files = Intake.files(code);
  const sample = files.find(doc=>doc.sample);
  const desk = () => Intake.openAtDesk(code,"attendance",sample);
  // The September demo reuses August's input files. Keep their source
  // period explicit, while uploaded replacements stay in their own period.
  sample?.sheets.forEach((sheet,i) => add("original-"+sheet.key,{
    title:sheet.name, detail:sheet.source, month:DEMO_MONTH,
    category:"source", owner:"小文", status:"原表", icon:icons[sheet.key] || "list",
    open:()=>openPreview(sample,i), desk:()=>Intake.openAtDesk(code,sheet.key,sample,i),
  }));
  if (code==="A" && month === DEMO_MONTH) add("raw",{
    title:"A 公司原始资料", detail:"6 张影像 · 4 张月度表", category:"source", month,
    owner:"小文", icon:"folder", status:"原表", open:()=>Intake.originalEntry("cabinet").click(), desk,
  });
  files.forEach((doc,i) => {
    if (doc.sample || doc.kind==="error") return;
    add("upload-"+i,{
      title:doc.name, month, detail:"本地预览 · 刷新后清除", status:"已上传", at:doc.uploadedAt,
      category:"source", owner:"小文", icon:doc.kind==="sheet"?"list":"folder",
      open:()=>openPreview(doc), desk:()=>Intake.openAtDesk(code,"attendance",doc),
    });
  });
}

function results(row, add, {Intake,report,exportReport}) {
  const {project:p, month, code, payroll} = row;
  const progress = milestones(row);
  const {sourceAt, trialAt, reviewAt, ruleAt} = progress;
  for (const doc of visibleDocuments(row,progress)) {
    const {key,title,summary} = doc;
    // A published policy belongs in the rule book. Only an actual rule
    // verification generates a second, month-specific working document.
    if (key==="rules" && !ruleAt) continue;
    const role = key === "onsite" && !p.inputConfirmed ? 0 : doc.role;
    const change = correctionFor(row,key);
    const isSource = role === 0 || key === "onsite";
    const status = isSource ? (change?"已更正":"已整理") : role === 2 ? "已试算" : "已复核";
    const at = isSource ? Math.max(change?.at || 0, sourceAt || 0) : role === 1 ? ruleAt : role === 2 ? trialAt : reviewAt;
    add(key,{
      title, detail:summary, category:"result", owner:roles[role][1], icon:icons[key] || "list",
      month, at, status:p.archived?"已归档":status, archived:!!p.archived, open:()=>Office.files(code,key),
      desk:role===0 ? ()=>Intake.openAtDesk(code,key) : ()=>Office.desk(code,role,key),
      format:"CSV", download:()=>Docs.export(code,key),
    });
  }
  if (p.sourceReview) add("verification",{
    title:"资料核对记录", category:"result", owner:"小文", icon:"check", month,
    detail:p.sourceReview.summary, at:p.sourceReview.at, archived:!!p.archived,
    status:p.archived?"已归档":"已确认", open:()=>viewASource(p.sourceReview),
  });
  if (p.done) add("report",{
    title:"核算报告", category:"result", owner:"小审", icon:"check", month,
    detail:row.count + " 人 · 第 " + (payroll?.batch || 1) + " 批", archived:!!p.archived,
    status:p.archived?"已归档":"已复核", at:p.archivedAt || reviewAt,
    reportRow:row, open:()=>Office.flow(code), format:"XLSX",
    download:()=>exportReport([row.name,month,"第"+(payroll?.batch||1)+"批","核算报告"].join("_"), report(row).sheets),
  });
  if (code === "A") {
    if (p.done) add("deliverables",{
      title:"月度费用表 · 季度劳务餐补表", category:"result", owner:"小财", icon:"sum",
      month, detail:"V"+payroll.version+" · 第 "+payroll.batch+" 批", at:p.archivedAt || reviewAt,
      archived:!!p.archived, status:p.archived?"已归档":"已复核", open:()=>Office.company(code,"templates"),
    });
    for (const {run,at} of archivesA(month)) {
      // A reopened batch still has an immutable previous archive.
      if (p.archived && run.batch === payroll.batch) continue;
      add("archive-"+run.batch,{
        title:"归档版本 · 第 "+run.batch+" 批", category:"result", month, owner:"阿岚",
        detail:"V"+run.version+" · ¥"+run.total.toLocaleString("zh-CN"), at, icon:"check",
        archived:true, status:"已归档", open:()=>Office.company(code,"history",{batch:run.batch}),
      });
    }
  }
}

// Derive every entry from the current workbench snapshot and tab-local files.
// The UI owns the JSX readers, so the projection has no additional data store.
export function materialItems(board, readers) {
  const items = [];
  for (const row of board.rows) {
    const add = (key,item) => items.push({
      code:row.code, company:row.name, month:"", archived:false, icon:"list", ...item, detail:item.detail || "",
      id:[row.code,item.month || "base",key].join("/"), at:item.at || 0,
    });
    if (row.project) {
      originals(row,add,readers);
      results(row,add,readers);
    } else firstRun(row,add);
    records(row,add);
  }
  return items;
}
