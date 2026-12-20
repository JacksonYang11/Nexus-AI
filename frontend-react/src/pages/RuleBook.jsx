import {useLayoutEffect, useRef, useState} from "react";
import {useAccount} from "../accounts.js";
import {Docs, Office} from "../runtime.js";
import {ruleItems, selectRuleVersion} from "../ruleEngine.js";
import {useText} from "./Appearance.jsx";
import RuleChat from "./RuleChat.jsx";
import RuleRelay from "./RuleRelay.jsx";
import {RuleRecord, ReviewBrief} from "./RuleReview.jsx";
import "../styles/rule-book.css";

const stamp = time => time && Number.isFinite(+new Date(time))
  ? new Date(time).toLocaleString("zh-CN",{hour12:false}) : "—";

function Table({headers,children}) {
  const ui = useText();
  return <div className="rb-wrap"><table><thead><tr>{headers.map(name=>
    <th key={name}>{ui(name)}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}

function Clauses({code,data,previous,preview}) {
  const ui=useText();
  const summary=data.summary || (Docs.list(code).length ? Docs.data(code,"rules").rows.map(r=>r.join("　")).join("\n") : "");
  const items=data.items || ruleItems(summary,data.source,previous);
  const changes={added:"新增",changed:"修改",removed:"移除"};
  const states={confirmed:"已确认",pending:"待核对",disputed:"有疑问"};
  // Keep the source order intact within each group. Edits stay above the fold.
  const changed=i=>previous && changes[i.kind];
  const ordered=items.map((item,index)=>({item,index})).sort((a,b)=>Number(!!changed(b.item))-Number(!!changed(a.item)));
  return <Table headers={["条款","规则内容","核对结果"]}>
    {ordered.map(({item,index})=><tr key={item.id} data-change={!!changed(item)}>
      <td>{changed(item)?ui(changes[item.kind]):index+1}</td>
      <td>{changed(item) && item.before && <del>{item.before}</del>}
        <span>{item.text || ui("已移除")}</span>
        {item.resolution && <small>{item.resolution}</small>}
      </td>
      <td>{preview && changed(item)?ui("待补充"):data.items ? ui(states[item.status] || "—") : "—"}
        {item.by && <small>{item.by} · {stamp(item.at)}</small>}</td>
    </tr>)}
  </Table>;
}

function Versions({row,onOpen}) {
  const ui=useText();
  const active=selectRuleVersion(row.versions,row.month+"-01",()=>true);
  if(!row.versions.length) return <p>{ui("尚未发布规则")}</p>;
  return <Table headers={["版本","生效日期","适用范围","变更依据","发布人","发布时间"]}>
    {[...row.versions].reverse().map(v=><tr key={v.version}>
      <td><button className="co-link" onClick={()=>onOpen(v.version)}>V{v.version}</button>
        {v===active && <small>{ui("月初适用")}</small>}</td>
      <td>{v.effectiveDate || "—"}</td><td>{v.scope || "—"}</td>
      <td>{v.changeReason || v.source || "—"}</td><td>{v.operator || "—"}</td><td>{stamp(v.at)}</td>
    </tr>)}
  </Table>;
}

function Decisions({data}) {
  const ui=useText();
  const rounds=[...(data.returns || [])];
  if(data.submittedAt && data.stage!=="returned") rounds.push(data);
  if(!rounds.length) return <p>{ui("本版暂无审批记录")}</p>;
  return <Table headers={["提交人","审核经理","处理结果","修订与依据"]}>
    {rounds.reverse().map(r=><tr key={r.submittedAt}>
      <td>{r.submittedBy}<small>{stamp(r.submittedAt)}</small></td>
      <td>{r.reviewer || r.approvedBy || "—"}<small>{stamp(r.reviewer?r.at:r.approvedAt)}</small></td>
      <td>{ui(r.reviewer?"退回修改":r.approvedAt?"已批准":"待审核")}<small>{r.reason}</small></td>
      <td><details><summary>{r.changeReason || r.source || ui("查看送审版")}</summary>
        <p>{r.scope} · {r.effectiveDate}</p><p>{r.summary}</p>
        {r.evidence?.map((e,i)=><small key={i}>{e}</small>)}
      </details></td>
    </tr>)}
  </Table>;
}

const tabs=["条款明细","版本记录","审批记录","整版校验"];
export default function RuleBook({row}) {
  const account=useAccount();
  return <Book key={[account.id,row.code,row.month,Office.getSnapshot().serial].join(":")} row={row} manager={account.id==="manager"}/>;
}

function Book({row,manager}) {
  const ui=useText();
  const {code,versions,ruleDraft:d}=row;
  const latest=versions.at(-1);
  const route=Office.getSnapshot();
  const focus=route.section==="rules" && route.focus;
  const [selected,select]=useState(focus?.version);
  const [tab,view]=useState(0);
  const [editing,edit]=useState(!!(focus?.collaborate || focus?.submittedAt || focus?.draftAt));
  const [preview,setPreview]=useState();
  const [busy,setBusy]=useState(false);
  const book=useRef(null);
  const stale=!!(focus?.submittedAt && d?.stage==="review" && focus.submittedAt!==d.submittedAt);
  const current=versions.find(v=>v.version===selected) || latest;
  const draft=d && !selected;
  const proposed=editing && !selected && preview;
  const data=proposed || (draft?d:current);
  const previous=proposed || draft ? latest : versions[versions.indexOf(current)-1];
  const restore=!d && !manager && current!==latest ? current.version : null;
  const review=d?.stage==="review";
  const canStart=manager?review:!review;
  const action=manager?"审核规则":d?.stage==="returned"?"退回修订":d?"继续核对":latest?"修改规则":"制定规则";
  function open(version) {
    select(version);
    view(0);
  }
  useLayoutEffect(()=>{
    if(editing) window.dispatchEvent(new Event("company:collaborating"));
  },[editing]);
  useLayoutEffect(()=>{
    if(editing && (d || preview)) open(null);
  },[d?.at,preview,editing]);
  useLayoutEffect(()=>{
    book.current.scrollTop=0;
  },[tab,selected,data?.at,proposed]);
  return <div className={editing?"rb-shell rc-split":"rb-shell"}>
    {editing && <RuleChat row={row} compact stale={stale} restore={restore}
      historyOnly={!!(selected && (d || preview))}
      onPreview={setPreview} onBusy={setBusy} onRules={(tab=0)=>{select(null);view(tab);}}/>}
    <section className="co-panel rc-book" ref={book}>
      <div className="co-line">
        <nav className="co-tabs" aria-label={ui("规则版本")}>
          {(d || preview) && <button aria-pressed={!selected} onClick={()=>open(null)}>
            {preview?ui("拟修改"):"V"+(versions.length+1)+" · "+ui(row.rule)}</button>}
          {[...versions].reverse().map(v=><button key={v.version} aria-pressed={!draft && !proposed && current===v}
            onClick={()=>open(v.version)}>V{v.version}{v===latest?" · "+ui("最新"):""}</button>)}
        </nav>
        {editing ? <button className="co-btn" disabled={busy} onClick={()=>{edit(false);setPreview(null);}}>{ui("收起对话")}</button> :
          canStart && <button className="co-btn primary" onClick={()=>{edit(true);open(restore);}}>
            {restore?ui("恢复版本")+" V"+restore:ui(action)}</button>}
      </div>
      {editing && !selected && <RuleRelay row={row}/>}
      {data ? <>
        <nav className="rb-tabs" aria-label={ui("规则详情")}>{tabs.map((name,i)=>
          <button key={name} aria-pressed={tab===i} disabled={!!proposed && i>1} onClick={()=>view(i)}>{ui(name)}</button>)}</nav>
        {tab===0 && <>
          {draft && review && !proposed ? <ReviewBrief row={row}/> :
            <div className="rb-meta">
              <span>{data.source}</span>{data.scope && <span>{data.scope}</span>}
              {data.effectiveDate && <span>{data.effectiveDate} {ui("起生效")}</span>}
              {proposed ? <strong>{ui("待补充 · 未保存")}</strong> :
                <span>{data.author || data.operator}{(data.draftedAt || data.at) ? " · "+stamp(data.draftedAt || data.at):""}</span>}
            </div>}
          {draft && d.stage==="returned" && <p className="rr-opinion">{d.reviewer} · {d.reason}</p>}
          <Clauses code={code} data={data} previous={previous} preview={!!proposed}/>
        </>}
        {tab===1 && <Versions row={row} onOpen={open}/>}
        {tab===2 && <Decisions data={data}/>}
        {tab===3 && (data.items?.length ? <RuleRecord data={data}/> :
          <p>{data.source} · {ui("本版未记录整版校验结果")}</p>)}
      </> : <p>{ui("等待小规起草薪资规则")}</p>}
    </section>
  </div>;
}
