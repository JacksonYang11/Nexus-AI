import { useLayoutEffect, useRef, useState } from "react";
import { accounts, useAccount } from "../accounts.js";
import { useBoard, saveSetup } from "../board.js";
import { Office, roles, IntakeData } from "../runtime.js";
import { openPreview } from "../shared/file-preview.jsx";
import Icon from "../Icon.jsx";
import { usePortrait } from "./Workspace.jsx";
import { SetupRules } from "./Company.jsx";
import "../styles/setup-desk.css";

const steps = ["客户资料", "计薪口径", "核对交接"];
const draftKey = code => "nexus:setup:draft:" + code;
const when = new Intl.DateTimeFormat("zh-CN", {
  month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", second:"2-digit", hour12:false,
});

function initialDraft(code, row) {
  const source = row?.setup;
  try {
    const saved = JSON.parse(sessionStorage.getItem(draftKey(code)));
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
    update({ attachments:[file.name], recognized:unique.size, issues:s.issues.length,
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
    <input hidden type="file" ref={picker} aria-label="选择员工表" accept=".xlsx,.xls,.csv,.tsv"
      onChange={e => { read(e.target.files[0]); e.target.value = ""; }}/>
    {reading ? <div className="sd-progress" role="status">小文正在识别表头、核对员工编号…</div>
      : !draft.attachments.length ? <button type="button" className="sd-drop" onClick={() => picker.current.click()}>
        <Icon name="folder"/><span>拖入或选择员工表<small>可选　·　XLSX、XLS、CSV、TSV</small></span>
      </button>
      : <div className="sd-file">
        <div className="co-line">
          <strong>{draft.attachments[0]}</strong>
          <div className="co-actions">
            {doc && <button type="button" className="co-btn" onClick={() => openPreview(doc,index)}>预览原表</button>}
            <button type="button" className="co-btn" onClick={() => picker.current.click()}>重新选择</button>
            <button type="button" className="co-btn" onClick={() => {
              setDoc(null);
              update({ attachments:[], recognized:null, issues:0, sheet:"" });
            }}>移除</button>
          </div>
        </div>
        {doc?.sheets.length > 1 && <select aria-label="员工表工作表" value={index}
          onChange={e => select(doc,Number(e.target.value))}>
          {doc.sheets.map((s,i) => <option value={i} key={i}>{s.name}</option>)}
        </select>}
        {sheet ? <>
          <p>{sheet.name} · {sheet.cleanRows.length} 行 · {draft.recognized ? draft.recognized + " 个唯一编号" : "未识别有效员工编号，请填写人数"}</p>
          {sheet.issues.length > 0 && <p className="sd-alert">{sheet.issues.length} 项待核对 · {sheet.issues[0].message}</p>}
        </> : <p>仅保留文件名，重新选择文件后可预览原表。</p>}
      </div>}
  </div>;
}

function Summary({ draft }) {
  const pairs = [
    ["客户公司", draft.name], ["服务类型", draft.service], ["员工人数", draft.count + " 人"],
    ["计薪方式", draft.period], ["计薪基数", draft.base], ["标准工时 / 天数", draft.attendance],
    ["发薪日", draft.payDay], ["补贴与扣减", draft.extras], ["员工表", draft.attachments.join("、")],
  ];
  return <dl className="sd-summary">{pairs.map(([key, value]) =>
    <div key={key}><dt>{key}</dt><dd>{value || "—"}</dd></div>)}</dl>;
}

function ProfileForm({ code, row, create, draft, update, reading, busy, err, error }) {
  const created = useRef(null);
  const [saving, setSaving] = useState(false);
  const step = draft.step;
  const mismatch = !!draft.recognized && Number(draft.count) !== draft.recognized;
  const bind = name => ({ value:draft[name], onChange:e => update({ [name]:e.target.value }) });

  function submit(e) {
    e.preventDefault();
    if (reading || saving) return;
    if (!draft.name.trim()) return error("请输入公司名称。");
    if (step === 1 && (!draft.base.trim() || !draft.attendance.trim())) return error("请补充计薪基数和标准工时或天数。");
    if (step < 2) return update({step:step + 1});
    const { name, service, count, period, base, attendance, extras, payDay, attachments } = draft;
    try {
      setSaving(true);
      created.current ??= row?.code || create(name.trim());
      saveSetup(created.current, {
        version:draft.version, service, count:Number(count), period, base:base.trim(), attendance:attendance.trim(),
        extras:extras.trim(), payDay:payDay.trim(), attachments,
        summary:[service, count + " 人", period, base.trim(), attendance.trim()].join(" · "),
      });
      try { sessionStorage.removeItem(draftKey(code)); } catch {}
      Office.setup(created.current, 1);
    } catch (err) {
      setSaving(false);
      if (!created.current) update({step:0});
      error(err.message);
    }
  }

  return <form className="co-panel sd-form" onSubmit={submit}>
    <ol className="sd-steps">{steps.map((label,i) => <li key={i} aria-current={step === i ? "step" : undefined}
      data-done={step > i}><i>{i < step ? <Icon name="check"/> : i+1}</i>{label}</li>)}</ol>
    <div hidden={step !== 0}>
      <h2>{row ? "编辑公司资料" : "创建公司"}</h2>
      <fieldset disabled={step !== 0 || saving} className="sd-fields">
        <label className="sd-wide">公司名称<input required maxLength={60} placeholder="填写客户公司名称"
          readOnly={!!row || !!created.current} {...bind("name")}/></label>
        <label>服务类型<select {...bind("service")}>
          {["劳务派遣","薪酬代算","业务外包"].map(x => <option key={x}>{x}</option>)}
        </select></label>
        <label>员工人数<input type="number" placeholder="输入人数或导入员工表" min="1" max="999999" required {...bind("count")}/></label>
        <div className="sd-wide"><SheetUpload {...{draft, update, reading, busy, error}}/></div>
      </fieldset>
    </div>
    {step === 1 && <div>
      <h2>确认计薪口径</h2>
      <div className="sd-fields">
        <label>计薪方式<select {...bind("period")}>{["月薪","日薪","时薪"].map(x => <option key={x}>{x}</option>)}</select></label>
        <label>发薪日<input placeholder="如次月 15 日（选填）" maxLength={50} {...bind("payDay")}/></label>
        <label>计薪基数<input placeholder="如按员工表内基本工资" required maxLength={120} {...bind("base")}/></label>
        <label>标准工时 / 天数<input placeholder="如每日 8 小时，月计薪 22 天" required maxLength={120} {...bind("attendance")}/></label>
        <label className="sd-wide">补贴与扣减<textarea placeholder="如夜班津贴、缺勤扣减等约定（选填）" maxLength={500} {...bind("extras")}/></label>
      </div>
    </div>}
    {step === 2 && <div><h2>核对公司档案</h2><Summary draft={draft}/></div>}
    {mismatch && step !== 1 && <p className="sd-alert">员工表识别到 {draft.recognized} 个唯一编号，建档将使用填写的 {draft.count} 人。</p>}
    {step === 2 && (mismatch || draft.issues > 0) &&
      <label className="sd-confirm"><input required type="checkbox"/>已核对员工表，按填写人数建档</label>}
    {err && <p role="alert">{err}</p>}
    <div className="co-actions">
      {step > 0 && <button type="button" className="co-btn" disabled={saving} onClick={() => update({step:step-1})}>
        {step === 2 ? "返回修改" : "上一步"}</button>}
      <button type="submit" className="co-btn primary" disabled={reading || saving}>
        {step === 0 ? "下一步" : step === 1 ? "核对档案" : saving ? "交接中…" : "保存并交给小规"}<Icon name="arrow"/>
      </button>
    </div>
  </form>;
}

function feedback(row, draft, role, reading) {
  if (role === 0) {
    if (reading) return "我在查找员工编号，核对重复和缺失项。";
    if (draft.step === 2) return "请核对这份档案。确认后我会交给阿岚，请小规拟定计薪规则。";
    if (draft.step === 1) return "请填写公司约定的工资标准和考勤口径，小规会据此起草条款。";
    if (draft.recognized) return "我在" + draft.sheet + "里核对到 " + draft.recognized + " 个唯一员工编号，请确认建档人数。";
    return row ? "请核对这家公司的资料，更新后我会交给小规复核规则。" : "我们先登记客户资料。可以手动填写人数，或把员工表交给我核对。";
  }
  if (row.ruleDraft?.stage === "review") return "规则已提交审核，请审核经理核对条款。";
  if (row.ruleDraft?.stage === "returned") return "审核经理已退回，请修改后重新提交。" + (row.ruleDraft.reason || "");
  if (row.configured && !row.ruleDraft) return "当前规则已发布。可以在公司档案中查看，也可以继续修订。";
  return row.setup ? "收到小文交来的资料了。" + row.name + "登记了 " + row.setup.count + " 人，按" + row.setup.period + "计薪。请核对条款。"
    : "还没收到完整资料，请先找小文登记公司档案。";
}

function Discussion({ role, row, draft, reading }) {
  const [, name, job] = roles[role];
  const portrait = usePortrait(role,"working",true);
  const brief = feedback(row,draft,role,reading);
  const [messages, setMessages] = useState([]);
  const list = useRef(null);
  const source = role === 1 ? row.setup : draft;
  const records = [...(row?.setup?.events || [])];
  const manager = accounts.find(a => a.id === "manager").name;
  const versions = row?.versions || [];
  for (const item of [...versions, row?.ruleDraft].filter(Boolean)) {
    for (const r of item.returns || []) {
      records.push({at:r.submittedAt,from:r.submittedBy,to:r.reviewer,action:"提交规则审核"});
      records.push({at:r.at, from:r.reviewer, to:r.submittedBy, action:"规则退回 · " + r.reason});
    }
    if (item.submittedAt && item.stage !== "returned") records.push({
      at:item.submittedAt, from:item.submittedBy, to:item.operator || manager, action:"提交规则审核",
    });
    if (item.version && item.operator && item.at) records.push({
      at:item.at, from:item.operator, to:item.submittedBy || "小规", action:"发布规则 V" + item.version,
    });
  }
  records.sort((a,b) => b.at - a.at);
  useLayoutEffect(() => { list.current.scrollTop = list.current.scrollHeight; }, [brief,messages]);

  function ask(text) {
    text = text.trim();
    if (!text) return;
    let reply = brief;
    if (/人数|多少人|几人|多少名/.test(text)) reply = source?.count ? "登记人数为 " + source.count + " 人。" : "人数还没填写。可以上传员工表，我会按工号去重统计。";
    else if (/工资|算薪|计薪|工时|考勤/.test(text)) reply = source?.base && source.attendance
      ? "按" + source.period + "计薪。工资标准为「" + source.base + "」，考勤口径为「" + source.attendance + "」。这里只处理公司档案和规则。"
      : "还需要确认工资标准和工时口径。建档完成后再由小规制定规则。";
    else if (/员工表|资料|文件/.test(text)) reply = source?.attachments.length
      ? "档案记录的员工表为 " + source.attachments.join("、") + "。原文件仅在导入时可预览。"
      : "可以在小文工位导入带有员工编号的 XLSX、XLS、CSV 或 TSV 表，或直接填写总人数。";
    setMessages(previous => [...previous,{text,reply}].slice(-8));
  }

  return <aside className="sd-side">
    <div {...portrait} className="work-profile" data-actor={role}>
      <div><small>{role ? "规则制定" : "公司建档"}</small><h1>{name}</h1><span>{job}</span></div>
    </div>
    <div className="sd-chat glass">
      <div role="log" ref={list} className="sd-log">
        <b>{name}</b><p>{brief}</p>
        {messages.map(({text,reply},i) => <div key={i}>
          <p className="sd-question">{text}</p><b>{name}</b><p>{reply}</p>
        </div>)}
      </div>
      <form className="sd-composer" onSubmit={e => {
        e.preventDefault();
        ask(e.currentTarget.elements.message.value);
        e.currentTarget.reset();
      }}>
        <input name="message" maxLength={240} aria-label={"与" + name + "对话"} placeholder={role ? "询问计薪口径…" : "询问员工表或人数…"}/>
        <button aria-label="发送"><Icon name="arrow"/></button>
      </form>
    </div>
    {records.length > 0 && <section className="sd-history glass">
      <h2>交接记录</h2>
      {records.map(({at,from,to,action},i) => <div key={i}>
        <span>{from} → {to}</span><time>{when.format(at)}</time><p>{action}</p>
      </div>)}
    </section>}
  </aside>;
}

export default function SetupDesk({code, role}) {
  const account = useAccount();
  const { rows, createCompany } = useBoard();
  const row = rows.find(r => r.code === code);
  const [draft, setDraft] = useState(() => initialDraft(code, row));
  const [reading, busy] = useState(false);
  const [err, error] = useState("");
  const review = !!row?.setup || !!row?.versions.length;
  const details = () => Office.company(code);

  function update(fields) {
    const next = { ...draft, ...fields };
    setDraft(next);
    error("");
    try { sessionStorage.setItem(draftKey(code), JSON.stringify(next)); } catch {}
  }
  if (code !== "new" && !row) return <section className="wb-co">
    <div className="co-panel"><h2>该客户已删除</h2>
      <button className="co-link" onClick={Office.clients}>返回客户列表</button></div>
  </section>;
  const locked = account.id !== "sales" || row?.ruleDraft?.stage === "review";
  const visible = locked ? (row?.setup || {step:0, attachments:[]}) : draft;
  return <section className="work-page sd-desk" style={{"--tone":"var(--nx-lime)"}}>
    <div className="sd-toolbar">
      <button onClick={row ? details : Office.clients}><Icon name="back"/>{row ? "公司详情" : "我的客户"}</button>
      <strong>{row?.name || visible.name || "新建客户"}</strong>
      <div className="sd-tabs" role="group" aria-label="建档工位">
        {roles.slice(0,2).map(([,name],i) => <button key={i} aria-pressed={role === i} disabled={i === 1 && !review}
          onClick={() => { if (i !== role) Office.setup(code, i); }}>{name}<span>{i ? "制定规则" : "整理资料"}</span></button>)}
      </div>
    </div>
    <div className="work-columns">
      <Discussion draft={visible} {...{row,role,reading}}/>
      <div className="wb-co sd-panel">
        {role === 1 ? <SetupRules row={row} next={details}/> :
          locked ? <section className="co-panel">
            <h2>公司资料</h2>
            {row?.setup && <Summary draft={{...row.setup,name:row.name}}/>}
            <p>{row?.ruleDraft?.stage === "review" ? "规则审核中，暂时无法修改公司资料。" : "公司资料由业务员登记和维护。"}</p>
          </section> :
          <ProfileForm {...{draft,row,code,update,reading,busy,err,error}} create={createCompany}/>}
      </div>
    </div>
  </section>;
}
