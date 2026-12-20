import {useLayoutEffect, useRef, useState} from "react";
import {Office, IntakeData} from "../runtime.js";
import {planFields} from "./RuleReview.jsx";
import {createCompany, saveSetup, saveRuleDraft, runRuleValidation, useBoard} from "../board.js";
import {ruleItems, validateRulePlan} from "../ruleEngine.js";
import {intakeMessage, prepareCompany, readBundle, setupTemplate} from "./company-intake.js";
import {lead, team, Team, Agent, Message, Activity, DraftActivity, stages} from "./CompanyTeam.jsx";
import {saveIntake} from "./rule-session.js";
import Icon from "../Icon.jsx";

const extensions=".xls,.xlsx,.csv,.tsv,.txt,.md,.docx";
const pause=(duration=950)=>new Promise(resolve=>setTimeout(resolve,duration));
const greetings={
  [lead]:"我负责协调建档。小文核对员工和岗位，小规整理计薪规则，最后由你确认送审。",
  0:"把员工表、岗位工资和薪资制度一起发给我。我会按工号核对人数，再匹配岗位工资。",
  1:"我会根据薪资制度整理计薪方式、适用范围和生效日期。资料里没写的内容，可以在下方补充。",
};

function draftTerms(bundle,note) {
  const {setup,scope,effectiveDate,terms}=prepareCompany(bundle,note);
  const source=setup.attachments.join("、")+(note.trim()?"、对话补充":"");
  // The standard setup template supplies a proposed attendance formula for review.
  const summary=[setupTemplate({...setup,extras:"",payDay:""}),...terms].join("\n");
  return {setup,scope,effectiveDate,summary,source};
}

function applyScope({setup,scope,effectiveDate}) {
  const plan={...planFields(null,{setup}),scope,effectiveDate,checking:true};
  if(!scope || !effectiveDate) throw Error("还需要"+[!scope && "适用范围",!effectiveDate && "生效日期（YYYY-MM-DD）"].filter(Boolean).join("和")+"，请在下方补充。");
  return plan;
}

function checkTerms({summary,source},plan) {
  const draft={...plan,source,summary,expectedAmount:null};
  if (ruleItems(summary,source).some(item=>item.issue)) throw Error("资料包含待确认的条款，请核实并补充明确的版本。");
  const validation=validateRulePlan("new",draft);
  if (!validation.ok) throw Error(validation.checks.find(c=>!c.ok).error);
  return validation;
}

export default function CompanyChat({row,request=""}) {
  const {rows}=useBoard();
  const [text,setText]=useState(()=>{
    if(row || !request) return "";
    const {name,note}=intakeMessage(request);
    return [name,note].filter(Boolean).join("\n");
  });
  const [pending,setPending]=useState(null);
  const knownName=row?.name || pending?.name;
  const {name,note:extra}=intakeMessage(text,knownName);
  const note=[pending?.note,extra].filter(Boolean).join("\n");
  const composer=useRef(null);
  const [files,setFiles]=useState([]);
  const [error,fail]=useState("");
  const [drag,setDrag]=useState(false);
  const [phase,setPhase]=useState("input");
  const [progress,setProgress]=useState([]);
  const [work,setWork]=useState([]);
  const [staffCount,setStaffCount]=useState(0);
  const picker=useRef(null), log=useRef(null), alive=useRef(true), lock=useRef(false);
  const created=useRef(row?.code);
  const original=useRef(row);
  const registeredName=useRef(row?.name);
  const [joined,setJoined]=useState(0);
  const [speaker,setSpeaker]=useState(team[0]);
  const [turns,setTurns]=useState([]);
  const [resting,rest]=useState(false);
  const editing=phase==="input";
  const dispatching=editing && joined<2;
  const transferring=phase==="handoff";
  const busy=["read","handoff","rules"].includes(phase);
  const role=dispatching ? lead : editing ? speaker :
    ["rules","review"].includes(phase) ? team[1] : team[0];
  const state=busy?"working":resting?"idle":"waiting";
  const status=dispatching?"正在安排建档":resting && !busy?"空闲":
    {input:role===0?"等待资料":"与你对话",read:"正在整理资料",handoff:"正在交接资料",
      rules:stages[Math.min(work.length,3)][0],review:"等待确认",sent:"已提交审核"}[phase];
  useLayoutEffect(()=>{
    alive.current=true;
    const timers=[setTimeout(()=>setJoined(n=>Math.max(n,1)),850),setTimeout(()=>setJoined(2),1850)];
    return ()=>{alive.current=false;timers.forEach(clearTimeout);};
  },[]);
  useLayoutEffect(()=>{
    rest(false);
    if(busy || dispatching) return;
    const timer=setTimeout(()=>rest(true),6500);
    return ()=>clearTimeout(timer);
  },[busy,dispatching,phase,role,turns,error]);
  useLayoutEffect(()=>{
    log.current.scrollTop=log.current.scrollHeight;
  },[phase,progress,work,error,turns,joined,pending,files]);
  function choose(id) {
    if(!editing || dispatching || (role===id && !resting)) return;
    setSpeaker(id);
    setTurns(prev=>[...prev,id]);
  }

  function add(list) {
    if(!editing || !list.length) return;
    const copy=new Map(files.map(file=>[file.name,file]));
    for(const file of list) {
      if(!/\.(xlsx?|csv|tsv|txt|md|docx)$/i.test(file.name)) return fail("请选择 Excel、CSV、TSV、Word（DOCX）或文本文件。压缩包请先解压。");
      if(!file.size || file.size>25*1024*1024) return fail(file.name+" 为空或超过 25 MB。");
      copy.set(file.name,file);
    }
    setFiles([...copy.values()]);
    fail("");
  }
  async function example() {
    if (lock.current) return;
    lock.current=true;
    try {
      const response=await fetch("./onboarding-example.xlsx");
      if (!response.ok || !response.headers.get("content-type")?.includes("spreadsheet")) throw Error("无法读取示例，请从新建公司上传测试文件夹选择 Excel。");
      const file=new File([await response.blob()],"云杉设计有限公司-建档资料.xlsx");
      let title="云杉设计有限公司",i=1;
      while(rows.some(r=>r.name===title)) title="云杉设计 "+(++i)+" 公司";
      if(!knownName) setText(current=>current.trim() ? current : title);
      setFiles(current=>current.length ? current : [file]);
      fail("");
    } catch(err) {fail(err.message);}
    finally {lock.current=false;}
  }
  async function start(e) {
    e.preventDefault();
    if(lock.current || !editing) return;
    if(!text.trim() && !files.length) return;
    if(!name || name.length>60) return fail("请告诉我公司全称（1 至 60 个字），可以在下一行补充计薪要求。");
    if(registeredName.current && name!==registeredName.current) return fail("请继续补充「"+registeredName.current+"」的资料。");
    if(!created.current && rows.some(r=>r.name===name)) return fail("该公司已存在，请在客户中心查看。");
    if(!files.length) {
      setJoined(2);
      setSpeaker(team[0]);
      setPending({name,note});
      setText("");
      fail("");
      return;
    }
    lock.current=true;
    fail("");
    setJoined(2);
    setSpeaker(team[0]);
    setProgress([]);
    setStaffCount(0);
    setWork([]);
    setPhase("read");
    let owner=team[0];
    try {
      const [bundle]=await Promise.all([readBundle(files,IntakeData),pause()]);
      if(!alive.current) return;
      setProgress(["已读取 "+bundle.attachments.join("、")]);
      await pause(550);
      if(!alive.current) return;
      const jobs=new Set(bundle.roster.map(r=>r.job).filter(Boolean));
      setStaffCount(bundle.roster.length);
      setProgress(prev=>[...prev,"按工号核对了 "+bundle.roster.length+" 名员工"+(jobs.size?"，共 "+jobs.size+" 个岗位":"")+"。"]);
      await pause(550);
      if(!alive.current) return;
      setProgress(prev=>[...prev,"匹配到 "+bundle.roster.filter(r=>r.base).length+" 名员工的工资标准。"]);
      await pause();
      if(!alive.current) return;
      setPhase("handoff");
      await pause(1650);
      if(!alive.current) return;
      owner=team[1];
      setPhase("rules");
      // Let each completed operation remain readable before the next update.
      const pkg=draftTerms(bundle,note);
      const {setup,summary,source}=pkg;
      await pause(1850);
      if(!alive.current) return;
      setWork(["已按"+setup.period+"整理 "+ruleItems(summary,source).length+" 条薪资规则。"]);
      await pause(1850);
      if(!alive.current) return;
      const plan=applyScope(pkg);
      setWork(prev=>[...prev,plan.scope+"，"+plan.effectiveDate+" 起生效。每月需提供 "+plan.materials.length+" 类资料。"]);
      const checks=checkTerms(pkg,plan);
      await pause(2100);
      if(!alive.current) return;
      setWork(prev=>[...prev,"未发现标记为待定的条款。"+checks.checks.length+" 项试算检查通过。"]);
      const row=original.current;
      const code=created.current ??= await createCompany(name);
      registeredName.current=name;
      const saved=await saveSetup(code,{...setup,version:row?.setup?.revision || 0,expectedDraftAt:row?.ruleDraft?.at,expectedVersion:row?.versions.length||0},setup.period==="月薪"?bundle.roster:[]);
      const origin={version:row?.versions.length || 0,revision:saved.revision,
        draftAt:saved.revision===row?.setup?.revision ? row.ruleDraft?.at : undefined};
      const draft=await saveRuleDraft(code,summary,source,"edit",origin,plan);
      const checked=await runRuleValidation(code,{...origin,draftAt:draft.at});
      saveIntake(code,saved,checked,note);
      if(alive.current) Office.setup(code,1,"resume");
    } catch(err) {
      setStaffCount(0);
      setSpeaker(owner);
      fail(err.message);
      setPhase("input");
    } finally {lock.current=false;}
  }
  return <section className="nc-page">
    <div className="nc-stage">
      <Team {...{joined,role,state,choose,phase,files,staffCount,work}} enabled={editing && !dispatching}/>

      <Agent key={role} role={role} state={state} status={status}/>
    </div>
    <section className="nc-room" aria-label="新建公司对话">
      <div className="nc-head">
        <h1>{row ? "公司建档 · "+row.name : "新建公司"}</h1>
        <button className="nc-back" onClick={Office.getSnapshot().zoomParent === "materials" ? Office.back : Office.clients}><Icon name="back"/>客户中心</button>
      </div>
      <div className="nc-log" ref={log} role="log">
        <Message><p>我来安排建档。小文负责整理资料，小规接手起草薪资规则。</p></Message>
        {joined===2 && <Message role={0}><p>{row?.setup ? "请发送完整资料包。这会更新公司档案并重新起草规则，已发布版本会保留。" : row ? "请把员工表、岗位工资表和薪资制度一起发给我。" : "请把公司全称、员工表、岗位工资表和薪资制度一起发给我。"}</p></Message>}
        {turns.map((id,i)=><Message key={i} role={id}><p>{greetings[id]}</p></Message>)}
        {editing && pending && <>
          <div className="nc-mine"><b>{pending.name}</b>{pending.note && <p>{pending.note}</p>}
            <button className="nc-edit-message" onClick={()=>{
              setText([!row && pending.name,pending.note,text].filter(Boolean).join("\n"));
              setPending(null);
              fail("");
              composer.current.focus();
            }}>重新编辑</button>
          </div>
          <Message role={0}><p>收到，请把资料发给我，我会先核对员工和岗位。</p></Message>
        </>}
        {error && <Message role={dispatching?0:role}><p className="nc-error" role="alert">{error}</p></Message>}
        {!editing && <div className="nc-mine"><b>{name}</b><p>{files.map(f=>f.name).join("、")}</p>{note && <p>{note}</p>}</div>}
        {!editing && <Message role={0}>
          <Activity active={phase==="read"} steps={progress} task={["正在读取资料…","正在核对员工编号…","正在匹配岗位和工资…","正在整理交接资料…"][progress.length]}/>
          {transferring && <p>资料已整理好。</p>}
          {phase!=="read" && !transferring && <p>{progress[1]}</p>}
        </Message>}
        {phase==="rules" && <Message role={1}><DraftActivity active steps={work}/></Message>}
      </div>
      {editing ? <form className="nc-form" data-drag={drag} onSubmit={start}
        onDragOver={e=>{e.preventDefault();setDrag(true);}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget))setDrag(false);}}
        onDrop={e=>{e.preventDefault();setDrag(false);add(e.dataTransfer.files);}}>
        <input hidden multiple ref={picker} type="file" accept={extensions} onChange={e=>{add(e.target.files);e.target.value="";}}/>
        {files.length>0 && <div className="nc-files">{files.map(f=><div key={f.name}>
          <Icon name="list"/><span>{f.name}</span>
          <button type="button" aria-label={"移除 "+f.name} onClick={()=>{setFiles(files.filter(v=>v!==f));fail("");}}><Icon name="close"/></button>
        </div>)}</div>}
        <textarea rows={2} ref={composer} value={text} aria-label="给小文发消息"
          placeholder={knownName?"补充计薪标准、适用范围或生效日期（选填）":"告诉小文公司全称，换行可补充计薪要求"}
          onChange={e=>{setText(e.target.value);fail("");}}
          onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();e.currentTarget.form.requestSubmit();}}}/>
        <div className="nc-tools">
          <button type="button" onClick={()=>picker.current.click()} title="支持 Excel、CSV、TSV、DOCX、TXT、MD，可多选">
            <Icon name="folder"/>{files.length?"添加文件":"选择或拖入资料"}</button>
          {!row && !files.length && <button type="button" onClick={example}>使用示例资料</button>}
          <button className="nc-primary" disabled={!text.trim() && !files.length} aria-label="发送给小文"><Icon name="send"/></button>
        </div>
      </form> : <div className="nc-actions"><span role="status" className="nc-status">{name} · {files.length} 份资料</span></div>}
    </section>
  </section>;
}
