import { monthlyView, employeeQuestion, correctionProposal } from "../monthly-intent.js";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useText } from "./Appearance.jsx";
import { Docs, Office, ProjectFlow } from "../runtime.js";
import { explainCell } from "./assistant-cell.js";
import { useAccount } from "../accounts.js";
import { useBoard } from "../board.js";
import { onboardingTeam } from "./company-intake.js";
import { routeChange, requestCompany } from "./rule-request.js";
import Icon from "../Icon.jsx";
import lan from "../portraits/avatar-lan.png";

export function LanAvatar() {
  return <span className="sn-portrait"><img src={lan} alt="" draggable={false}/></span>;
}

export default function QuickAssistant({initial,close,host,cell,selectCell}) {
  const ui=useText();
  const {month,rows}=useBoard();
  const sales=useAccount().id==="sales";
  const [code,choose]=useState(initial || "");
  const [text,edit]=useState("");
  const [turns,setTurns]=useState([]);
  const log=useRef(null);
  const inline=host?.id==="companyAssistantHost";
  const selected=cell?.code===code && cell?.month===month ? cell : null;
  const row=rows.find(r=>r.code===code);
  const input=useRef(null);
  const picker=useRef(null);
  useLayoutEffect(()=>{
    input.current?.focus({preventScroll:true});
    if (host) host.scrollIntoView({block:"nearest"});
    function escape(e) {
      if(e.key==="Escape" && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        close();
      }
    }
    document.addEventListener("keydown",escape);
    return ()=>document.removeEventListener("keydown",escape);
  },[close,host]);
  useLayoutEffect(()=>{ if (initial) choose(initial); },[initial]);
  useLayoutEffect(()=>{
    if (log.current) log.current.scrollTop=log.current.scrollHeight;
  },[turns,host]);
  useLayoutEffect(()=>{
    function reviewed({detail}) {
      if (code==="A" && month===detail.period) {
        setTurns(history=>[...history,{code,month,text:detail.result}]);
      }
    }
    window.addEventListener("a:reviewed",reviewed);
    return ()=>window.removeEventListener("a:reviewed",reviewed);
  },[code,month]);
  function reply(message, question="", target={}) {
    setTurns(history=>[...history.slice(-39),{code:target.code || code, month:target.period || month,
      question,...(typeof message==="string" ? {text:message} : message)}]);
  }

  function show(view) {
    const {code:next,section="payroll",period}=view;
    choose(next);
    selectCell(view.employeeId ? {code:next,month:period || month,id:view.employeeId,key:view.key,field:view.field,rowIndex:view.rowIndex} : null);
    if (inline && next===initial && (!period || period===month)) {
      window.dispatchEvent(new CustomEvent("company:sheet",{detail:view}));
    } else {
      if (period) Office.changePeriod(period);
      Office.company(next,section,view);
    }
  }

  function openRole(role,company=row) {
    if(!company) {
      picker.current.focus();
      return reply("请先选择公司。");
    }
    if(role===1 && host?.parentElement?.querySelector(".rc-compact") && company.code===initial) return close();
    if(role===1 && !company.setup && !company.versions.length)
      return reply("请先让小文登记这家公司的资料。");
    if(role===0 && Object.hasOwn(Office.projects,company.code))
      return Office.desk(company.code,0);
    if (role===1 && Office.page==="company") {
      close();
      return Office.company(company.code,"rules",{collaborate:true});
    }
    Office.setup(company.code,role);
  }
  function send(q=text.trim()) {
    if(!q) return;
    edit("");
    const answer=(message,target)=>reply(message,q,target);
    if(onboardingTeam(q) && !/不要|取消|不用|不想|别再/.test(q))
      return sales ? Office.setup("new",0,undefined,q) : answer("请由业务员新建公司。");
    if (/^(?:打开|查看|进入)?客户中心$/.test(q)) return Office.clients();
    if (/客户资料|资料视图|文件柜/.test(q) && !/上传|补交|修改|更正/.test(q)) {
      const target=requestCompany(q,row?.code,rows);
      if (target.row) return Office.materials(target.row.code);
      if (/^(?:打开|查看|进入)?(?:客户资料|资料视图|文件柜)$/.test(q)) return Office.materials();
      return answer(target.text);
    }
    const request=Office.intent(q);
    const correction=correctionProposal(q,row,selected);
    if (correction) {
      if (!sales) return answer("请由业务员提出更正，您可以核对更正结果。");
      if (correction.text) return answer(correction.text);
      return answer(ProjectFlow.replyA("A",correction.instruction) || "请核对更正字段和数值。");
    }
    const change=routeChange(q,row?.code,rows,"工作台 · 阿岚转达");
    if (change) {
      if(change.sent) return close();
      return answer(change.text);
    }
    const employee=employeeQuestion(q,row?.code,rows,selected);
    const view=employee || monthlyView(q,row?.code,rows);
    if(view) {
      if(view.text) return answer(view.text);
      const company=rows.find(item=>item.code===view.code);
      const period=view.period || month;
      if (view.key && view.key!=="people" && !company.project && (!view.period || !Office.projects[view.code]))
        return answer("这家公司当月没有这份资料，请核对工资所属月。");
      if (employee) {
        if (view.period && period!==month && view.key==="people" && !company.project)
          return answer("请先切换到该工资所属月，再查询当期人员。");
        const response=explainCell({...view,month:period},company,selected);
        if (!response.cell) return answer(response.text);
        show(response.focus);
        selectCell(response.cell);
        return answer({text:response.text,basis:response.basis,link:response.link},view);
      }
      const doc=view.key && Docs.list(view.code).find(d=>d.key===view.key);
      if (view.key && !doc) return answer("这家公司的资料中没有这张表，请核对文件名称。");
      const title=doc?.title || {rules:"规则与标准",people:"员工档案",templates:"输出模板",history:"交接记录",payroll:"当期算薪"}[view.section];
      if (selected && period===month && view.code===code && (view.section==="people" ||
          (doc && Docs.data(code,view.key).rows.some(entry=>entry[1]===selected.id))))
        view.employeeId=selected.id;
      show(view);
      return answer("已打开"+company.name+" "+period+" 的"+title+"。",view);
    }
    const target=requestCompany(q,row?.code,rows);
    if(!target.row) return answer(target.text);
    const company=target.row;
    if(request.payroll && !/批量|三家|名下|所有公司|全部公司/.test(q)) {
      if(!sales) return answer("请由业务员安排核算。");
      const period=request.period || month;
      if (!company.project && !company.first && !company.configured)
        return answer("请先完成公司资料和规则发布，再安排算薪。");
      if (Office.projects[company.code] && period!=="2026-08" && !(company.code==="A" && period==="2026-09"))
        return answer("这个月份没有可核算的资料，请核对工资所属月。");
      const task={code:company.code,month:period,start:true,collaborate:true};
      if (inline && company.code===initial && period===month)
        window.dispatchEvent(new CustomEvent("company:collaborate",{detail:task}));
      else {
        close();
        Office.changePeriod(period);
        Office.company(company.code,"payroll",task);
      }
      return;
    }
    if(/小文|资料|花名册|员工表/.test(q)) return openRole(0,company);
    if(/小规|规则|条款/.test(q)) return openRole(1,company);
    if(/进度|状态|到哪/.test(q)) {
      return answer(company.name+" · "+(company.status || company.rule));
    }
    answer("可以说“打开考勤表”，或告诉我需要调整的薪资规则。");
  }
  return createPortal(<section className="sn-chat" id="quickAssistant" role={host?"region":"dialog"} aria-label={ui("与阿岚对话")}>
    <div className="sn-chat-title">
      <LanAvatar/><strong>{ui("阿岚")}</strong>
      <span>{month}</span>
      <button type="button" aria-label={ui("关闭")} onClick={close}><Icon name="close"/></button>
    </div>
    <select aria-label={ui("选择公司")} ref={picker} value={row?.code || ""}
      onChange={e=>{
        if(inline) show({code:e.target.value});
        else choose(e.target.value);
        input.current?.focus();
      }}>
      {!inline && <option value="">{ui("选择公司")}</option>}
      {rows.map(r=><option key={r.code} value={r.code}>{ui(r.name)}</option>)}
    </select>
    <div className="sn-log" role="log" ref={log}>
      {!turns.some(item=>item.code===code && item.month===month) &&
        <p>{ui(row?"要查看这家公司的哪张表，或安排算薪？":"想查看哪家公司？可以直接告诉我公司名。")}</p>}
      {turns.map((item,i)=>item.code===code && item.month===month && <div key={i}>
        {item.question && <p className="sn-question">{item.question}</p>}
        <p>{ui(item.text)}</p>
        {item.basis && <small>{ui(item.basis)}</small>}
        {item.link && <button className="sn-source" onClick={()=>show(item.link)}>{ui("查看依据")} <Icon name="arrow"/></button>}
      </div>)}
    </div>
    {selected && <div className="sn-cell">
      <span>{ui([selected.id,selected.field].filter(Boolean).join(" · "))}</span>
      <button aria-label={ui("取消选择")} onClick={()=>selectCell(null)}><Icon name="close"/></button>
    </div>}
    <div className="sn-choices">
      {sales && <button onClick={()=>Office.setup()}>{ui("新建公司")}</button>}
      <button onClick={()=>openRole(0)}>{ui("小文 · 资料")}</button>
      <button onClick={()=>openRole(1)}>{ui("小规 · 规则")}</button>
    </div>
    <form onSubmit={e=>{e.preventDefault();send();}}>
      <textarea ref={input} value={text} rows={2} aria-label={ui("与阿岚对话")} placeholder={ui("查看表单或交代任务")}
        onChange={e=>edit(e.target.value)}
        onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send();}}}/>
      <button disabled={!text.trim()} aria-label={ui("发送给阿岚")}><Icon name="send"/></button>
    </form>
  </section>,host || document.body);
}
