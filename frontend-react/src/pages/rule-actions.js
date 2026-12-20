import {checkRule, saveRuleDraft, runRuleValidation, decideRules, publishRules} from "../board.js";
import {getAccount} from "../accounts.js";
import {batchSource, batchClauses} from "../boardState.js";
import {expected, inspectPlan, propose, queryRules, readOrder, unresolved} from "./rule-agent.js";
import {extract} from "./rule-file.js";

// All mutations use the version the sender saw. A new submission cannot inherit
// an approval, a disputed item's answer, or an unfinished edit from an old one.
export async function handleRuleTurn({row,account,text,attachment,pending,defaults,step}) {
  const {code,ruleDraft:d}=row;
  const manager=account.id==="manager";
  const order=attachment?"edit":readOrder(text);
  const target=expected(row);
  const unchanged=()=>{if(getAccount().id!==account.id) throw Error("账号已切换，请重新核对。");};
  const editing=d?.stage!=="review";
  if(order==="cancel") return {answer:"已取消本轮补充，保存的版本保持不变。"};
  if(order==="query") return {answer:queryRules(text,row),pending};
  if(order==="validate") {
    await step("重新核对试算条件");
    unchanged();
    const checked=await runRuleValidation(code,target);
    return {answer:checked.validation.ok?"试算校验通过。":"试算未通过，请查看下方校验结果。"};
  }
  if(order==="publish" || order==="return") {
    if(!manager || editing) throw Error("仅审核经理可处理已送审的版本。");
    const reason=order==="return" ? text.replace(/^退回(?:修改)?[：:，,\s]+/,"").trim() : "";
    if(order==="return" && !reason) throw Error("请说明退回原因。");
    await step("核对提交人和送审版本");
    unchanged();
    if(reason) {
      await decideRules(code,target,reason);
      return {answer:"已退回给 "+d.submittedBy+"，修订后需重新送审。"};
    }
    await step("复核全部条款和试算结果");
    unchanged();
    const published=await publishRules(code,target);
    return {answer:"已发布 V"+published.version+"，从 "+published.effectiveDate+" 起执行。"};
  }
  if(manager || !editing) throw Error(manager?"你可以查看规则，或对已提交的版本批准发布、退回修改。":"本版已送审，等待审核经理处理。");
  if(order==="submit") {
    if(pending || !d?.items?.length || d.stage==="returned" || !d.validation?.ok || unresolved(d).length)
      throw Error("请先解决待核实事项，完成修订和试算，再确认送审。");
    await step("核对整版条款及授权范围");
    unchanged();
    let current=d;
    for(const item of d.items) {
      if(item.status!=="confirmed") current=await checkRule(code,{...target,draftAt:current.at},item.id,"confirmed");
    }
    await saveRuleDraft(code,current.summary,current.source,"review",{...target,draftAt:current.at},current);
    return {answer:"规则已提交给审核经理，批准并发布后即可用于算薪。"};
  }
  if(!attachment && /^核实[：:]/.test(text)) {
    const issue=unresolved(d)[0];
    const reason=text.slice(3).trim();
    if(!issue || !reason || d.stage!=="edit") throw Error("请先核实当前待确认的条款，并写明核实结果。");
    await step("记录条款依据");
    unchanged();
    await checkRule(code,target,issue.id,"confirmed",reason);
    return {answer:"已记录核实结果，原条款未改动。"};
  }
  let file=pending?.file;
  if(attachment) {
    await step("小文正在读取 "+attachment.name,0);
    file=await extract(attachment);
    await step("小文正在交接 "+file.rows.length+" 条原文",0,true);
  }
  const turns=[...(attachment?[]:pending?.turns||[]),text].filter(Boolean);
  await step("起草条款 · 对照原文和修改要求");
  let plan;
  if(row.batchGate?.kind==="rule" && row.batchGate.stage==="submit" && !file) {
    if(!/病假天数[×*]日工资[×*]20%/.test(text.replace(/\s/g,"")) || !/(?:^|[^0-9])8\s*月/.test(text) || !/全员|全体/.test(text) || /不要|取消|不按|不能|不适用|其他|改为/.test(text))
      return {answer:"请根据客户回函说明 8 月适用范围和病假扣款公式。"};
    plan={...defaults,source:batchSource,scope:"C 公司 8 月全员（22 人）",effectiveDate:"2026-08-01",
      summary:batchClauses(row).join("\n"),evidence:[text],changeReason:text,checking:true};
  } else plan=propose(row,defaults,turns,file);
  await step("适用与资料 · 核实生效日期和人员范围");
  if(plan.ask) return {answer:plan.ask,pending:{turns,file,preview:plan.preview,options:plan.options,at:d?.at}};
  const {items,validation}=inspectPlan(row,plan);
  await step("整版核对 · "+items.length+" 条记录，"+validation.checks.length+" 项试算");

  await step(validation.ok?"审核发布 · 整理差异，准备确认":"试算未通过 · 整理待修订项");
  unchanged();
  const saved=await saveRuleDraft(code,plan.summary,plan.source,"edit",target,plan);
  const checked=await runRuleValidation(code,{...target,draftAt:saved.at});
  return {answer:checked.validation.ok ? "已保存草案，"+checked.validation.checks.length+" 项试算通过。" : "草案已保存。试算未通过，请先修正下方问题。"};
}
