import {
  batchClauses, batchGate, batchSource, checkRule, gateForProject, publishRules,
  reviewRules, ruleVersions, runRuleValidation, storeDraft, validSickRule,
} from "./boardState.js";
import { getAccount } from "./accounts.js";
import { Office } from "./shared/office.js";
import { ProjectFlow } from "./shared/flow.js";

export { batchClauses, batchGate };

// One explicit confirmation covers the whole displayed revision. Keep each
// line's review history and use the same manager checks as the rule editor.
export function resolveGate(row, evidence, reason) {
  const p = Office.projects[row.code];
  const gate = gateForProject(p);
  if (!gate || row.project !== p || gate.stage !== batchGate(row)?.stage)
    throw new Error("处理进度已更新，请重新打开这家公司的待办");
  if (gate.owner !== getAccount().id) throw new Error("请由当前经办人操作");
  if (gate.kind === "onsite") {
    ProjectFlow.recordGate("B", "补交 7 人驻场考勤", "小文已按工号匹配 7 人补件，均为满月出勤、本月延付 0 元。请核对 259 人的识别结果。", {
      onsiteSupplied:true, decisions:{...p.decisions, onsite:"7 人已补交满月考勤，延付 0 元"},
    });
    return;
  }
  const expected = {version:row.versions.length, draftAt:row.ruleDraft?.at};
  if (gate.stage === "existing") throw new Error(gate.message);
  if (reason !== undefined) {
    recordReview(reviewRules("C", expected, reason));
    return;
  }
  if (gate.stage === "submit") {
    const note = String(evidence || "").trim();
    if (!note) throw new Error("请先核实客户回函并填写修订依据");
    const summary = batchClauses(row).join("\n");
    const details = {
      scope:"C 公司 8 月全员（22 人）", effectiveDate:"2026-08-01",
      evidence:[note], materials:["考勤表 · 工号、病假天数、事假天数 · 每月必交", "工资标准 · 工号、基本工资 · 每月必交"],
    };
    let draft = storeDraft("C", summary, batchSource, "edit", expected, details);
    for (const item of draft.items) {
      draft = checkRule("C", {...expected,draftAt:draft.at}, item.id, "confirmed", item.kind === "changed" ? note : "");
    }
    storeDraft("C", summary, batchSource, "review", {...expected,draftAt:draft.at});
    ProjectFlow.recordGate("C", "确认整版并提交审核", "我已请小规将病假公式改为病假天数 × 日工资 × 20%，整版规则已提交刘总审核。", {}, note);
  } else if (gate.stage === "approve") {
    recordReview(reviewRules("C", expected));
  } else if (gate.stage === "validate") {
    recordReview(runRuleValidation("C", expected), true);
  } else if (gate.stage === "publish") {
    if (!validSickRule(row.ruleDraft)) throw new Error("请确认本版适用 8 月全员并已校验病假扣款");
    const version = publishRules("C", expected);
    recordPublished(version);
  }
}

// The original rule editor can also be opened from a manager notification.
export function recordReview(draft, validation = false) {
  const p = Office.projects.C;
  if (!p.groupId || !p.awaitingInput || draft.source !== batchSource) return;
  if (draft.stage === "returned")
    ProjectFlow.recordGate("C", "退回规则", "刘总已退回修订。请核实后重新提交。" + draft.reason);
  else if (validation)
    ProjectFlow.recordGate("C", "校验规则", draft.validation.ok ?
      "小规已核对试算，2 天 × 150 元 × 20% = 60 元。" + (draft.approvedAt ? "请发布本版规则。" : "请审核本版规则。") :
      "公式校验未通过，请退回小规修改。");
  else
    ProjectFlow.recordGate("C", "批准规则", draft.validation?.ok ? "整版规则已获批，试算通过，请发布本版规则。" :
      "整版规则已获批，请校验病假扣款公式。");
}

export function recordPublished(version) {
  const p = Office.projects.C;
  if (!p.groupId || !p.awaitingInput || !validSickRule(version) || version.version !== ruleVersions("C",true).length) return;
  ProjectFlow.recordGate("C", "发布 V" + version.version, "V" + version.version +
    " 已对 8 月生效，小审已重新核对适用范围。请确认识别结果，图 6 姓名与缺勤记录仍将分别核对。", {batchRuleVersion:version.version});
}
