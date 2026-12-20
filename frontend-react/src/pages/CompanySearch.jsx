import { useState } from "react";
import { useText } from "./Appearance.jsx";
import { Office } from "../runtime.js";
import Icon from "../Icon.jsx";

export default function CompanySearch({rows}) {
  const ui=useText();
  const [open,toggle]=useState(false);
  const [text,search]=useState("");
  const normalized=value=>value.replace(/\s/g,"").toLowerCase();
  const matches=rows.filter(row=>normalized(row.name+row.code).includes(normalized(text)));
  function inspect(row) {
    toggle(false);
    Office.company(row.code,row.ruleDraft?"rules":"payroll");
  }
  return <div className="office-search" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))toggle(false)}}
    onKeyDown={e=>{if(e.key==="Escape"){search("");toggle(false)}}}>
    <label>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
      <input type="search" aria-label={ui("检索公司")} placeholder={ui("检索公司")} value={text} autoComplete="off"
        onChange={e=>{search(e.target.value);toggle(true)}} onFocus={()=>toggle(true)} onClick={()=>toggle(true)}
        onKeyDown={e=>{if(e.key==="Enter"&&!e.nativeEvent.isComposing&&matches.length)inspect(matches[0])}}/>
    </label>
    {open && <div className="office-results">
      {!matches.length&&<p>{ui("没有匹配的公司")}</p>}
      {matches.map(row=><button key={row.code} onClick={()=>inspect(row)}>
        <span>{ui(row.name)}<small>{ui(row.rule)}</small></span>
        <span>{ui(row.status)}<small>{ui(row.owner||"")}</small></span>
        <Icon name="arrow"/>
      </button>)}
    </div>}
  </div>
}
