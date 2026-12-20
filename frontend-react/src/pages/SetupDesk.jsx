import { tabStore } from "../dataStore.js";
import { useText } from "./Appearance.jsx";
import PromptBar from "./PromptBar.jsx";
import { setupPrompts } from "./deskPrompts.js";
import { RuleIntake } from "./RuleChange.jsx";
import { pendingRuleRequest, sendRuleRequest } from "./rule-request.js";
import { changeIntent, readChange } from "./rule-parse.js";
import { month } from "../boardState.js";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { accounts, useAccount } from "../accounts.js";
import { useBoard, saveSetup } from "../board.js";
import { Docs, Office, roles, IntakeData, deskTextures, reduced } from "../runtime.js";
import { openPreview } from "../shared/file-preview.jsx";
import Icon from "../Icon.jsx";
import { usePortrait } from "./Workspace.jsx";
import { useChatZoom } from "./ChatZoom.jsx";
import { ZoomForm } from "./ZoomForm.jsx";
import { SetupRules } from "./Company.jsx";
import RuleRelay from "./RuleRelay.jsx";
import "../styles/setup-desk.css";

const steps = ["客户资料", "计薪标准", "核对交接"];
const draftKey = code => "nexus:setup:draft:" + code;
const when = new Intl.DateTimeFormat("zh-CN", {
  month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", second:"2-digit", hour12:false,
});

function initialDraft(code, row) {
  const source = row?.setup;
  try {
    const saved = JSON.parse(tabStore.getItem(draftKey(code)));
    if (saved && saved.version === (source?.revision || 0)) return saved;
  } catch {}
  return {
    version:source?.revision || 0, step:0, name:row?.name || "", service:source?.service || "劳务派遣",
    count:source?.count || "", period:source?.period || "月薪", payDay:source?.payDay || "",
    attendance:source?.attendance || "", base:source?.base || "", extras:source?.extras || "",
    attachments:source?.attachments || [],
  };
}

function SheetUpload({ draft, update, reading, busy, error }) {
  const ui = useText();
  const picker = useRef(null);
  const [doc, setDoc] = useState(null);
  const [index, setIndex] = useState(0);
  const [dragging, drag] = useState(false);
  const sheet = doc?.sheets[index];

  function select(file, i) {
    const s = file.sheets[i];
    const unique = new Set(s.cleanRows.map(r => r[s.idIndex]).filter(v =>
      v != null && !["", "未缓存公式","待归属","未归属"].includes(String(v).trim())));
    setDoc(file);
    setIndex(i);
    const column = pattern => s.headers.findIndex(value => pattern.test(String(value).trim()));
    const job = column(/^(岗位|职务|职位|岗位名称)$/);
    const base = column(/^(基本工资|月薪标准|工资标准|标准工资|底薪)([（(]元[）)])?$/);
    const roster = s.idIndex < 0 || job < 0 || base < 0 || unique.size !== s.cleanRows.length ? [] :
      s.cleanRows.map(r => ({id:String(r[s.idIndex] ?? "").trim(), job:String(r[job] ?? "").trim(), base:String(r[base] ?? "").trim()}));
    update({ roster, attachments:[file.name], recognized:unique.size, issues:s.issues.length,
      sheet:s.name, count:draft.count || unique.size || "" });
  }

  async function read(file) {
    if (!file || reading) return;
    error("");
    if (!/\.(xlsx?|csv|tsv)$/i.test(file.name)) {
      error("员工表请使用 XLSX、XLS、CSV 或 TSV 文件。");
      return;
    }
    busy(true);
    try {
      const [result] = await Promise.all([
        IntakeData.read(file), new Promise(resolve => setTimeout(resolve, 750)),
      ]);
      select(result, 0);
    } catch (err) {
      error(err.message);
    } finally { busy(false); }
  }
  return <div className="sd-import" data-drag={dragging}
    onDragOver={e => { e.preventDefault(); drag(true); }}
    onDragLeave={() => drag(false)}
    onDrop={e => { e.preventDefault(); drag(false); read(e.dataTransfer.files[0]); }}>
    <input hidden type="file" ref={picker} aria-label={ui("选择员工表")} accept=".xlsx,.xls,.csv,.tsv"
      onChange={e => { read(e.target.files[0]); e.target.value = ""; }}/>
    {reading ? <div className="sd-progress" role="status">{ui("小文正在识别表头、核对员工编号…")}</div>
      : !draft.attachments.length ? <button type="button" className="sd-drop" onClick={() => picker.current.click()}>
        <Icon name="folder"/><span>{ui("拖入或选择员工表")}<small>{ui("可选　·　XLSX、XLS、CSV、TSV")}</small></span>
      </button>
      : <div className="sd-file">
        <div className="co-line">
          <strong>{draft.attachments[0]}</strong>
          <div className="co-actions">
            {doc && <button type="button" className="co-btn" onClick={() => openPreview(doc,index)}>{ui("预览原表")}</button>}
            <button type="button" className="co-btn" onClick={() => picker.current.click()}>{ui("重新选择")}</button>
            <button type="button" className="co-btn" onClick={() => {
              setDoc(null);
              update({ roster:[], attachments:[], recognized:null, issues:0, sheet:"" });
            }}>{ui("移除")}</button>
          </div>
        </div>
        {doc?.sheets.length > 1 && <select aria-label={ui("员工表工作表")} value={index}
          onChange={e => select(doc,Number(e.target.value))}>
          {doc.sheets.map((s,i) => <option value={i} key={i}>{s.name}</option>)}
        </select>}
        {sheet ? <>
          <p>{sheet.name} · {sheet.cleanRows.length} {ui("行 ·")} {ui(draft.recognized ? draft.recognized + " 个唯一编号" : "未识别有效员工编号，请填写人数")}</p>
          {sheet.issues.length > 0 && <p className="sd-alert">{sheet.issues.length} {ui("项待核对 ·")} {ui(sheet.issues[0].message)}</p>}
        </> : <p>{ui("仅保留文件名，重新选择文件后可预览原表。")}</p>}
      </div>}
  </div>;
}

function Summary({ draft }) {
  const ui = useText();
  const pairs = [
    ["客户公司", draft.name], ["服务类型", draft.service], ["员工人数", draft.count + " 人"],
    ["计薪方式", draft.period], ["计薪基数", draft.base], ["标准工时 / 天数", draft.attendance],
    ["发薪日", draft.payDay], ["补贴与扣减", draft.extras], ["员工表", draft.attachments.join("、")],
  ];
  return <dl className="sd-summary">{pairs.map(([key, value]) =>
    <div key={key}><dt>{ui(key)}</dt><dd>{ui(value || "—")}</dd></div>)}</dl>;
}

function ProfileForm({ code, row, create, draft, update, reading, busy, err, error, onTransfer }) {
  const ui = useText();
  const created = useRef(null);
  const [saving, setSaving] = useState(false);
  const step = draft.step;
  const mismatch = !!draft.recognized && Number(draft.count) !== draft.recognized;
  const bind = name => ({ value:draft[name], onChange:e => update({ [name]:e.target.value }) });

  async function submit(e) {
    e.preventDefault();
    if (reading || saving) return;
    if (!draft.name.trim()) return error("请输入公司名称。");
    if (step === 1 && (!draft.base.trim() || !draft.attendance.trim())) return error("请补充计薪基数和标准工时或天数。");
    if (step < 2) return update({step:step + 1});
    const { name, service, count, period, base, attendance, extras, payDay, attachments } = draft;
    try {
      setSaving(true);
      created.current ??= row?.code || await create(name.trim());
      const saved = await saveSetup(created.current, {
        version:draft.version, service, count:Number(count), period, base:base.trim(), attendance:attendance.trim(),
        extras:extras.trim(), payDay:payDay.trim(), attachments,
        summary:[service, count + " 人", period, base.trim(), attendance.trim()].join(" · "),
      }, period === "月薪" ? draft.roster : []);
      try { tabStore.removeItem(draftKey(code)); } catch {}
      document.querySelector(".sd-form-dialog[open] .sd-expand")?.click();
      if (saved.revision !== draft.version && !reduced.matches) onTransfer(created.current);
      else Office.setup(created.current, 1);
    } catch (err) {
      setSaving(false);
      if (!created.current) update({step:0});
      error(err.message);
    }
  }

  return <form className="co-panel sd-form" onSubmit={submit}>
    <ol className="sd-steps">{steps.map((label,i) => <li key={i} aria-current={step === i ? "step" : undefined}
      data-done={step > i}><i>{i < step ? <Icon name="check"/> : i+1}</i>{ui(label)}</li>)}</ol>
    <div hidden={step !== 0}>
      <h2>{ui(row ? "编辑公司资料" : "创建公司")}</h2>
      <fieldset disabled={step !== 0 || saving} className="sd-fields">
        <label className="sd-wide">{ui("公司名称")}<input required maxLength={60} placeholder={ui("填写客户公司名称")}
          readOnly={!!row || !!created.current} {...bind("name")}/></label>
        <label>{ui("服务类型")}<select {...bind("service")}>
          {["劳务派遣","薪酬代算","业务外包"].map(x => <option key={x} value={x}>{ui(x)}</option>)}
        </select></label>
        <label>{ui("员工人数")}<input type="number" placeholder={ui("输入人数或导入员工表")} min="1" max="999999" required {...bind("count")}/></label>
        <div className="sd-wide"><SheetUpload {...{draft, update, reading, busy, error}}/></div>
      </fieldset>
    </div>
    {step === 1 && <div>
      <h2>{ui("确认计薪标准")}</h2>
      <div className="sd-fields">
        <label>{ui("计薪方式")}<select {...bind("period")}>{["月薪","日薪","时薪"].map(x => <option key={x} value={x}>{ui(x)}</option>)}</select></label>
        <label>{ui("发薪日")}<input placeholder={ui("如次月 15 日（选填）")} maxLength={50} {...bind("payDay")}/></label>
        <label>{ui("计薪基数")}<input placeholder={ui("如按员工表内基本工资")} required maxLength={120} {...bind("base")}/></label>
        <label>{ui("标准工时 / 天数")}<input placeholder={ui("如每日 8 小时，月计薪 22 天")} required maxLength={120} {...bind("attendance")}/></label>
        <label className="sd-wide">{ui("补贴与扣减")}<textarea placeholder={ui("如夜班津贴、缺勤扣减等约定（选填）")} maxLength={500} {...bind("extras")}/></label>
      </div>
    </div>}
    {step === 2 && <div><h2>{ui("核对公司档案")}</h2><Summary draft={draft}/></div>}
    {mismatch && step !== 1 && <p className="sd-alert">{ui("员工表识别到")} {draft.recognized} {ui("个唯一编号，建档将使用填写的")} {draft.count} {ui("人。")}</p>}
    {step === 2 && (mismatch || draft.issues > 0) &&
      <label className="sd-confirm"><input required type="checkbox"/>{ui("已核对员工表，按填写人数建档")}</label>}
    {err && <p role="alert">{err}</p>}
    <div className="co-actions">
      {step > 0 && <button type="button" className="co-btn" disabled={saving} onClick={() => update({step:step-1})}>
        {ui(step === 2 ? "返回修改" : "上一步")}</button>}
      <button type="submit" className="co-btn primary" disabled={reading || saving}>
        {ui(step === 0 ? "下一步" : step === 1 ? "核对档案" : saving ? "交接中…" : "保存并交给小规")}<Icon name="arrow"/>
      </button>
    </div>
  </form>;
}

function feedback(row, draft, role, reading, sales) {
  if (role === 0) {
    if (reading) return "我正在核对员工编号，检查是否有重复或遗漏。";
    if (draft.step === 2) return "我已整理好客户档案，请您核对。确认后我会请阿岚转交小规起草计薪规则。";
    if (draft.step === 1) return "请告诉我这家公司约定的工资标准和工时安排，小规会据此起草条款。";
    if (draft.recognized) return "我核对了《" + draft.sheet + "》的员工编号，去重后共 " + draft.recognized + " 人。请您确认建档人数。";
    return row ? "请您核对公司资料，更新后我会请小规复核计薪规则。" : "请告诉我客户名称和员工人数。您也可以上传员工表，我来核对人数。";
  }
  const plan = row.ruleDraft;
  if (plan?.stage === "review") {
    if (plan.validation?.ok === false)
      return "本版试算未通过。" + (sales ? "请等审核经理核实差异。" : "请核对试算差异，需要修改的条款可退回业务员。");
    if (plan.approvedAt) return plan.validation?.ok
      ? "本版已获批准，计算校验也已通过。" + (sales ? "正在等经理发布。" : "请确认发布。")
      : "本版已获批准。" + (sales ? "正在等经理校验计算结果。" : "请先校验计算结果，再发布规则。");
    if (plan.returns?.length) return sales ? "阿岚已把修订稿重新交给审核经理，我会跟进审核结果。" : "业务员已重新提交，请对照上次退回意见核对本版修改。";
    return sales ? "阿岚已把您确认的规则交给审核经理，我会跟进审核结果。" : "业务员已提交新版规则，请您核对条款和适用范围。";
  }
  if (plan?.stage === "edit") return "我已保存草稿。请核对条款和来源，确认后再提交审核。";
  if (plan?.stage === "returned") return (sales ? "阿岚已转来退回意见，我会和您一起修改。" : "已退回业务员修改。") + (plan.reason || "");
  const published = row.versions.at(-1);
  if (row.configured && published?.submittedBy) return [published.operator, "已发布", "V"+published.version, published.effectiveDate && published.effectiveDate+" 起"].filter(Boolean).join(" · ");
  if (row.configured) return "这家公司的薪资规则已发布。" + (sales ? "您想调整哪一条？也可以把新制度发给我。" : "您可以查阅历次修订和发布记录。");
  return row.setup ? "我已收到小文整理的资料。" + row.name + "登记了 " + row.setup.count + " 人，按" + row.setup.period + "计薪。请您核对条款。"
    : "公司资料还不齐，请先交给小文建档。";
}

function Discussion({ role, row, draft, reading, intake }) {
  const ui = useText();
  const [, name, job] = roles[role];
  const reviewing = role === 1 && row.ruleDraft?.stage==="review";
  const portrait = usePortrait(role,reviewing ? "waiting":"working",true);
  const { panel, modal, expanded, toggle } = useChatZoom(name, row?.name || draft.name || "新建客户");
  const version = row?.versions.at(-1)?.version;
  const sales = useAccount().id === "sales";
  const brief = role && intake === "reading" ? "小文正在整理原文和出处，我会逐条对照现行规则。" :
    role && (reviewing || row.ruleDraft?.stage==="returned") ? feedback(row,draft,role,reading,sales) :
    role && ["editing","edit","settings"].includes(intake) && version ?
      "我正在修订 V" + version + "，新版发布前仍沿用已生效条款。" :
    feedback(row,draft,role,reading,sales);
  function explain(text) {
    const base = row.versions.at(-1)?.summary || (Office.projects[row.code] ? Docs.data(row.code, "rules").rows.map(r => r.join("　")).join("\n") : "");
    const parsed = readChange(text, base, month);
    const missing = [parsed.index < 0 && "修改哪一条", parsed.night && !parsed.rate && "每班补助多少元",
      !parsed.scope && "适用哪些人", !parsed.effectiveDate && "从哪一天起生效"].filter(Boolean);
    const found = parsed.index >= 0 ? "我找到了原条款「" + parsed.lines[parsed.index] + "」。" : "";
    if (missing.length) return found + "请确认" + missing.join("、") + "。";
    return found + parsed.effectiveDate + " 起，" + parsed.scope + (parsed.night ? "每班发 " + parsed.rate + " 元，其余条款沿用原版" : "适用新标准") + "。请您核对这次调整。";
  }
  const instruction = useRef(role === 1 && pendingRuleRequest(row?.code));
  const receipt = role === 1 && (row.ruleDraft?.stage==="returned" ? row.ruleDraft.at :
    row.ruleDraft?.submittedAt || row.ruleDraft?.returns?.at(-1)?.at || row.versions.at(-1)?.at);
  const [messages, setMessages] = useState(() => instruction.current?.text ?
    [{text:instruction.current.text, reply:explain(instruction.current.text),receipt}] : []);
  const latest = messages.findIndex(message=>message.receipt===receipt);
  const split = latest < 0 ? messages.length : latest;
  const renderMessage = ({text,reply},i) => <div key={i}>
    <p className="sd-question">{text}</p><b>{ui(name)}</b><p>{ui(reply)}</p>
  </div>;
  const list = useRef(null);
  const source = role === 1 ? row.setup : draft;
  const records = [...(row?.setup?.events || [])];
  const manager = accounts.find(a => a.id === "manager").name;
  const versions = row?.versions || [];
  for (const item of [...versions, row?.ruleDraft].filter(Boolean)) {
    const edition = "V" + (item.stage ? item.version+1 : item.version);
    const submissions = [...(item.returns || [])];
    if (item.submittedAt && item.stage!=="returned") submissions.push(item);
    submissions.forEach((event,i) => {
      if (!event.submittedAt) return;
      const label = i ? "重新提交审核" : "提交审核";
      records.push({at:event.submittedAt,from:event.submittedBy,to:event.reviewer || item.operator || manager,
        action:edition+" · "+label+" · "+(event.changeReason || event.source || "小规")});
      if (event.reviewer) records.push({at:event.at,from:event.reviewer,to:event.submittedBy,
        action:edition+" · 规则已退回 · "+event.reason});
    });
    if (item.approvedAt) records.push({at:item.approvedAt,from:item.approvedBy,to:"小规",action:edition+" · 批准规则版本"});
    if (item.validation?.at) records.push({at:item.validation.at,from:item.validation.by,to:"小规",action:edition+" · "+(item.validation.ok ? "计算校验通过" : "计算校验未通过")});
    if (item.version && item.operator && item.at) records.push({
      at:item.at, from:item.operator, to:item.submittedBy || "小规", action:edition+" · 已发布",
    });
  }
  records.reverse().sort((a,b) => b.at - a.at);
  useLayoutEffect(() => { list.current.scrollTop = list.current.scrollHeight; }, [brief,messages]);

  function ask(text) {
    text = text.trim();
    if (!text) return;
    let reply = brief;
    if (role === 1 && text === "规则核对的下一步做什么？") {
      const next = {
        editing:"请您先确认要改的条款、适用人员和生效日期，我再据此起草新版规则。",
        edit:"请先核对条款和来源，接下来要确认适用人员和所需资料。",
        settings:"请确认适用范围、生效日期和每月所需资料，再逐条核对整版规则。",
        check:row.ruleDraft?.validation?.ok === false
          ? "试算结果与预期不符。请您核对公式和金额，重新校验后再提交。"
          : row.ruleDraft?.items?.every(item => item.status === "confirmed")
          ? "全部条款已确认，您可以提交审核。经理批准时会自动校验，校验通过后发布。"
          : "请您逐条核对。遇到疑问，请先核实并记下答复，再确认该条款。",
      };
      reply = next[intake] || (row.configured && !row.ruleDraft && intake !== "reading" ?
        sales ? "如果要修订规则，请告诉我想改哪一条、适用哪些员工、何时生效。我会对照现行版本起草。"
          : "该版已发布，您可以回看核对记录和生效日期。" : brief);
    } else if (role === 1 && text === "已发布的规则是哪一版？") {
      const last = versions.at(-1);
      reply = last ? row.name + "最新发布的是 V" + version + (last.effectiveDate ? "，从 " + last.effectiveDate + " 起生效。" : "，是首次导入的规则。") : "还没有已发布的规则。";
    } else if (role === 1 && text === "还有哪些待核项？") {
      const pending = (row.ruleDraft?.items || []).filter(item => item.status !== "confirmed");
      reply = pending.length ? "还有 " + pending.length + " 条规则需要确认，建议先看「" + (pending[0].issue || pending[0].text || pending[0].before) + "」。" : brief;
    } else if (role === 1 && (changeIntent(text) || (instruction.current &&
        /[年月日号元]|范围|适用|原来|原有|全员|第.+条|每班|夜餐/.test(text) && !/[?？吗]/.test(text)))) {
      const codes = Office.intent(text).codes;
      if (codes.length && codes.some(code => row.code !== code)) {
        reply = "我正在处理" + row.name + "的资料。请先切换到要修改的公司。";
      } else {
        const prior = instruction.current;
        const input = prior?.text ? prior.text + "\n补充答复　" + text : text;
        reply = sendRuleRequest(row, input, prior?.origin);
        if (!reply) {
          instruction.current = {text:input, origin:prior?.origin};
          reply = explain(input);
          if (expanded) toggle();
        }
      }
    } else if (/人数|多少人|几人|多少名/.test(text)) reply = source?.count ? "目前登记了 " + source.count + " 人。" : "人数还没填写。可以上传员工表，我会按工号去重后统计人数。";
    else if (/工资|算薪|计薪|工时|考勤/.test(text)) reply = source?.base && source.attendance
      ? "按" + source.period + "计薪。工资标准为「" + source.base + "」，工时按「" + source.attendance + "」核对。"
      : "请先确认工资标准和工时安排，建档后再拟定计薪规则。";
    else if (/员工表|资料|文件/.test(text)) reply = source?.attachments.length
      ? "我在档案中查到的员工表是 " + source.attachments.join("、") + "。原文件仅在导入时可预览。"
      : "请把带员工编号的表格交给我，支持 XLSX、XLS、CSV 和 TSV。也可以直接填写总人数。";
    setMessages(previous => [...previous,{text,reply,receipt}].slice(-8));
  }

  return <><aside className="sd-side" {...panel}>
    <div {...portrait} className="work-profile" data-actor={role}>
      <div><small>{ui(role ? "规则制定" : "公司建档")}</small><h1>{ui(name)}</h1><span>{ui(job)}</span></div>
    </div>
    <div className="sd-chat glass">
      <div role="log" ref={list} className="sd-log">
        {messages.slice(0,split).map(renderMessage)}
        <b>{ui(name)}</b><p key={receipt}>{ui(brief)}</p>
        {messages.slice(split).map(renderMessage)}
      </div>
      {expanded && <PromptBar items={setupPrompts({role,row,sales,intake})} onPick={ask}/>}
      <form className="sd-composer" onSubmit={e => {
        e.preventDefault();
        const input = e.currentTarget.elements.message;
        if (!input.value.trim()) return;
        ask(input.value);
        e.currentTarget.reset();
        input.focus({preventScroll:true});
      }}>
        <input name="message" aria-haspopup="dialog" maxLength={240} aria-label={ui("与" + name + "对话")} placeholder={ui(role ? "询问计薪标准或说明调整内容…" : "询问员工表或人数…")}/>
        <button aria-label={ui("发送给" + name)}><Icon name="arrow"/></button>
      </form>
    </div>
    {records.length > 0 && <section className="sd-history glass">
      <h2>{ui("交接记录")}</h2>
      {records.map(({at,from,to,action},i) => <div key={i}>
        <span>{ui(from)} → {ui(to)}</span><time>{when.format(at)}</time><p>{ui(action)}</p>
      </div>)}
    </section>}
  </aside>{modal}</>;
}

// Keep a single unsaved rule editor while looking back at this customer's
// source material. The editor is discarded on submission or context change.
let parkedRule;
function useRuleView(row, role, account) {
  const key = [row?.code, row?.setup?.revision, row?.versions.length, row?.ruleDraft?.at, account.id].join(":");
  const canEdit = !!row && account.id === "sales" && row.ruleDraft?.stage !== "review";
  // React renders the destination before the previous desk is unmounted.
  const direct = Office.getSnapshot().editRules;
  const view = useMemo(() => {
    if (!canEdit || parkedRule?.key !== key) return {};
    if (direct && parkedRule.view.ruleForm?.ruleStage !== "edit") return {};
    return parkedRule.view;
  }, [key, canEdit, direct]);
  useLayoutEffect(() => {
    parkedRule = canEdit ? { key, view } : null;
    return () => {
      const next = Office.getSnapshot();
      if (next.page !== "setup" || next.code !== row?.code || next.role === role)
        parkedRule = null;
    };
  }, [key, canEdit, role, row?.code, view]);
  return view;
}

function SetupPath({ code, row, role, transferring, reading, draft, ruleView, intake }) {
  const ui = useText();
  const submitted = row?.ruleDraft?.stage;
  const sample = !!Office.projects[code];
  const handed = sample || !!row?.setup?.events?.some(e => e.from === "阿岚" && e.to === "小规");
  const ready = !!row?.setup || !!row?.versions.length;
  const stage = intake || ruleView.ruleForm?.ruleStage;
  const editing = row?.configured && ["editing","edit","settings","import"].includes(stage);
  const version = "V" + (row?.versions.length || 0);
  const first = intake === "reading" ? "提取条款" : sample ? "查看资料" : transferring ? "交接中" : handed ? "已交接" : role ? "待补充" :
    reading ? "识别中" : draft.step === 2 ? "核对资料" : "整理资料";
  const second = transferring || intake === "reading" ? "接收中" : !ready ? "待交接" : row?.ruleDraft?.approvedAt ? (row.ruleDraft.validation?.ok ? "待发布" : "待校验") : submitted === "review" ? "待审核" :
    submitted === "returned" ? "已退回" : stage === "check" ? "整版核对" : editing ? "修订中" :
    submitted === "edit" ? "草稿" :
    row.configured ? version + " 已发布" : "制定规则";
  function node(i, label) {
    const [id, name] = roles[i];
    const locked = i === 1 && !ready;
    return <button type="button" aria-current={role === i && !locked ? "step" : undefined}
      aria-label={ui(name + "，" + label)} disabled={locked || transferring || reading}
      onClick={() => { if (i !== role) sample && i === 0 ? Office.desk(code, 0) : Office.setup(code, i); }}>
      <span className="sd-face"><img src={deskTextures[id-1].talk} alt=""/></span>
      <span>{ui(name)}<small>{ui(label)}</small></span>
    </button>;
  }
  return <nav className="sd-path" aria-label={ui("建档工位")} data-linked={handed} data-moving={!!transferring || intake === "reading"}>
    {node(0, first)}
    <span className="sd-trace" aria-hidden="true">
      <span>1 0 1 1 0 0 1 0</span>
      <i/>
    </span>
    {node(1, second)}
  </nav>;
}

export default function SetupDesk({code, role}) {
  const ui = useText();
  const account = useAccount();
  const { rows, createCompany } = useBoard();
  const row = rows.find(r => r.code === code);
  const [draft, setDraft] = useState(() => initialDraft(code, row));
  const [reading, busy] = useState(false);
  const [err, error] = useState("");
  const ruleView = useRuleView(row, role, account);
  const [transferring, transfer] = useState(null);
  const [intake, report] = useState("");
  useLayoutEffect(() => {
    if (!transferring) return;
    const toolbar = document.querySelector(".sd-toolbar");
    if (toolbar?.getBoundingClientRect().top < 0)
      toolbar.scrollIntoView({ block: "start", behavior: "smooth" });
    const timer = setTimeout(() => Office.setup(transferring, 1), 1040);
    return () => clearTimeout(timer);
  }, [transferring]);
  const details = () => Office.company(code);

  function update(fields) {
    const next = { ...draft, ...fields };
    setDraft(next);
    error("");
    try { tabStore.setItem(draftKey(code), JSON.stringify({...next,roster:undefined})); } catch {}
  }
  if (code !== "new" && !row) return <section className="wb-co">
    <div className="co-panel"><h2>{ui("该客户已删除")}</h2>
      <button className="co-link" onClick={Office.clients}>{ui("返回客户列表")}</button></div>
  </section>;
  const locked = account.id !== "sales" || row?.ruleDraft?.stage === "review";
  const visible = locked ? (row?.setup || {step:0, attachments:[]}) : draft;
  return <section className="work-page sd-desk" style={{"--tone":"var(--nx-lime)"}}>
    <div className="sd-toolbar">
      <SetupPath {...{code,row,role,reading,transferring,ruleView,intake}} draft={visible}/>
      <div className="sd-client">
        <button onClick={row ? details : Office.clients}><Icon name="back"/>{ui(row ? "公司详情" : "我的客户")}</button>
        <strong>{row?.name || visible.name || ui("新建客户")}</strong>
        {role===1 && <RuleRelay row={row}/>}
      </div>
    </div>
    <div className="work-columns">
      <Discussion key={account.id} draft={visible} {...{row,role,reading,intake}}/>
      <ZoomForm>
        {role === 1 ? <RuleIntake.Provider value={report}><SetupRules row={row} next={details} editorView={ruleView}/></RuleIntake.Provider> :
          locked ? <section className="co-panel">
            <h2>{ui("公司资料")}</h2>
            {row?.setup && <Summary draft={{...row.setup,name:row.name}}/>}
            <p>{ui(row?.ruleDraft?.stage === "review" ? "规则审核中，暂时无法修改公司资料。" : "公司资料由业务员登记和维护。")}</p>
          </section> :
          <ProfileForm {...{draft,row,code,update,reading,busy,err,error}} create={createCompany} onTransfer={transfer}/>}
      </ZoomForm>
    </div>
  </section>;
}
