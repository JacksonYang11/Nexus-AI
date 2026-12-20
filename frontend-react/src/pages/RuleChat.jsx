import {useLayoutEffect,useRef,useState} from "react";
import {Office,Docs} from "../runtime.js";
import {useBoard} from "../board.js";
import {monthlyView,openMonthlyView} from "../monthly-intent.js";
import {useAccount} from "../accounts.js";
import {dataset} from "../localData.js";
import {Team,Agent,Message,Activity,DraftActivity,lead} from "./CompanyTeam.jsx";
import {planFields} from "./RuleReview.jsx";
import {demoResolution} from "./deskPrompts.js";
import {consumeRuleRequest} from "./rule-request.js";
import {approveText,submitText,unresolved,readOrder} from "./rule-agent.js";
import {handleRuleTurn} from "./rule-actions.js";
import {readThread,saveThread,threadKey,transferComposer,takeComposer} from "./rule-session.js";
import Icon from "../Icon.jsx";
import "../styles/rule-chat.css";

function Result({row}) {
  const d=row.ruleDraft;
  const previous=row.versions.at(-1);
  const changes=d.items?.filter(i=>i.kind!=="unchanged")||[];
  const full=<ol>{d.summary.split("\n").map((line,i)=><li key={i}>{line}</li>)}</ol>;
  return <div className="nc-result">
    <strong>V{row.versions.length+1} · {d.stage==="review"?"送审版本":d.stage==="returned"?"退回版本":"薪资规则草案"}</strong>
    <p>{d.scope}　{d.effectiveDate} 起生效</p>
    {previous ? <>
      {changes.map(i=><div key={i.id} className="rc-pair">
        {i.before && <del>{i.before}</del>}<span>{i.text||"已移除"}</span>
      </div>)}
      <details><summary>查看整版条款 · 与 V{previous.version} 对比</summary>{full}</details>
    </> : full}
    <details><summary>每月所需资料与试算依据</summary>
      {d.materials?.map((v,i)=><p key={i}>{v}</p>)}
      <small>来源　{d.source}</small>
      {d.evidence?.map((v,i)=><small key={i}>{v}</small>)}
      {d.validation?.checks.map((c,i)=><small key={i}>{c.label}　{c.expression} {c.actual!=null?"＝ "+c.actual+" 元":""}　{c.ok?"通过":c.error}</small>)}
      {d.items?.filter(i=>i.resolution).map(i=><small key={i.id}>已核实　{i.resolution}</small>)}
    </details>
    {d.validation?.checks.filter(c=>!c.ok).map((c,i)=><p className="rc-issue" key={i}>{c.error}</p>)}
  </div>;
}

export default function RuleChat({row,compact=false,profile=false,onReplace,restore,stale=false,historyOnly=false,onPreview,onBusy,onRules}) {
  const {rows}=useBoard();
  const account=useAccount(), manager=account.id==="manager";
  const {code,name,setup,ruleDraft:d,versions}=row;
  const latest=versions.at(-1);
  const id=threadKey(row);
  const [thread,update]=useState(()=>readThread(id));
  const receipt=useRef(d?.submittedAt);
  const [fromVersion,setFromVersion]=useState(null);
  const restoreVersion=compact?restore:(!d && fromVersion!==latest?.version ? fromVersion:null);
  const [text,edit]=useState(()=>thread.composer?.at===d?.at && thread.composer?.month===row.month ? thread.composer.text:"");
  const [file,attach]=useState(null);
  const [live,setLive]=useState(null);
  const [resting,rest]=useState(false);
  const [finished,finish]=useState(false);
  const [speaker,speak]=useState(profile?0:1);
  const log=useRef(null),composer=useRef(null),picker=useRef(null),alive=useRef(true),lock=useRef(false);
  const sent=d?.stage==="review",returned=d?.stage==="returned";
  const issues=unresolved(d),issue=issues[0];
  const pending=thread.pending?.at===d?.at ? thread.pending : null;
  const suggestion=issue && demoResolution(code,issue);
  const busy=!!live;
  const canEdit=!manager&&!sent&&!stale;
  useLayoutEffect(()=>{onPreview?.(pending?.preview);},[pending,onPreview]);
  useLayoutEffect(()=>{onBusy?.(busy);},[busy,onBusy]);
  // Restore an unsent message only for its own account, edition, period and draft.
  const inputRef=useRef(null);
  useLayoutEffect(()=>{
    inputRef.current={id,text,month:row.month,at:d?.at};
  },[id,text,row.month,d?.at]);
  useLayoutEffect(()=>()=>{
    const current=inputRef.current;
    const saved=readThread(current.id);
    saveThread(current.id,{...saved,composer:current.text ? current:undefined});
  },[]);
  useLayoutEffect(()=>{
    if(receipt.current!==d?.submittedAt) {
      receipt.current=d?.submittedAt;
      edit("");attach(null);
    }
  },[d?.submittedAt]);
  const role=live?.role??(sent&&!manager?lead:speaker);
  const status=busy?live.task:resting?"空闲":sent?(manager?"等待审批":"等待经理审核"):returned?"等待修订":d?"等待确认":"与你对话";
  const state=busy?"working":resting?"idle":"waiting";
  const title=finished?"规则已发布":sent?"规则审核":returned?"退回修订":latest?"修改薪资规则":"新建公司";
  const turn=thread.turns.at(-1);
  const confirm=manager&&sent?approveText:submitText;
  const cGate=row.batchGate?.kind==="rule" && row.batchGate.stage==="submit";
  const options=stale?[]:manager&&sent?["查看试算依据","退回修改",approveText]:
    !canEdit?["查看规则","查看试算依据"]:pending?[...(pending.options||[]),"取消本轮修改"]:
    cGate?["填写回函示例"]:issue&&!returned?["核实条款","查看试算依据"]:
    d&&!returned?["每月需要哪些资料？","查看计薪公式",d.validation?.ok?submitText:"重新校验"]:
    returned?["查看规则","查看试算依据"]:!latest?["根据建档资料起草"]:
    [...(code==="A"?["夜餐补助调整示例"]:[]),"查看规则",...(restoreVersion?["恢复到 V"+restoreVersion]:[])];
  // On the company page the complete rule book is already open beside the
  // conversation. Keep the explicit approval actions bound to their version.
  const shortcuts=compact && !pending ? options.filter(label=>
    [submitText,approveText,"退回修改","核实条款","重新校验","根据建档资料起草"].includes(label) ||
    label.startsWith("恢复到 V")) : options;
  const prompt=stale?"送审版本已更新，请打开最新申请。":pending?null:
    sent?(manager?"请核对送审的 V"+(versions.length+1)+"。退回时请说明原因。":"等待审核经理处理，当前版本已锁定。"):
    manager?"我可以帮你查阅规则和核对记录。":returned?"请告诉我如何修订，我会重新校验。":
    issue?"还有 "+issues.length+" 项需要你核实。\n"+issue.issue+(compact?"":"\n"+(suggestion||"请说明核实结果或直接修订条款。")):
    d?.validation?.ok?"还有条款需要调整吗？确认整版后我会交给审核经理。":
    d?"请核对试算结果，告诉我需要修订的条款。":
    cGate?row.batchGate.message:latest?"你想调整 V"+latest.version+" 的哪条规则？也可以上传新制度。":"我可以根据小文整理的公司资料起草薪资规则。";
  useLayoutEffect(()=>{
    alive.current=true;
    return ()=>{alive.current=false;};
  },[]);
  useLayoutEffect(()=>{
    rest(false);
    if(!busy) {
      const timer=setTimeout(()=>rest(true),9000);
      return ()=>clearTimeout(timer);
    }
  },[live,thread,speaker,text]);
  useLayoutEffect(()=>{
    log.current.scrollTop=log.current.scrollHeight;
  },[thread,live,d?.at,finished]);
  useLayoutEffect(()=>{
    const draft=takeComposer(row,Office.getSnapshot().serial);
    const request=consumeRuleRequest(code);
    if(request && canEdit) send(request.text);
    else if(draft && !stale) {
      edit(draft.text);
      if(canEdit) attach(draft.file);
      setFromVersion(draft.restoreVersion);
    }
  },[]);
  const fromFiles = !compact && Office.getSnapshot().zoomParent === "materials";
  function switchView() {
    if(lock.current || stale) return;
    transferComposer(row,Office.getSnapshot().serial,{text,file,restoreVersion});
    if(compact) Office.setup(code,1);
    else Office.company(code,"rules",{collaborate:true,version:restoreVersion});
  }
  function fill(value) {
    edit(value);
    composer.current?.focus({preventScroll:true});
  }
  function option(label) {
    if(label==="退回修改") return fill("退回：");
    if(label==="核实条款") return fill("核实："+(suggestion?.replace(/^建议/,"")||""));
    if(label==="填写回函示例") return fill("客户回函已确认，8 月全员的病假扣款按病假天数 × 日工资 × 20% 计算。");
    if(label==="夜餐补助调整示例") return fill(dataset.examples.night);
    send(label);
  }
  async function send(value) {
    const q=value.trim();
    if(lock.current || stale || historyOnly || (!q&&!file)) return;
    const view=!file && monthlyView(q,code,rows);
    if(view && !view.text && view.code===code && view.section==="rules" && onRules && !view.period) {
      onRules();
    } else if(view) {
      const error=openMonthlyView(view,Office,Docs);
      if(error) {
        const next={...thread,turns:[...thread.turns,{mine:q,steps:[],answer:error.text}].slice(-50)};
        saveThread(id,next);
        update(next);
      }
      edit("");
      return;
    }
    const order=view?"query":readOrder(q);
    if(!view && !file && order==="query" && !pending && /试算依据|校验结果|计算校验/.test(q)) onRules?.(3);
    if(!file && order==="edit") finish(false);
    lock.current=true;
    const mine=[file?.name,q].filter(Boolean).join("\n");
    const steps=[];
    edit("");attach(null);
    speak(1);
    async function step(task,role=1,handoff=false) {
      if(!alive.current) throw Error("对话已关闭");
      setLive({mine,task,role,handoff,steps:[...steps]});
      await new Promise(resolve=>setTimeout(resolve,handoff?1550:760));
      if(!alive.current) throw Error("对话已关闭");
      steps.push(task);
    }
    let result;
    try {
      if(order==="query") await step("查找规则和依据");
      result=await handleRuleTurn({row,account,text:view?"查看规则":q,attachment:file,pending,defaults:planFields(d||latest,row),step});
      if(order==="publish"&&!file) finish(true);
    } catch(error) {
      result={answer:error.message,error:true,pending};
    } finally {
      lock.current=false;
      if(alive.current && result) {
        const next={...thread,turns:[...thread.turns,{mine,steps,answer:result.answer,error:result.error}].slice(-50),pending:result.pending};
        saveThread(id,next);
        update(next);
        setLive(null);
      }
    }
  }
  const introduction=thread.intake && <>
    <div className="nc-mine">{name}<p>{thread.intake.files.join("、")}</p><p>{thread.intake.note}</p></div>
    <Message role={0}><p>已核对 {setup.count} 人的资料，按{setup.period}计薪。</p></Message>
    <Message role={1}><DraftActivity steps={thread.intake.steps} sent={sent}/></Message>
  </>;
  const dialog=<section className="nc-room" aria-label="薪资规则对话">
    <div className="nc-head">
      <h1>{compact?"小规 · 规则对话":title}<small>{compact?"":name}</small></h1>
      {compact ? <button className="nc-back" aria-label="展开对话" disabled={busy||stale||historyOnly} onClick={switchView}><Icon name="expand"/></button> :
        <button className="nc-back" disabled={busy} onClick={fromFiles ? Office.back : switchView}><Icon name="back"/>{fromFiles ? "资料视图" : "公司详情"}</button>}
    </div>
    <div className="nc-log" ref={log} role="log" aria-busy={busy}>
      {compact && introduction ? <details className="nc-activity">
        <summary>建档与起草记录 · {setup.count} 人</summary>{introduction}
      </details> : introduction}
      {profile && setup && !introduction && <Message role={0}><p>已登记 {setup.count} 人，按{setup.period}计薪。{setup.attachments.join("、")}</p>
</Message>}
      {latest && !d && !finished && !compact && <Message role={1}><details className="rc-base" open={!thread.turns.length}>
        <summary>当前规则 · V{latest.version}</summary><p>{latest.summary}</p></details></Message>}
      {thread.turns.map((t,i)=><div key={i}><div className="nc-mine">{t.mine}</div>
        <Message role={1}>{t.steps.length>0 && <Activity steps={t.steps}/>}<p className={t.error?"rc-issue":""}>{t.answer}</p></Message></div>)}
      {busy ? <><div className="nc-mine">{live.mine}</div><Message role={role}><Activity active steps={live.steps} task={live.task}/></Message></> :
        <>
          {d && <Message role={1}>
            {returned && <p className="rc-issue">{d.reviewer} 已退回 · {d.reason}</p>}
            {d.stage==="edit" && d.returns?.length>0 && <p>上次退回 · {d.returns.at(-1).reason}</p>}
            {compact || (turn && !turn.error && !returned && !sent && !pending && readOrder(turn.mine)==="query") ?
              <details key={d.at}><summary>{sent?"送审版":"草案"} V{versions.length+1} · {d.effectiveDate} 起生效</summary><Result row={row}/></details> : <Result row={row}/>}
          </Message>}
          {prompt && !finished && !busy && <Message role={sent&&!manager?lead:1}><p>{prompt}</p></Message>}
        </>}
    </div>
    {stale?<button className="nc-primary" onClick={()=>Office.company(code,"rules",{collaborate:true})}>查看最新申请</button>:
      historyOnly?<button className="nc-primary" onClick={()=>onRules()}>返回当前申请</button>:
      <form className="nc-reply" onSubmit={e=>{e.preventDefault();send(text);}}
        onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(canEdit&&!busy)attach(e.dataTransfer.files[0]||null);}}>
        {(shortcuts.length>0 || (profile && canEdit)) && <div className="nc-options">
          {profile && canEdit && <button type="button" disabled={busy} onClick={onReplace}>发送新版公司资料</button>}
          {shortcuts.map(label=><button type="button" key={label} disabled={busy||!!text.trim()||!!file}
            data-action={label===confirm} onClick={()=>option(label)}>{label}</button>)}
        </div>}
        {file && <button type="button" onClick={()=>attach(null)}>{file.name}<Icon name="close"/></button>}
        <div className="nc-input">
          {canEdit && <><input hidden ref={picker} type="file" accept=".xlsx,.xls,.csv,.tsv,.txt,.md,.docx"
            onChange={e=>{attach(e.target.files[0]||null);e.target.value="";}}/>
            <button type="button" aria-label="上传规则文件" disabled={busy} onClick={()=>picker.current.click()}><Icon name="folder"/></button></>}
          <textarea ref={composer} aria-label="回复小规" rows={2} disabled={busy} value={text}
            placeholder={busy?"正在处理…":sent&&manager?"说出审核意见，或输入退回原因":!canEdit?"询问规则或试算依据":issue?"核实条款或说明修改内容":"告诉小规需要调整的内容…"}
            onChange={e=>edit(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send(text);}}}/>
          <button className="nc-primary" disabled={busy||(!text.trim()&&!file)} aria-label="发送给小规"><Icon name="send"/></button>
        </div>
      </form>}
  </section>;
  if(compact) return <div className="nc-page rc-compact">
    <Agent key={role} role={role} state={state} status={status}/>
    {dialog}
  </div>;
  return <section className="nc-page">
    <div className="nc-stage">
      <Team joined={2} role={role} state={state} enabled={false} files={setup?.attachments||[]} staffCount={row.count}
        phase={live?.handoff?"handoff":sent?"sent":"review"} work={[]} draft={d}
        materialsLabel={setup?null:live?.role===0?"读取文件":"原始资料"}
        ruleLabel={finished?"已发布":d?row.rule:latest?"V"+latest.version+" · 已发布":"起草规则"}/>
      <Agent key={role} role={role} state={state} status={status}/>
    </div>{dialog}
  </section>;
}
