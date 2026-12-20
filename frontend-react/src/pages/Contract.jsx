import { useText } from "./Appearance.jsx";
import { useLayoutEffect, useRef, useState } from "react";
import { getAccount, useSignedOut } from "../accounts.js";
import { contractPages, downloadContract } from "../contract.js";
import Icon from "../Icon.jsx";
import "../styles/contract.css";

// Each operator sees their own work in this tab. The salary rows and the
// payroll job are intentionally never modified by the contract editor.
const drafts = new Map();

const kinds = { employee:"员工劳动合同", company:"公司派遣协议" };

function initial(person, kind) {
  return {
    ...person, kind, client:person.companyName || person.code+" 公司", agency:"", location:"",
    start:"", end:"", salary:"", payday:"", hours:"标准工时制", version:1,
  };
}

function examples(data) {
  const company = data.companyName || data.code + " 公司";
  const sample = {
    agency:"派遣机构（示例）", client:data.agency === company ? "用工单位（示例）" : company,
    job:"后勤服务员（示例）", start:"2027-01-01", end:"2028-12-31", salary:"4500", payday:"15",
  };
  const next = {...data};
  for (const [key,value] of Object.entries(sample)) if (!next[key].trim()) next[key]=value;
  if (!next.location.trim()) next.location=next.client.slice(0,32)+"项目现场（示例）";
  return next;
}

function ContractForm({data, onChange, onConfirm}) {
  const ui = useText();
  const company = data.kind === "company";
  const term = company ? "协议" : "合同";
  const bind = key => ({
    name:key, required:true, value:data[key],
    onChange:event=>onChange({...data,[key]:event.target.value}),
  });
  const [problem,setProblem] = useState("");
  function confirm(event) {
    event.preventDefault();
    const clean = {...data};
    for (const key of Object.keys(clean)) {
      if (typeof clean[key] !== "string") continue;
      clean[key] = clean[key].trim();
      if (!clean[key]) {
        setProblem("请补齐合同信息。");
        event.currentTarget.elements.namedItem(key)?.focus();
        return;
      }
    }
    if (clean.client.replace(/\s/g,"") === clean.agency.replace(/\s/g,"")) {
      setProblem("派遣单位和用工单位相同，请核实签约主体。");
      event.currentTarget.elements.agency.focus();
      return;
    }
    const anniversary = new Date(clean.start);
    anniversary.setUTCFullYear(anniversary.getUTCFullYear() + 2);
    if (!company && new Date(clean.end).getTime() + 86400000 < anniversary.getTime()) {
      setProblem("本份固定期限派遣合同不足两年，请复核起止日期。");
      event.currentTarget.elements.end.focus();
      return;
    }
    onConfirm(clean);
  }
  return <form onSubmit={confirm} onChange={()=>setProblem("")}>
    <div className="lc-editor">
      <fieldset>
        <legend>{ui(company ? "签约与派遣 · 1 人" : "签约与派遣")}</legend>
        <div className="lc-grid">
          {company && <label>{ui("甲方 · 用工单位")}<input {...bind("client")} maxLength={42}/></label>}
          <label>{ui(company ? "乙方" : "甲方")} {ui("· 派遣单位")}<input {...bind("agency")} placeholder={ui("填写签约单位名称")} maxLength={42}/></label>
          {!company && <label>{ui("用工单位")}<input {...bind("client")} maxLength={42}/></label>}
          <label>{ui("工作岗位")}<input {...bind("job")} placeholder={ui("填写实际岗位")} maxLength={28}/></label>
          <label>{ui("工作地点")}<input {...bind("location")} maxLength={42} placeholder={ui("填写工作地点")}/></label>
        </div>
      </fieldset>
      <fieldset>
        <legend>{ui("期限与报酬")}</legend>
        <div className="lc-grid">
          <label>{term}{ui("起始日")}<input {...bind("start")} type="date" max="9999-12-31"/></label>
          <label>{term}{ui("截止日")}<input {...bind("end")} type="date" min={data.start} max="9999-12-31"/></label>
          <label>{ui("月基本工资（元）")}<input {...bind("salary")} type="number" min="0.01" max="99999999.99" step="0.01" placeholder={ui("按约定填写")}/></label>
          <label>{ui("每月发薪日")}<input {...bind("payday")} type="number" min="1" max="28" placeholder={ui("1 至 28 日")}/></label>
          <label>{ui("工时制度")}<select {...bind("hours")}>{["标准工时制","综合计算工时工作制","不定时工作制"].map(v=><option key={v} value={v}>{ui(v)}</option>)}</select></label>
        </div>
      </fieldset>
      {problem && <p role="alert">{problem}</p>}
    </div>
    <footer>
      <button type="button" onClick={()=>{onChange(examples(data));setProblem("");}}>{ui("填入示例")}</button>
      <button className="lc-primary" type="submit">{ui("确认并生成草稿")} <Icon name="arrow"/></button>
    </footer>
  </form>;
}

function Preview({data, edit}) {
  const ui = useText();
  const pages = contractPages(data);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  async function save(format) {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await downloadContract(data, format); }
    catch { setError("下载失败，请重试。"); }
    finally { setBusy(false); }
  }
  return <>
    <div className="lc-pages" tabIndex="0" aria-label={ui(kinds[data.kind]+"全文")}>
      {pages.map(({title,subtitle,fields,sections,signatures},i)=><article key={i} className={fields && "lc-cover"}>
        {title && <h3>{title}</h3>}
        {subtitle && <div className="lc-subtitle">{subtitle}</div>}
        {fields && <dl>{fields.map(([label,value],index)=><div key={index}>
          <dt>{label}</dt><dd>{value}</dd>
        </div>)}</dl>}
        {sections?.map(({heading,lines},n)=><section key={n}>
          {heading && <h4>{heading}</h4>}
          {lines.map((line,j)=><p key={j}>{line}</p>)}
        </section>)}
        {signatures && <div className="lc-signatures">
          {signatures.map((column,index)=><div key={index}>
            {column.map((line,j)=><p key={j}>{line}</p>)}
          </div>)}
        </div>}
        <div className="lc-folio">{ui("脱敏演示 · 未签署")}<span>{ui("第")} {i+1} {ui("页　共")} {pages.length} {ui("页")}</span></div>
      </article>)}
    </div>
    {error && <p role="alert">{ui(error)}</p>}
    <footer>
      <button disabled={busy} onClick={edit}><Icon name="back"/>{ui("返回修改")}</button>
      <button disabled={busy} onClick={()=>save("docx")}><Icon name="download"/>{ui("下载 Word")}</button>
      <button disabled={busy} className="lc-primary" onClick={()=>save("pdf")}><Icon name="download"/>{ui("下载 PDF")}</button>
    </footer>
  </>;
}

function ContractDialog({person, close}) {
  const ui = useText();
  const ref = useRef(null);
  const key = kind => [getAccount().id,person.code,person.employee,kind].join("/");
  const readDraft = kind => drafts.get(key(kind)) || {data:initial(person,kind)};
  const [state, setState] = useState(()=>readDraft("employee"));
  const {data, preview, snapshot} = state;
  const title = data.kind === "company" ? "派遣协议" : "劳动合同";
  useLayoutEffect(()=>{
    const dialog=ref.current;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  function update(next) {
    drafts.set(key(next.data.kind),next);
    setState(next);
  }
  function generate(clean) {
    if (snapshot && Object.keys(clean).some(k=>clean[k]!==snapshot[k])) clean.version++;
    update({data:clean,preview:true,snapshot:clean});
  }
  return <dialog ref={ref} className="lc-dialog" aria-labelledby="lc-title"
    onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===ref.current)close();}}>
    <div className="lc-sheet">
      <header>
        <div><span>{ui(person.companyName || person.code+" 公司")}　/　{person.employee}　{ui("·　脱敏演示")}</span>
          <h2 id="lc-title">{ui(preview ? title+"草稿 · V"+data.version : "生成"+title)}</h2>
        </div>
        <div className="lc-kinds" role="group" aria-label={ui("文书类型")}>
          {Object.entries(kinds).map(([kind,label])=><button type="button" key={kind}
            aria-pressed={data.kind===kind} onClick={()=>setState(readDraft(kind))}>{ui(label)}</button>)}
        </div>
        <button aria-label={ui("关闭"+title)} onClick={close}><Icon name="close"/></button>
      </header>
      {preview ? <Preview key={data.kind} data={data} edit={()=>update({...state,preview:false})}/> :
        <ContractForm key={data.kind} data={data} onChange={next=>update({...state,data:next})} onConfirm={generate}/>}
    </div>
  </dialog>;
}

export default function Contract() {
  const [person,setPerson] = useState(null);
  const signedOut = useSignedOut();
  useLayoutEffect(()=>{
    const open = e=>{ if (!signedOut) setPerson(e.detail); };
    const reset = ()=>setPerson(null);
    window.addEventListener("nexus:contract", open);
    window.addEventListener("nexus:account", reset);
    return ()=>{
      window.removeEventListener("nexus:contract", open);
      window.removeEventListener("nexus:account", reset);
    };
  },[signedOut]);

  return person && <ContractDialog person={person} close={()=>setPerson(null)}/>;
}
