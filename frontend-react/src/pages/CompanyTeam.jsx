import {useLayoutEffect, useRef} from "react";
import {deskActors, roles, secretary, reduced} from "../runtime.js";
import {portraitTrails} from "../shared/chat-zoom.js";
import {usePortrait} from "./Workspace.jsx";
import {onboardingTeam} from "./company-intake.js";
import {useAccount} from "../accounts.js";
import Icon from "../Icon.jsx";
import lan from "../portraits/avatar-lan.png";
import wen from "../portraits/avatar-wen.png";
import gui from "../portraits/avatar-gui.png";
import "../styles/company-chat.css";

const lead=4;
const actors={0:roles[0],1:roles[1],[lead]:secretary};
const avatars={0:wen,1:gui,[lead]:lan};
const team=onboardingTeam("新建公司");


const states={waiting:"对话中",working:"工作中",idle:"空闲"};
function Signal({path,active,packet=false}) {
  return <g className={active?"nc-lit":""}>
    <path d={path} fill="none" vectorEffect="non-scaling-stroke"/>
    {active && !reduced.matches && <g className="nc-pulse">
      {packet ? <><rect x="-7" y="-9" width="14" height="18" rx="2"/><path d="M-4 -4h8M-4 0h8M-4 4h5" stroke="var(--nx-bg)"/></> : <circle r="3.2"/>}
      <animateMotion path={path} dur={packet?"1.5s":"1.35s"} repeatCount={packet?"1":"indefinite"} fill="freeze"/>
    </g>}
  </g>;
}

function Team({joined,role,state,choose,enabled,phase,files,staffCount,work,draft,ruleLabel,materialsLabel}) {
  const account=useAccount();
  const transfer=phase==="handoff";
  const sent=phase==="sent";
  const labels=[
    materialsLabel || (staffCount?staffCount+" 人 · "+files.length+" 份资料":files.length?files.length+" 份资料":"等待资料"),
    ruleLabel || (draft?(draft.items?.length||0)+" 条 · "+(sent?"已送审":"待确认"):phase==="rules"?stages[Math.min(work.length,3)][0]:transfer?"接收资料":"等待交接")
  ];
  return <div className="nc-team" role="group" aria-label="任务流转">
    <div className="nc-owner"><Icon name="person"/>{account.name}</div>
    <button type="button" className="nc-lead" onClick={()=>choose(lead)} disabled={!enabled} aria-pressed={role===lead}>
      <img src={lan} alt=""/>阿岚<small>总秘书</small>
    </button>
    <svg key={transfer?"transfer":sent?"sent":"dispatch"} className="nc-lines" viewBox="0 0 480 160" preserveAspectRatio="none" aria-hidden="true">
      <Signal path={sent?"M168 23H115":"M115 23H168"} active={role===lead || phase==="review"}/>
      {joined>=1 && <Signal path="M240 46 C240 69 86 62 86 92" active={!transfer && (role===0 || joined===1)}/>}
      {joined>=2 && <Signal path={sent?"M394 92 C394 62 240 69 240 46":"M240 46 C240 69 394 62 394 92"} active={role===1 || sent}/>}
      {joined>=2 && <Signal path="M173 126 H307" active={transfer} packet/>}
    </svg>
    {team.slice(0,joined).map(id=>{
      const current=id===role;
      return <button key={id} type="button" className="nc-worker" data-id={id} aria-pressed={current}
        disabled={!enabled} onClick={()=>choose(id)}>
        <span className="nc-avatar"><img src={avatars[id]} alt=""/></span>
        <span><b>{actors[id][1]}</b><small>{current?states[state]:"空闲"}</small>
          <span>{labels[id]}</span></span>
      </button>;
    })}
    {transfer && <span className="nc-inflight" role="status">交接资料</span>}
  </div>;
}

function Agent({role, state, status}) {
  const portrait=usePortrait(role,state,true);
  const profile=useRef(null);
  useLayoutEffect(()=>{
    const actor=deskActors.get(role);
    // The incoming specialist starts the assigned work immediately.
    if(state==="working") actor.until=0;
    return portraitTrails(profile.current,actor);
  },[role]);
  return <aside ref={profile} className="nc-agent" data-pose={state}>
    <div className="lan-face" {...portrait}/>
    <div className="lan-info"><h2>{actors[role][1]} <small>{actors[role][2]}</small></h2>
      <span className="nc-status">{status}</span>
    </div>
  </aside>;
}

function Message({role=lead,children}) {
  return <div className="nc-message">
    <img alt="" src={avatars[role]}/>
    <div><b>{actors[role][1]}</b>{children}</div>
  </div>;
}

const stages=[
  ["起草条款","读取薪资制度，整理工资标准、出勤折算和发薪安排"],
  ["适用与资料","核实生效日期与适用人员，列出每月需要的资料"],
  ["整版核对","逐条检查待确认事项，试算出勤折算公式"],
  ["审核发布","汇总草案和核对结果，准备交给你确认"],
];

function Thinking({children}) {
  return <span className="nc-thinking">{children}<i/><i/><i/></span>;
}

function DraftActivity({steps,active,sent}) {
  const index=Math.min(steps.length,3);
  const timeline=<ol className="nc-timeline">
    {stages.map(([title,task],i)=>{
      if(i>index) return null;
      const running=active && i===index;
      return <li key={title} data-running={running}>
        <b>{title}</b>
        {running ? <p key={task}>{task}</p> :
          <p>{i===3 && sent?"已送审，等待经理审核。":steps[i]}</p>}
      </li>;
    })}
  </ol>;
  return active ? <div className="nc-processing">
    <Thinking>小规正在思考</Thinking><small>{index+1} / 4</small>{timeline}
  </div> : <details className="nc-activity"><summary>查看拟定过程 · 4 个环节</summary>{timeline}</details>;
}

function Activity({active,steps,task}) {
  return <details className="nc-activity" key={active?"live":"done"} open={active}>
    <summary>{active ? <Thinking>{task.replace(/…$/,"")}</Thinking> : "查看处理记录 · "+steps.length+" 步"}</summary>
    <ol>{steps.map((step,i)=><li key={i}>{step}</li>)}</ol>
  </details>;
}


export {lead, team, actors, Team, Agent, Message, Activity, Thinking, DraftActivity, stages};
