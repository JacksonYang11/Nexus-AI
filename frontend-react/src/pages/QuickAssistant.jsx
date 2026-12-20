import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useText } from "./Appearance.jsx";
import { Office } from "../runtime.js";
import { useAccount } from "../accounts.js";
import { useBoard } from "../board.js";
import { onboardingTeam } from "./company-intake.js";
import { routeChange, requestCompany } from "./rule-request.js";
import Icon from "../Icon.jsx";
import lan from "../portraits/avatar-lan.png";

export function LanAvatar() {
  return <span className="sn-portrait"><img src={lan} alt="" draggable={false}/></span>;
}

export default function QuickAssistant({initial,close}) {
  const ui=useText();
  const {month,rows}=useBoard();
  const sales=useAccount().id==="sales";
  const [code,choose]=useState(initial || "");
  const [text,edit]=useState("");
  const [answer,reply]=useState("");
  const row=rows.find(r=>r.code===code);
  const input=useRef(null);
  const picker=useRef(null);
  useLayoutEffect(()=>{
    input.current.focus({preventScroll:true});
    function escape(e) {
      if(e.key==="Escape" && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        close();
      }
    }
    document.addEventListener("keydown",escape);
    return ()=>document.removeEventListener("keydown",escape);
  },[close]);

  function openRole(role,company=row) {
    if(!company) {
      picker.current.focus();
      return reply("请先选择公司。");
    }
    if(role===1 && !company.setup && !company.versions.length)
      return reply("请先让小文登记这家公司的资料。");
    if(role===0 && Object.hasOwn(Office.projects,company.code))
      return Office.desk(company.code,0);
    Office.setup(company.code,role);
  }
  function send() {
    const q=text.trim();
    if(!q) return;
    if(onboardingTeam(q) && !/不要|取消|不用|不想|别再/.test(q))
      return sales ? Office.setup("new",0,undefined,q) : reply("请由业务员新建公司。");
    if (/^(?:打开|查看|进入)?客户中心$/.test(q)) return Office.clients();
    if (/客户资料|资料视图|文件柜/.test(q) && !/上传|补交|修改|更正/.test(q)) {
      const target=requestCompany(q,row?.code,rows);
      if (target.row) return Office.materials(target.row.code);
      if (/^(?:打开|查看|进入)?(?:客户资料|资料视图|文件柜)$/.test(q)) return Office.materials();
      return reply(target.text);
    }
    const change=routeChange(q,row?.code,rows,"工作台 · 阿岚转达");
    if(change) return reply(change.text);
    const target=requestCompany(q,row?.code,rows);
    if(!target.row) return reply(target.text);
    const company=target.row;
    choose(company.code);
    if(/小文|资料|花名册|员工表/.test(q)) return openRole(0,company);
    if(/小规|规则|条款/.test(q)) return openRole(1,company);
    if(/进度|状态|到哪/.test(q)) {
      edit("");
      return reply(company.name+" · "+(company.status || company.rule));
    }
    reply("请告诉我需要调整的薪资规则，也可以选择专员继续对话。");
  }
  return createPortal(<section className="sn-chat" id="quickAssistant" role="dialog" aria-label={ui("与阿岚对话")}>
    <div className="sn-chat-title">
      <LanAvatar/><strong>{ui("阿岚")}</strong>
      <span>{month}</span>
      <button type="button" aria-label={ui("关闭")} onClick={close}><Icon name="close"/></button>
    </div>
    <select aria-label={ui("选择公司")} ref={picker} value={row?.code || ""}
      onChange={e=>{choose(e.target.value);reply("");input.current.focus();}}>
      <option value="">{ui("选择公司")}</option>
      {rows.map(r=><option key={r.code} value={r.code}>{ui(r.name)}</option>)}
    </select>
    <p role="status">{ui(answer || (row?"这家公司的哪些内容需要调整？":"想改哪家公司的内容？也可以在消息里告诉我公司名。"))}</p>
    <div className="sn-choices">
      {sales && <button onClick={()=>Office.setup()}>{ui("新建公司")}</button>}
      <button onClick={()=>openRole(0)}>{ui("小文 · 资料")}</button>
      <button onClick={()=>openRole(1)}>{ui("小规 · 规则")}</button>
    </div>
    <form onSubmit={e=>{e.preventDefault();send();}}>
      <textarea ref={input} value={text} rows={2} aria-label={ui("与阿岚对话")} placeholder={ui("告诉阿岚要修改的内容")}
        onChange={e=>{edit(e.target.value);reply("");}}
        onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send();}}}/>
      <button disabled={!text.trim()} aria-label={ui("发送给阿岚")}><Icon name="send"/></button>
    </form>
  </section>,document.body);
}
