import { useLayoutEffect, useRef } from "react";
import { Docs, Office } from "../runtime.js";
import { readFirst } from "../firstPayroll.js";
import { openContract } from "../open-contract.js";
import { useText } from "./Appearance.jsx";
import Icon from "../Icon.jsx";
import "../styles/personnel.css";

// Each customer's payroll document has its own schema. Reference amounts and
// temporary standards must never be shown as the current month's pay.
const overview = {
  A: [1, 2, 6, 10, 14, 3],
  B: [1, 2, 13, 16, 11, 4, 3],
  C: [1, 3, 5, 2, 6],
};

export function personnelSheet(row) {
  if (row.project && overview[row.code]) {
    const sheet = Docs.data(row.code, "salary");
    return {...sheet, visible:overview[row.code]};
  }
  const monthly = row.first?.people;
  const roster = monthly?.length ? monthly : row.roster;
  if (roster?.length) {
    const run = monthly?.length && !row.first.stale && row.first.total != null ? readFirst(row) : null;
    const trial = run?.results && run.at === row.first.at;
    return {
      title:monthly?.length ? "当期员工表" : "基础档案", source:monthly?.length ? row.month : row.name,
      columns:["序号","员工编号","岗位",...(trial ? ["当月应发"] : [])],
      visible:trial ? [1,2,3] : [1,2], amount:trial ? [3] : [],
      rows:roster.map(({id,job},i)=>[i+1,id,job,...(trial ? [run.rows[i]?.id===id ? run.results[i]?.amount : null] : [])])
    };
  }
  if (!Office.projects[row.code]) return null;
  const source = Docs.data(row.code, "salary");
  const width = source.columns[2] === "岗位" ? 3 : 2;
  return {
    title:"基础档案", source:row.name, columns:["序号","员工编号","岗位"].slice(0,width),
    visible:width===3 ? [1,2] : [1], rows:source.rows.map((entry,i)=>[i+1,...entry.slice(1,width)])
  };
}

const amount = new Intl.NumberFormat("zh-CN",{maximumFractionDigits:2});
const heading = field => ({"脱敏编号":"员工编号","预计应发":"当月应发（试算）","G 原表应发":"8 月原表应发"}[field] || field);

export default function Personnel({row,useViewState,focus}) {
  const ui = useText();
  const [q, search] = useViewState("employeeSearch", "");
  const [limit, more] = useViewState("employeeLimit", 20);
  const [employeeId, view] = useViewState("employeeId", new URLSearchParams(location.search).get("contract"));
  const [selected, select] = useViewState("employeeCell", null);
  const table = useRef(null);
  const sheet = personnelSheet(row);
  const record = sheet?.rows.find(r => r[1] === employeeId);
  const start = () => openContract(row.code, record[1], sheet.columns[2]==="岗位" ? record[2] : "", row.name);
  useLayoutEffect(() => {
    const url = new URL(location.href);
    if (!url.searchParams.has("contract")) return;
    url.searchParams.delete("contract");
    history.replaceState(history.state, "", url);
    if (record) start();
  }, []);
  useLayoutEffect(() => {
    if (!focus?.employeeId) return;
    const index = sheet?.rows.findIndex(entry => entry[1]===focus.employeeId) ?? -1;
    if (index<0) return;
    search("");
    view(null);
    more(Math.max(20,index+1));
    select({id:focus.employeeId,field:focus.field});
  }, [focus]);
  useLayoutEffect(() => {
    if (!selected || record) return;
    const active = table.current?.querySelector("tr[data-selected=true]");
    (active?.querySelector("td[data-selected=true]") || active)?.scrollIntoView({block:"nearest",inline:"center"});
  }, [selected,record]);
  if (!sheet) return <section className="co-panel">{ui("暂无本期员工档案。")}</section>;
  const members = sheet.rows.filter(entry => [entry[1],sheet.columns[2]==="岗位" ? entry[2] : ""]
    .some(field=>String(field ?? "").toUpperCase().includes(q.trim().toUpperCase())));
  const display = (entry,col) => {
    const value = entry[col];
    if (value==null || value==="") return "—";
    return sheet.amount?.includes(col) && typeof value==="number" ? amount.format(value) : ui(String(value));
  };
  function choose(entry,column) {
    const field = sheet.columns[column];
    select({id:entry[1],field});
    window.dispatchEvent(new CustomEvent("docs:cell",{detail:{
      code:row.code, key:"people", id:entry[1], row:entry, column, field, value:entry[column], source:sheet.source
    }}));
  }

  if (record) return <>
    <button className="co-link" onClick={() => view(null)}><Icon name="back"/>{ui("员工档案")}</button>
    <section className="co-panel">
      <div className="co-line">
        <h2>{ui(record[1])}{sheet.columns[2]==="岗位" && record[2] && " · " + ui(record[2])}</h2>
        <button className="co-btn primary" onClick={start} aria-haspopup="dialog"><Icon name="list"/>{ui("生成劳动合同")}</button>
      </div>
      <p className="co-meta">{ui(sheet.title)} · {ui(sheet.source)}</p>
      <dl className="co-record">{sheet.columns.map((field,i) =>
        <div key={i}><dt>{ui(heading(field))}</dt><dd><button onClick={()=>choose(record,i)}>{display(record,i)}</button></dd></div>)}</dl>
    </section>
  </>;
  const searchLabel = ui(sheet.columns[2]==="岗位" ? "搜索员工编号或岗位" : "搜索员工编号");
  return <section className="co-panel staff-list">
    <div className="co-line"><h2>{ui("员工档案 ·")} {members.length}</h2>
      <input type="search" aria-label={searchLabel} placeholder={searchLabel} value={q}
        onChange={e=>{search(e.target.value);more(20);}}/>
    </div>
    <div className="staff-scroll" ref={table}>
      <table aria-label={ui(sheet.title)}>
        <thead><tr>{sheet.visible.map(col=><th key={col} scope="col" data-money={!!sheet.amount?.includes(col)}>
          {ui(heading(sheet.columns[col]))}</th>)}<th scope="col">{ui("操作")}</th></tr></thead>
        <tbody>{members.slice(0,limit).map((entry,i)=>
          <tr key={entry[1]+":"+i} data-selected={entry[1]===selected?.id}>
            {sheet.visible.map(col=><td key={col} data-money={!!sheet.amount?.includes(col)}
              data-selected={entry[1]===selected?.id && sheet.columns[col]===selected.field}>
              <button onClick={()=>choose(entry,col)}>{display(entry,col)}</button>
            </td>)}
            <td><button className="co-link" onClick={()=>{choose(entry,1);view(entry[1]);}}>{ui("详情")}<Icon name="arrow"/></button></td>
          </tr>)}</tbody>
      </table>
    </div>
    {!members.length ? <p className="co-note">{ui("未找到匹配的员工。")}</p> : limit < members.length &&
      <button className="co-link" onClick={() => more(limit+20)}>{ui("加载更多")}</button>}
  </section>;
}
