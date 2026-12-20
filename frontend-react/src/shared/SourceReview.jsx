import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Office } from "./office.js";
import { getAccount } from "../accounts.js";
import { RawAData } from "./raw-a-data.js";
import { RawRecognition } from "./raw-recognition.js";
import { conflicts, shifts, recordDecisions, sourceResult } from "./a-source.js";
import "../styles/source-review.css";

const people = [...new Set(conflicts.map(row=>row.id))];
const labels = () => document.documentElement.lang === "en" ? (_,en)=>en : zh=>zh;
const paths = {
  close:"M6 6l12 12M6 18 18 6",
  photo:"M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6M16 8h.5",
  table:"M4 3h16v18H4zM4 9h16M4 15h16M10 9v12",
  next:"M4 12h16m-6-6 6 6-6 6", prev:"M20 12H4m6-6-6 6 6 6",
  expand:"M5 19 19 5M5 5h14v14",
};
function Icon({name}) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;
}
const type = item => [item.raw,item.table].includes("年") ? "leave" :
  [item.raw,item.table].includes("夜") ? "night" : [item.raw,item.table].includes("休") ? "rest" : "day";

function showStage(stage) {
  window.dispatchEvent(new CustomEvent("office:source-stage",{detail:stage}));
}

// The reader temporarily replaces the current step, preserving its filters and draft.
function openReader(options) {
  return RawRecognition.open({...options, host:document.querySelector("[data-source-host]")});
}

function Evidence({item,photo}) {
  const t = labels();
  const rows = photo ? RawAData.proofs[0].rows : RawAData.sheets[0].rows;
  const index = rows.findIndex(row=>row[photo ? 1 : 0] === item.id);
  const start = Math.max(1,Math.min(item.day-2,27));
  const first = Math.min(Math.max(index-1,0),rows.length-3);
  return <section className="as-proof">
    <button onClick={()=>openReader(photo ? {focusCell:item.cell} : {key:"attendance",tableCell:item.cell})}>
      <Icon name={photo?"photo":"table"}/>{photo?t("考勤影像","Image"):t("月度表","Worksheet")}
      <span>{photo?item.position:item.cell}</span><Icon name="expand"/>
    </button>
    <table><thead><tr><th>2026.08</th>{Array.from({length:5},(_,i)=><th key={i}>{start+i}</th>)}</tr></thead>
      <tbody>{rows.slice(first,first+3).map(row=>{
        const id=row[photo ? 1 : 0];
        return <tr key={id}><th>{id}</th>
          {Array.from({length:5},(_,i)=><td key={i} data-here={id===item.id && start+i===item.day}>{row[start+i+(photo?1:4)]}</td>)}</tr>;
      })}</tbody>
    </table>
  </section>;
}

function Review({decisions,setDecisions,readOnly,onConfirm,goBack}) {
  const t = labels();
  const [person,selectPerson] = useState("");
  const [group,selectGroup] = useState("");
  const [method,selectMethod] = useState("table");
  const [manual,chooseMark] = useState("日");
  const [reason,setReason] = useState("");
  const [many,toggleMany] = useState(false);
  const [cell,selectCell] = useState(()=>conflicts.find(c=>!decisions.some(d=>d.cell===c.cell))?.cell);
  const groups = {leave:t("年休","Annual leave"),night:t("夜班","Nights"),rest:t("休息日","Rest days"),day:t("日 / 白","Day codes")};
  const filtered = conflicts.filter(c=>(!person || person===c.id) && (!group || type(c)===group));
  const done = new Map(decisions.map(d=>[d.cell,d]));
  const pending = filtered.filter(c=>!done.has(c.cell));
  const item = filtered.find(c=>c.cell===cell) || pending[0] || filtered[0];
  const index = filtered.indexOf(item);
  const saved = done.get(item?.cell);
  const active = useRef();
  useEffect(()=>{
    active.current?.scrollIntoView({block:"nearest",inline:"nearest"});
    if (saved) {
      selectMethod(saved.method);
      chooseMark(saved.mark);
      setReason(saved.reason);
    }
  },[item,saved]);
  const reviewed = done.size===conflicts.length;
  const modified = saved && (saved.method!==method || saved.reason!==reason || (method==="manual" && saved.mark!==manual));
  const marks = {raw:t("采用原图","Image"),table:t("采用月度表","Worksheet"),manual:t("手动修正","Manual")};
  const choose = cell=>{
    selectCell(cell);toggleMany(false);
    const decision = done.get(cell);
    setReason(decision?.reason || "");selectMethod(decision?.method || "table");
  };
  const defaults = {raw:t("已核对原始考勤影像","Verified against source image"),table:t("已核对当月考勤表","Verified against the monthly worksheet"),manual:""};
  function save(){
    const next = recordDecisions(decisions,many?pending:[item],method,manual,reason.trim() || defaults[method],getAccount().name);
    setDecisions(next);
    const rest=conflicts.filter(c=>!next.some(d=>d.cell===c.cell));
    const target=pending.find(c=>c!==item);
    if (!many && target) choose(target.cell);
    else if (rest.length) {selectPerson("");selectGroup("");choose(rest[0].cell);}
    else choose(item.cell);
  }
  return <>
    <div className="as-filter">
      <select aria-label={t("按员工筛选","Employee")} value={person} onChange={e=>{selectPerson(e.target.value);choose(null);}}>
        <option value="">{t("全部员工","Employees")}</option>{people.map(id=><option key={id}>{id}</option>)}
      </select>
      <select aria-label={t("按差异筛选","Difference")} value={group} onChange={e=>{selectGroup(e.target.value);choose(null);}}>
        <option value="">{t("全部差异","Differences")}</option>{Object.entries(groups).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select>
      <span>{t("已核实","Reviewed")} <b>{done.size}</b> / {conflicts.length}</span>
      <button onClick={()=>openReader({results:true})}>{t("查看全部凭证","All records")}<Icon name="expand"/></button>
    </div>
    <div className="as-split">
      <aside>
        {filtered.map(c=><button key={c.cell} aria-pressed={c===item} ref={c===item?active:null} onClick={()=>choose(c.cell)}>
          <span>{c.id}<small>08 / {String(c.day).padStart(2,"0")}</small></span>
          <span>{c.raw} → {c.table}</span><strong>{done.has(c.cell)?"✓":"·"}</strong>
        </button>)}
      </aside>
      {item ? <section className="as-editor">
        <div className="as-step"><strong>{item.id}　08 / {String(item.day).padStart(2,"0")}</strong>
          <button disabled={!index} aria-label={t("上一处","Previous")} onClick={()=>choose(filtered[index-1].cell)}><Icon name="prev"/></button>
          <span>{index+1} / {filtered.length}</span>
          <button disabled={index===filtered.length-1} aria-label={t("下一处","Next")} onClick={()=>choose(filtered[index+1].cell)}><Icon name="next"/></button>
        </div>
        <div className="as-evidence"><Evidence item={item} photo/><Evidence item={item}/></div>
        {saved && <div className="as-taken">
          <strong>{marks[saved.method]} · {saved.mark}</strong>　{saved.reason}　{saved.by}　{new Date(saved.at).toLocaleString()}
        </div>}
        {!readOnly && <>
          <div className="as-method">{Object.entries(marks).map(([key,label])=>
            <button key={key} aria-pressed={key===method} onClick={()=>{if(key!==method)setReason("");selectMethod(key);if(key==="manual")toggleMany(false);}}>
              {label}{key!=="manual" && !many && <b>{item[key]}</b>}
            </button>)}
          {method==="manual" && <select value={manual} aria-label={t("手动班次","Shift")} onChange={e=>chooseMark(e.target.value)}>{shifts.map(mark=><option key={mark}>{mark}</option>)}</select>}</div>
          <input aria-label={t("核对依据","Reason")} maxLength={150} value={reason} onChange={e=>setReason(e.target.value)} placeholder={defaults[method] || t("填写修正原因","Enter the reason")}/>
          {method!=="manual" && !saved && pending.length>1 && <label>
            <input type="checkbox" checked={many} onChange={e=>toggleMany(e.target.checked)}/>
            {t("应用到筛选范围内未核实的","Apply to pending items in this filter")} {pending.length} {t("处","")}
          </label>}
        </>}
      </section> : <div className="as-empty">{t("此员工没有该类差异","No matching differences")}</div>}
    </div>
    <footer><button onClick={goBack}>{readOnly?t("关闭","Close"):t("返回资料来源","Back to sources")}</button>
      {!readOnly && <>
        {item && <button className={reviewed?"":"as-primary"} disabled={(method==="manual" && !reason.trim()) || (saved && !modified)} onClick={save}>
          {many ? t("确认所选","Confirm group")+" · "+pending.length : saved ? t("更新此处","Update") : t("确认并继续","Confirm and continue")}
        </button>}
        <button disabled={!reviewed || !!modified} className={reviewed?"as-primary":""} onClick={onConfirm}>{t("交给小文整理","Send to Wen")}<Icon name="next"/></button>
      </>}
    </footer>
  </>;
}

function SourcePanel({draft,review,finish,saveDraft}) {
  const t = labels();
  const [compare,setCompare] = useState((review || draft)?.mode==="images");
  const [decisions,setDecisions] = useState(review?.decisions || draft?.decisions || []);
  useLayoutEffect(()=>{
    saveDraft(compare || decisions.length ? {mode:"images",decisions}:null);
  },[compare,decisions,saveDraft]);
  useEffect(()=>{
    if (!review) showStage(compare ? "compare" : "choose");
  },[compare,review]);
  function scan() {
    if (decisions.length) return setCompare(true);
    openReader({
      onScan:()=>showStage("scan"),
      onComplete:()=>showStage("compare"),
      onScanned:()=>setCompare(true),
      onClose:()=>showStage("choose"),
    });
  }
  const close=()=>finish(false);
  const confirm=mode=>finish(true,sourceResult(mode,decisions,getAccount().name));
  return <section className="as-review" data-compare={compare} aria-labelledby="as-title">
    <header>
      <div><small>{t("小文 · A 公司","Wen · A Company")}　2026.08</small>
      <h2 id="as-title">{compare?t("核对考勤差异","Attendance review"):review?t("已采用整理后资料","Prepared records"):t("本月用哪套资料？","Which records should I use?")}</h2></div>
      <button aria-label={t("关闭","Close")} onClick={close}><Icon name="close"/></button>
    </header>
    {compare ? <Review decisions={decisions} setDecisions={setDecisions} readOnly={!!review} goBack={()=>review?close():setCompare(false)} onConfirm={()=>confirm("images")}/> :
      review ? <section className="as-history"><p>{review.by}　{new Date(review.at).toLocaleString()}</p>
        {RawAData.sheets.map(s=><button key={s.key} onClick={()=>openReader({key:s.key})}>{s.source}<Icon name="expand"/></button>)}
      </section> :
      <div className="as-choices">
        <button onClick={()=>confirm("tables")}><Icon name="table"/><strong>{t("整理后资料","Prepared files")}</strong>
          <span>{t("员工名册 · 4 张月度表","Roster · 4 worksheets")}</span><b>{t("开始整理","Start")}<Icon name="next"/></b></button>
        <button onClick={scan}>
          <Icon name="photo"/><strong>{t("原始资料","Original records")}</strong>
          <span>{t("6 张影像 · 4 张月度表","6 images · 4 worksheets")}</span><b>{decisions.length?t("继续核对","Continue"):t("先识别影像","Scan images")}<Icon name="next"/></b></button>
      </div>}
  </section>;
}

export function showSource(props) {
  if (document.querySelector("[data-source-host]")) return props.onCancel?.(props.draft);
  const host=document.createElement("div");
  host.dataset.sourceHost="";
  // Keep the reader in the same workspace as the conversation. A stand-alone
  // archive preview can use one dialog, shared by all steps of the reader.
  const pane=Office.getSnapshot().code==="A" && document.querySelector("#evidence");
  const modal=pane ? null : document.createElement("dialog");
  if (modal) {
    modal.className="as-modal";
    modal.setAttribute("aria-label",labels()("核对原始资料","Review records"));
    document.body.append(modal);
  }
  (pane || modal).append(host);
  const root=createRoot(host);
  let draft=props.draft;
  const saveDraft=value=>{draft=value;};
  let disposed=false;
  const cancel=()=>finish(false);
  const unsubscribe=Office.subscribe(cancel);
  // Company tabs may unmount the host without routing.
  const detached=new MutationObserver(()=>{if (!host.isConnected) cancel();});
  for (let node=pane?.parentElement;node;node=node.parentElement) detached.observe(node,{childList:true});
  const events=new AbortController();
  const listen=(el,name,fn)=>el.addEventListener(name,fn,{signal:events.signal});
  listen(window,"nexus:account",cancel);
  listen(window,"office:period",cancel);
  listen(host,"click",e=>e.stopPropagation());
  listen(host,"keydown",e=>{
    if (e.key==="Escape" && !e.defaultPrevented) {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    }
  });
  if (modal) {
    listen(modal,"cancel",cancel);
    modal.showModal();
  }
  function finish(confirmed,value=draft) {
    if (disposed) return;
    disposed=true;
    unsubscribe();
    detached.disconnect();
    events.abort();
    if (host.querySelector("#intakeOriginal")) RawRecognition.close();
    root.unmount();
    host.remove();
    modal?.close();
    modal?.remove();
    if (!props.review) {
      showStage("closed");
      (confirmed ? props.onConfirm : props.onCancel)?.(value);
    }
  }
  root.render(<SourcePanel {...props} saveDraft={saveDraft} finish={finish}/>);
  if (pane) {
    host.tabIndex=-1;
    host.focus({preventScroll:true});
    pane.scrollIntoView({block:"nearest"});
  }
}
