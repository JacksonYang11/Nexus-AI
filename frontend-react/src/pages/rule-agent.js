import {readChange, replaceRate, nightMaterial, nightClause, mergeClause} from "./rule-parse.js";
import {reviseRules, setupTemplate} from "./company-intake.js";
import {ruleItems, validateRulePlan} from "../ruleEngine.js";

export const submitText="确认全部条款并提交审核";
export const approveText="批准并发布";
export const unresolved=draft=>draft?.items?.filter(item=>item.issue && !item.resolution) || [];
export const expected=row=>({version:row.versions.length,revision:row.setup?.revision,draftAt:row.ruleDraft?.at});
const question=/^(?:查|显示|请问|看看|能否|是否|哪些|为什么|如何|怎么)|[?？]|多少|有哪些|哪天|几号|什么|可不可以/;

export function readOrder(text) {
  const q=text.trim().replace(/[。！!]$/,"");
  if(/^(?:确认全部条款并提交审核|确认并提交审核|确认送审|提交审核|确认提交审核|重新提交审核)$/.test(q)) return "submit";
  if(/^(?:确认)?(?:批准并发布|同意并发布)$/.test(q)) return "publish";
  if(/^退回(?:修改)?[：:，,\s]/.test(q) && !question.test(q)) return "return";
  if(/^(?:重新校验|计算校验|重新试算)$/.test(q)) return "validate";
  if(/^(?:取消|先不改|算了|暂不修改|清除指令)/.test(q)) return "cancel";
  if(question.test(q) || /(?:不要|别改|不修改|不调整|暂不|不要发布|不提交)/.test(q)) return "query";
  return "edit";
}

export function queryRules(q,row) {
  const data=row.ruleDraft || row.versions.at(-1);
  if(!data) return "还没有可查阅的规则，请先发送公司资料。";
  if(/差异|改动|变更/.test(q)) {
    const changes=data.items?.filter(i=>i.kind!=="unchanged");
    return changes?.map(i=>(i.before||"新增")+" → "+(i.text||"移除")).join("\n") || "当前没有条款变更。";
  }
  if(/公式|试算|计算/.test(q)) return data.validation?.checks.map(c=>c.label+"　"+c.expression+"　"+(c.ok?(c.actual==null?"通过":c.actual+" 元"):c.error)).join("\n") ||
    data.summary.split("\n").filter(line=>/[×÷%]/.test(line)).join("\n") || "当前没有试算记录。";
  if(/夜餐|夜班/.test(q)) return data.summary.split("\n").find(line=>nightClause.test(line)) || "没有找到夜餐补助条款。";
  if(/依据|来源/.test(q)) return [data.source,...data.evidence||[]].join("\n");
  if(/状态|进度|审核/.test(q)) return row.rule;
  return reviseRules("查看"+q,{...data,materials:data.materials||[]}).answer || data.summary;
}

// Interpret an instruction against the current snapshot. Never save an incomplete proposal.
export function propose(row,defaults,turns,file) {
  const latest=row.versions.at(-1);
  const draft=row.ruleDraft;
  const base=draft || latest;
  const original=base?.summary || (row.setup ? setupTemplate(row.setup) : "");
  const first=!draft && !!latest;
  const spoken=turns.join("\n补充答复　");
  const raw=[file?.text,spoken].filter(Boolean).join("\n补充答复　");
  const words=raw.replace(/\s/g,"");
  if([...words.matchAll(/([ABC])(?:公司|单位)/gi)].some(m=>m[1].toUpperCase()!==row.code))
    throw Error("提到的公司与当前档案不符，请先切换到对应公司。");
  const normalized=raw.replace(/(?:从|自)?(\d{1,2})月(?:份)?(?:开始|起|生效)/g,"$1月1日起")
    .replace(/(^|　)(?:不变|照旧|还是原来的人)(?:[。！!]|$)/g,"$1范围不变");
  const parsed=readChange(normalized,original,row.month,!!file);
  if(/(?:少算|漏记|漏算|多记|多算)/.test(words)&&/夜班|考勤/.test(words)) throw Error("这是当期考勤更正，请交给小文核实，当前规则未修改。");
  const rates=file?.rows.filter(r=>r.newRate!==undefined) || [];
  if(rates.length) parsed.rate=rates.length===1 ? rates[0].newRate : "";
  const scopeText=raw.split("\n补充答复　").map(t=>t.match(/(?:适用范围|适用人员|仅适用|只适用)(?:改为|改成|调整为|是|为|于|[：:])?\s*([^，。；,;\n]+)/)?.[1]?.trim()).filter(v=>v && !/^(不变|照旧|沿用原范围)$/.test(v)).at(-1);
  const plan={...defaults,checking:true,
    evidence:[...(draft?.evidence||[]),...(file?.rows.map(r=>file.name+" · "+r.place+"　"+r.text)||[]),...turns.map(t=>"对话　"+t)],
    source:file ? "小文提取 · "+file.name : draft?.source || "小规对话"+(latest?" · 基于 V"+latest.version:""),
    changeReason:turns.join("，") || file?.name || "整理建档资料",
    scope:scopeText || (/范围不变/.test(normalized) && base?.scope) || parsed.scope || (!first ? defaults.scope : ""),
    effectiveDate:parsed.effectiveDate || (!first ? defaults.effectiveDate : "")
  };
  let summary;
  const restore=words.match(/^恢复(?:到|至)?V(\d+)/i);
  if(restore) {
    const version=row.versions.find(v=>v.version===Number(restore[1]));
    if(!version) throw Error("没有找到该版本。");
    summary=version.summary;
    plan.source="恢复自 V"+version.version;
    if(version.materials) plan.materials=version.materials;
    plan.formula=version.formula || "";
    plan.expectedAmount=version.expectedAmount ?? "";
  } else if(file && !parsed.kind) return {ask:"这份文件只调整个别条款，还是整套替换现行规则？",options:["局部调整","整套替换"]};
  else if(file && parsed.kind==="full") {
    summary=file.text.split("\n").filter(v=>!/^(适用范围|适用人员|生效日期|整套替换)[：:\s]/.test(v)).join("\n");
  } else if(parsed.night && !/^第\s*\d+\s*条(?:改为|改成)/.test(turns[0]||"")) {
    if(!parsed.rate) return {ask:"请明确夜餐补助的新单价，例如「每班 18 元」。"};
    if(parsed.index<0 && parsed.lines.some(line=>nightClause.test(line))) throw Error("找到多条夜餐标准，请提供具体条款编号和新条文。");
    const line=parsed.index<0 ? "夜餐补助　每班 "+parsed.rate+" 元。" : replaceRate(parsed.lines[parsed.index],parsed.rate);
    if(!line) throw Error("无法确定原单价，请说明需要替换的完整条款。");
    summary=mergeClause(parsed.lines,parsed.index<0?parsed.lines.length:parsed.index,line);
  } else {
    const command=(file?.text || turns[0] || "").trim();
    const numbered=command.match(/^第\s*(\d+)\s*条(?:改为|改成|调整为|[：:])\s*(.+)$/s);
    if(numbered) {
      const index=parsed.lines.findIndex(line=>line.replace(/\s/g,"").startsWith("第"+numbered[1]+"条"));
      if(index<0 && parsed.lines.some(line=>/^第\s*\d+.*条/.test(line))) throw Error("没有匹配到该条款编号，请核对原文。");
      const i=index>=0?index:Number(numbered[1])-1;
      if(!parsed.lines[i]) throw Error("没有找到这条规则。");
      const prefix=index>=0?parsed.lines[i].split("　").slice(0,2).join("　")+"　":"";
      summary=mergeClause(parsed.lines,i,prefix+numbered[2]);
    } else if(/^(?:新增|补充)月度资料[：:]/.test(command)) {
      const material=command.slice(7).trim();
      if(material.split("·").filter(v=>v.trim()).length<3) throw Error("请按「新增月度资料：名称 · 字段 · 必交条件」补充。");
      plan.materials=[...plan.materials,material];
      summary=original;
    } else if(/^试算公式[：:]/.test(command)) {
      const match=command.match(/^试算公式[：:]\s*(.+?)[，,；;]\s*预期(?:金额)?[：:]?\s*(\d+(?:\.\d+)?)元?$/);
      if(!match) throw Error("请写明试算公式和预期金额。");
      plan.formula=match[1];plan.expectedAmount=Number(match[2]);summary=original;
    } else if(!latest && !draft && /^根据建档资料起草/.test(command)) summary=original;
    else {
      const edit=reviseRules(command,{...defaults,summary:original});
      if(!edit.summary) throw Error(edit.answer || "请说明原条款和新标准。");
      summary=edit.summary;
      Object.assign(plan,edit.update);
    }
  }
  if(!summary?.trim()) throw Error("未找到可以采用的薪资条款。");
  if(/\d{1,2}[月./-]\d{1,2}(?:日|号|起|生效|$)/.test(words) && !parsed.effectiveDate && !restore)
    throw Error("生效日期无效或存在冲突，请写明一个有效的日期。");
  const preview={summary,scope:plan.scope,effectiveDate:plan.effectiveDate,source:plan.source};
  if(!plan.effectiveDate) return {preview,ask:"从哪一天开始执行？请写明生效日期。",options:[row.month+"-01 起生效"]};
  if(!plan.scope) return {preview,ask:"新标准适用哪些人？",options:["适用范围不变","全体员工"]};
  if(nightClause.test(summary) && !plan.materials.some(s=>/考勤/.test(s)&&/夜班/.test(s))) plan.materials=[...plan.materials,nightMaterial];
  if(summary===original && first && !restore && parsed.night && !file) throw Error("新旧标准一致，请核对变更内容。");
  return {...plan,summary};
}

export function inspectPlan(row,plan) {
  const prior=row.versions.at(-1);
  const items=ruleItems(plan.summary,plan.source,prior);
  const validation=validateRulePlan(row.code,{...plan,expectedAmount:plan.expectedAmount===""?null:plan.expectedAmount},prior);
  return {items,validation};
}
