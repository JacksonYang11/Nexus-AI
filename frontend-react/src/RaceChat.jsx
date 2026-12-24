import {periodGuard,pickPeriod,intent,why,remaining} from './turnGuide.js'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {people,avatar,Portrait} from './RaceHome.jsx'
import {handleRules} from './raceRules.js'
import {RuleDesk,RuleDelta} from './RuleVersions.jsx'
import MonthlyDesk from './MonthlyDesk.jsx'
import {handleMonthly} from './raceMonthly.js'
import Icon from './Icon.jsx'
import {useInterfaceLanguage} from './PersonalSettings.jsx'
import RuleUpload from './RuleUpload.jsx'
import {CustomerFile} from './CustomerFiles.jsx'
import RulePanels,{ReportActions} from './RulePanels.jsx'
import WenDesk,{DocumentFlight} from './WenDesk.jsx'
import './onboarding.css'
import {templatePrompt} from './ruleTemplates.js'

const titles={lan:'与阿岚对话',setup:'新建公司',monthly:'月度算薪',change:'变更规则'}
const starters=['新建公司','月度算薪','变更规则']
const prompts={
  lan:starters,setup:['继续核对规则','每月算薪需要哪些资料？','查看审核进度'],
  change:['查看当前规则','夜餐补助改为每班 18 元','继续核对规则','查看审核进度'],
  monthly:['发起算薪','查看核算进度']
}
const intro={
  lan:'今天要办什么？可以告诉我公司名称、月份和具体要求。',
  setup:'请告诉我公司全称。小文会接收制度资料，小规负责起草首版薪酬规则。',
  monthly:'我先核对公司、月份和已有资料。需要补充的地方，小文会告诉您。资料确认后，小财算薪，小审复核。',
  change:'告诉我哪项标准需要调整，也可以上传制度通知。我会请小规对照已发布的版本整理变化。'
}
const teams={lan:[],setup:['wen','gui'],monthly:[],change:['gui']}
const tasks={wen:'资料核对',gui:'薪酬规则',cai:'工资核算',shen:'核实与复核'}

function Line({path,lit}){
  return <g className={lit?'nc-lit':''}><path d={path} fill="none" vectorEffect="non-scaling-stroke"/>
    {lit&&<circle r="3" className="nc-pulse"><animateMotion path={path} dur="1.25s" repeatCount="indefinite"/></circle>}</g>
}

function Stage({active,team,busy,calling,setup,leaving,entered,scene}){
  const [pose,setPose]=useState('talk')
  useEffect(()=>{
    setPose('talk')
    const timer=setTimeout(()=>setPose('idle'),5300)
    return ()=>clearTimeout(timer)
  },[active,busy])
  const width=team.length>=3 ? 92/team.length : 36
  const positions=team.map((_,i)=>team.length===1?50:width/2+i*(100-width)/(team.length-1))
  const presenting=active==='wen'&&scene?.phase==='deliver'
  const guiWorking=active==='gui'&&['receive','drafting','review'].includes(scene?.phase)
  const status=presenting?'交接中':guiWorking?({receive:'已接收',drafting:'起草中',review:'核对中'})[scene.phase]:busy?'工作中':pose==='talk'?'对话中':'空闲'
  return <div className="nc-stage" id="officeHome" data-calling={calling} data-setup={setup}>
    {team.length>0 && <div className="nc-team" data-count={team.length} aria-label="任务流转">
      <button className="nc-lead" disabled aria-pressed={active==='lan'}><img src={avatar('lan')} alt=""/>阿岚<small>总秘书</small></button>
      <svg className="nc-lines" viewBox="0 0 480 160" preserveAspectRatio="none" aria-hidden="true">
        {team.map((id,i)=><Line key={id} path={'M240 46 C240 69 '+positions[i]*4.8+' 62 '+positions[i]*4.8+' 92'} lit={active===id}/>)}
        {team.slice(1).map((id,i)=><Line key={i} path={'M'+positions[i]*4.8+' 126H'+positions[i+1]*4.8} lit={presenting||busy&&active===id&&(!scene||guiWorking)}/>)}
      </svg>
      {team.map((id,i)=><button disabled className="nc-worker" data-worker={id} aria-pressed={active===id} key={id}
        style={{left:(positions[i]-width/2)+'%',width:width+'%'}}>
        <span className="nc-avatar"><img src={avatar(id)} alt=""/></span>
        <span><b>{people[id][1]}</b><small>{active===id?status:calling?'已就位':setup&&team.length===2&&id==='gui'&&active==='wen'?(presenting?'接收中':'待接手'):'空闲'}</small><span>{tasks[id]}</span></span>
      </button>)}
    </div>}
    <aside className="nc-agent" data-wen={scene?.phase} key={active} data-leaving={leaving} data-entered={entered} data-pose={busy?'working':pose}>
      <Portrait id={active} pose={presenting?'present':busy?'work':pose}/>
      {scene?.change?<RuleDesk scene={scene}/>:scene?.monthly&&scene.phase!=='read'?<MonthlyDesk key={scene.phase} phase={scene.phase} warning={scene.warning}/>:
        (guiWorking||active==='wen'&&scene&&!presenting)&&<WenDesk key={scene.phase} scene={scene}/>}
      <div className="lan-info"><h2>{people[active][1]} <small>{people[active][2]}</small></h2>
      <span className="nc-status">{status}</span></div>
    </aside>
  </div>
}

// Keep the same disclosure mounted through the handoff. Manual toggles
// take precedence over the delayed collapse, including during a live turn.
function SetupTimeline({item}){
  const [open,expand]=useState(item.live)
  const manual=useRef(false)
  useEffect(()=>{
    if(item.live||manual.current||!open)return
    const timer=setTimeout(()=>expand(false),4000)
    return ()=>clearTimeout(timer)
  },[item.live,open])
  const count=item.steps.length
  return <details open={open} className="nc-activity nc-setup-log">
    <summary onClick={e=>{e.preventDefault();manual.current=true;expand(prev=>!prev)}}>
      {item.live?<span className="nc-thinking">处理过程<i/><i/><i/></span>:
        count?'查看处理过程 · '+count+' 步':'查看邀请记录'}
    </summary>
    <ol className="nc-timeline">
      {item.invited&&<li data-running={item.inviting}><b>阿岚</b>邀请小文和小规加入</li>}
      {item.steps.map(([id,label,materials],i)=><li key={i} data-running={item.running&&i===count-1}>
        <b>{people[id][1]}</b>{materials&&(!item.running||i!==count-1)?label.replace(/^正在/,''):label}
        {materials&&item.running&&i===count-1&&<div className="nc-converting">
          <span aria-hidden="true"><Icon name="document"/><i/></span>
          <div translate="no">{materials.map((name,index)=><div key={index}>{name}</div>)}</div>
        </div>}
      </li>)}
    </ol>
  </details>
}

function ReviewUpload({onClick}){
  const lang=useInterfaceLanguage()
  return <button type="button" onClick={onClick}><Icon name="upload"/>{lang==='en'?'Review attachments':'重新选择资料'}</button>
}

function ExtractedText({parts}){
  const lang=useInterfaceLanguage()
  const [index,select]=useState(0)
  return <>
    <select aria-label={lang==='en'?'Source':'资料来源'} value={index} onChange={e=>select(Number(e.target.value))}
      style={{maxWidth:'100%',marginBlock:8}} translate="no">
      {parts.map((part,i)=><option key={i} value={i}>{i+1} · {part.name} · {part.title}</option>)}
    </select>
    <p translate="no" style={{maxHeight:'35vh',overflow:'auto',whiteSpace:'pre-wrap'}} key={index}>{parts[index].text}</p>
  </>
}

function Reply({item,api,base,download,target,retry}){
  if(item.mine)return <div className="nc-mine" translate="no">{item.text}
    {item.files?.map((name,i)=><p className="wen-attachment" key={i} ref={i===item.files.length-1?target:null}>
      <Icon name="document"/><span>{name}</span>
    </p>)}
  </div>
  if(item.setupTimeline)return <SetupTimeline item={item}/>
  if(item.steps)return <details key={item.live?'live':'log'} open={item.live} className="nc-activity">
    <summary>{item.live?<span className="nc-thinking">{people[item.agent][1]}正在处理<i/><i/><i/></span>:'查看处理过程 · '+item.steps.length+' 步'}</summary>
    <ol>{item.steps.map(([id,text],i)=><li key={i}>{people[id][1]} · {text}</li>)}</ol>
  </details>
  return <div className="nc-message"><img alt="" src={avatar(item.agent)}/>
    <div><b>{people[item.agent][1]}</b><p className={item.error?'nc-error':''}>{item.text}</p>
      {item.compareFrom&&<RuleDelta from={item.compareFrom} to="草稿" changes={item.draft.changes}/>}
      {retry&&<ReviewUpload onClick={retry}/>}
      {(item.draft||item.report||item.details||item.parts||item.links?.length>0)&&<details><summary>{item.title||'查看依据'}</summary>
        {item.report&&<b>产出文件</b>}{item.report&&<ReportActions {...item.report} {...{api,download}}/>}
        {item.draft?<RulePanels hideChanges={!!item.compareFrom} rule={item.draft} {...{api,base,download}}/>:item.report?null:item.parts?<ExtractedText parts={item.parts}/>:item.alerts?item.details.split('\n').map((line,i)=><p key={i} className={i<item.alerts?'mp-issue':''}>{line}</p>):<p>{item.details}</p>}{!!item.links?.length&&<b>上传资料</b>}{item.links?.map(link=><CustomerFile key={link.path} {...link} {...{api,download}}/>)}
      </details>}
    </div>
  </div>
}

function detect(text,files){
  if(/新建|建档|创建公司|新增客户/.test(text)||files.some(f=>f.kind==='rule-template')) return 'setup'
  if(/变更.*规则|修改.*规则|薪资规则|计薪标准|夜(?:餐|班).*元|查看当前规则|规则草稿/.test(text)||files.some(f=>/\.(docx|json)$/i.test(f.name)))return 'change'
  if(/算薪|算.*工资|核算|考勤|应发|归档|工资表|工资明细|复核|进度/.test(text)||files.length)return 'monthly'
  return 'lan'
}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,matchMedia('(prefers-reduced-motion: reduce)').matches?0:ms))
export default function RaceChat({deliverRule,notifyReview,openPeriods,changePeriod,events,active,session:s,board,api,trace,download,refresh,saveSession,setBusy,busy}){
  const [text,type]=useState(s.composer?.text||''),[files,attach]=useState(s.composer?.files||[]),[allowed,allow]=useState(false)
  const [version,render]=useState(0),[drag,setDrag]=useState(false)
  const [upload,showUpload]=useState(null),[calling,callTeam]=useState(false)
  const attachment=useRef(null)
  const [scene,setScene]=useState(null)
  const [handoff,setHandoff]=useState('idle')
  const log=useRef(null),input=useRef(null),file=useRef(null),lock=useRef(false)
  const redraw=()=>render(x=>x+1)
  const {flow,client,month}=s
  const setup=flow==='setup'
  const monthly=flow==='monthly'
  const collecting=setup||monthly||(flow==='lan'&&detect(text,[])==='setup')
  const allowTemplate=collecting&&!monthly&&!client?.version&&!s.state.hasRules&&(!s.state.document||s.state.document.insufficient)
  const choose=!client&&['monthly','change'].includes(flow)
  const team=[...new Set([...(s.team||teams[flow]),...(s.active && s.active!=='lan'?[s.active]:[])])]
  // Follow only the latest rule task for this company and effective month.
  const decision=flow==='change'&&client&&events.find(e=>e.client===client.id&&e.month===month&&e.action.startsWith('gui.'))
  useEffect(()=>{
    if(!active||busy||!decision||!['gui.returned','gui.published'].includes(decision.action)||
        (decision.first&&decision.target!==s.context?.rule)||
        s.state.reported===decision.target)return
    let live=true
    api('/clients/'+client.id+'/rules').then(rows=>{
      const record=rows.find(r=>r.id===decision.target)
      if(!live||lock.current||!record||record.month!==month||record.status!==decision.action.slice(4))return
      const returned=record.status==='returned'
      const code=record.id.slice(-6).toUpperCase()
      s.state.reported=record.id
      s.entries.push({agent:'lan',text:returned?
        (record.approver||'经理')+' 已退回 '+code+'。'+record.comment:
        (record.approver||'经理')+' 已批准 '+code+'，从 '+record.month+' 起执行。',
        draft:record,title:returned?'查看退回版本及依据':'查看已发布规则及依据'})
      s.prompts=returned?['继续核对规则','查看当前规则']:prompts.change
      redraw()
    }).catch(()=>{ /* The explicit progress action can retry through the normal request path. */ })
    return ()=>{live=false}
  },[active,busy,decision?.target,decision?.action,api,s,client,month])
  const employee=s.context?.employee
  const focusId=s.context?.batch||s.context?.rule
  const hints=s.context?.archived&&!s.prompts?.length ? ['查看核算进度','导出工资表','如何更正'] : choose?(board.clients.length?board.clients.map(c=>c.name):['新建公司']):s.prompts?.length?s.prompts:
    flow==='setup'&&!client?['新建公司 云杉设计有限公司']:prompts[flow]
  useLayoutEffect(()=>{
    if(!active||!s.context?.payrollPrompt)return
    const prompt=s.context.payrollPrompt
    delete s.context.payrollPrompt
    if(!files.length)type(prev=>prev||prompt)
  },[active,s,files.length])
  useLayoutEffect(()=>{s.composer={text,files}},[s,text,files])
  useLayoutEffect(()=>{
    if(!active)return
    const room=log.current
    room.scrollTop=room.scrollHeight
    if(attachment.current){
      const offset=attachment.current.getBoundingClientRect().top-room.getBoundingClientRect().top
      if(offset<10)room.scrollTop+=offset-10
    }
  },[version,active,calling])
  useEffect(()=>{if(active&&!busy&&matchMedia('(pointer:fine)').matches)input.current?.focus({preventScroll:true})},[active,busy])
  function pickRule(picked){
    attach(picked.kind==='rule-template'?[picked]:picked)
    showUpload(null)
    input.current?.focus({preventScroll:true})
  }
  function add(incoming){
    if(busy||!incoming.length)return
    const batch=Array.from(incoming)
    if(collecting)showUpload(batch)
    else attach(previous=>[...previous,...batch])
  }
  async function send(){
    const raw=text.trim()
    const value=employee ? raw.replace(/刚才那个人|这名员工|这位员工|该员工/g,()=>employee+' ') : raw
    if(lock.current||busy||(!value&&!files.length))return
    if(value===pickPeriod&&!files.length){type('');openPeriods();return}
    if(allowTemplate&&!files.length&&value===templatePrompt){
      type('');showUpload(templatePrompt);return
    }
    lock.current=true;setBusy(true);type('');allow(false);attach([])
    s.prompts=[]
    const sent={mine:true,text:value,files:files.map(f=>f.name)}
    if(files.length)delete s.failedUpload
    s.entries.push(sent)
    const progress={steps:[],agent:'lan',live:true}
    const answers=[]
    let queue=Promise.resolve(),turnText=value,receipt
    function startTimeline(){
      if(progress.setupTimeline)return
      progress.setupTimeline=true
      s.entries.push(progress)
    }
    // Only the presentation waits. Tool calls and persisted events keep their
    // original timing. The two actors never share a frame.
    let afterReply=false
    async function takeTurn(agent){
      if(afterReply)await pause(1900)
      afterReply=false
      progress.running=false
      if((s.active||'lan')===agent)return
      setHandoff('out')
      await pause(720)
      setScene(null)
      s.active=agent
      setHandoff('in')
      redraw()
      await pause(980)
    }
    function step(agent,label,materials,visual){
      queue=queue.then(async()=>{
        if(['setup','monthly','change'].includes(s.flow)){
          const payroll=s.flow==='monthly'
          await takeTurn(agent)
          startTimeline()
          progress.steps.push([agent,label,materials])
          progress.running=true
          setScene(visual?{...visual,change:s.flow==='change',monthly:payroll,sent:visual.phase==='read'?sent:null}:null)
          redraw()
          await pause(visual?.ms??(payroll?650:s.flow==='change'?720:2500))
          return
        }
        if(!progress.steps.length)s.entries.push(progress)
        progress.steps.push([agent,label]);progress.agent=agent;s.active=agent
        redraw()
        await pause(progress.steps.length<6?410:140)
      })
    }
    function say(agent,body,options){
      const reply={agent,text:body,...options}
      if(s.flow!=='setup')return answers.push(reply)
      // Keep Wen's receipt ahead of Gui's drafting, even for fast local responses.
      queue=queue.then(async()=>{
        await takeTurn(agent)
        s.entries.push(reply)
        setScene(null)
        afterReply=!reply.report
        redraw()
        if(reply.report)await pause(600)
      })
    }
    function ask(agent,body,next,options){say(agent,body,options);s.prompts=next||[]}
    function setClient(next){s.client=next;redraw()}
    async function message(agent,intent,fields={}){
      const base='/clients/'+s.client.id
      if(!s.conversation){
        s.conversation=(await api(base+'/conversations',{month,title:titles[s.flow]})).id
      }
      const accepted=await api(base+'/conversations/'+s.conversation+'/messages',{
        text:turnText||value||titles[s.flow],month,request_id:crypto.randomUUID(),agent:'lan',intent,model:allowed,cleared:allowed,...fields
      })
      let who='lan'
      return trace(base+'/messages/'+accepted.id,e=>{
        if((s.flow==='monthly'&&intent==='calculate')||(s.flow==='change'&&e.stage==='agent.assigned'&&e.details?.agent==='gui'))return
        if(people[e.details?.agent])who=e.details.agent
        if(e.stage==='agent.assigned')who=e.details.agent||agent
        if(e.stage==='thinking.policy'&&allowed)step(who,e.summary)
        else if(!e.stage.startsWith('message.')&&e.stage!=='thinking.policy')
          step(who,e.stage==='agent.assigned'?'已接手'+(tasks[who]||'本次委托'):e.summary)
      })
    }
    try{
      if(files.some(f=>f.size>12000000))throw Error('单份附件需小于 12 MB，请调整后重新发送。')
      const compact=x=>x.replace(/\s/g,'').toLowerCase()
      const exact=board.clients.find(c=>compact(c.name)===compact(value))
      const matches=board.clients.filter(c=>compact(c.name).length>1&&compact(value).includes(compact(c.name)))
      if(!exact && matches.length>1)throw Error('本次提到了多家公司，请一次只指定一家公司。')
      const found=exact||matches[0]
      // Let the selected handler interpret a reply before treating dates as a new task.
      if((!client || flow==='lan'||files.length) && periodGuard({text:value,month,files,ask,flow})){
        if(files.length)attach(files)
        return
      }
      if(!client&&!files.length&&intent(value)&&flow!=='setup'){
        ask('lan','当前还没有选定客户，无法查到这次任务的进度。请先选择公司和要办理的事项。',starters)
        return
      }
      if(client&&found&&found.id!==client.id)throw Error('当前对话属于「'+client.name+'」。请返回阿岚的主界面，重新选择公司。')
      if(flow==='lan'||starters.includes(value)){
        const next=detect(value,files)
        if(next==='setup'&&s.client)throw Error('当前对话已关联公司，请返回首页与阿岚发起新建公司。')
        if(next!==flow){
          delete s.pending
          s.flow=next
          s.conversation=null
          if(next!=='setup')say('lan',intro[next])
        }
      }
      if(!s.client&&s.flow!=='setup'&&found)setClient(found)
      if(s.flow==='setup'&&!s.client&&!value&&files.length){
        attach(files)
        ask('lan','资料已选好。请先告诉我公司全称，再一起发送。')
        return
      }
      s.team=[...teams[s.flow]]
      if(s.flow==='setup'&&!s.dispatched){
        s.dispatched=true
        s.active='lan'
        startTimeline()
        progress.invited=true
        progress.inviting=true
        callTeam(true)
        queue=queue.then(async()=>{
          await pause(3900)
          progress.inviting=false
          callTeam(false)
        })
      }
      if(s.flow==='change'&&files.length)s.team.unshift('wen')
      if(s.flow==='lan' && !s.client && !found && /需要哪些资料|准备什么|怎么操作|怎么办理|怎么用/.test(value)){
        ask('lan','新建公司请提供公司全称和薪酬制度。办理月度算薪请准备员工主数据和当月考勤、扣款、用餐、指标四张表。变更规则时可直接说明原标准和新标准。',starters)
        return
      }
      if(s.flow!=='setup'&&!s.client){
        ask('lan',board.clients.length?'请告诉我需要办理的公司，或选择下方公司名称。':'还没有公司，请先告诉我要新建的公司全称。',board.clients.length?board.clients.slice(0,6).map(c=>c.name):['新建公司'])
        if(!board.clients.length){s.flow='lan';s.team=[];s.prompts=['新建公司']}
        else if(!starters.includes(value)) s.pending=value
        attach(files)
      }else{
        const pending=s.pending
        delete s.pending
        if(exact && pending && s.flow!=='setup'){
          type(pending)
          attach(files)
          ask('lan','已选中「'+s.client.name+'」 '+month+'。请核对输入框中的要求后发送。')
          return
        }
        const instruction=exact && s.flow!=='setup'?(s.flow==='change'?'继续核对规则':'查看核算进度'):value
        turnText=instruction
        const ctx={flow:s.flow,client:s.client,month,text:instruction,files,model:allowed,state:s.state,api,step,say,ask,setClient,message,download}
        if(s.flow==='monthly')await handleMonthly({...ctx,
          onTeam:members=>{s.team=members;redraw()},
          onArchived:value=>{receipt=value}
        })
        else if(s.flow==='lan'){
          const response=await message('lan','auto',{execute:false})
          say(response.agent||'lan',response.reply.text)
        }else await handleRules({...ctx,onSubmitted(value){
          receipt=value
          if(s.context)delete s.context.rule
          notifyReview()
        }})
      }
    }catch(error){
      const problem=error.message
      const offline=error instanceof TypeError&&/fetch|network|load failed/i.test(problem)
      const messageText=offline||error.status>=500
        ? '服务没有返回处理结果，我暂时无法确认是否已保存。请先查看最新进度，避免重复提交。'
        : problem
      s.prompts=s.flow==='monthly'?['查看核算进度',why]:s.client?['继续核对规则',remaining]:starters
      if(s.flow==='setup'&&files.length&&!files.some(f=>f.kind==='rule-template')){
        // Keep one retry in this conversation only. The next turn starts empty.
        const failure=crypto.randomUUID()
        s.failedUpload={failure,files}
        say('lan',messageText,{error:true,failure})
      }else{
        if(s.flow==='setup'&&files.length&&!s.state.document)attach(files)
        say('lan',messageText,{error:true})
      }
    }finally{
      await queue
      setScene(null)
      progress.live=false
      progress.running=false
      if(s.flow==='setup'){
        if(!s.client&&files.length&&!s.failedUpload)attach(files)
      }
      for(const answer of answers){
        if((s.flow==='monthly'&&answer===answers.at(-1))||s.flow==='change')await takeTurn(answer.agent)
        s.entries.push(answer)
        if(s.flow!=='monthly'&&s.flow!=='change')s.active=answer.agent
        redraw()
        if(answer!==answers.at(-1))await pause(320)
      }
      saveSession(s)
      redraw();setBusy(false);lock.current=false
      if(receipt && log.current?.getClientRects().length)deliverRule(receipt)
      refresh()
    }
  }
  return <main className="nc-page rx-chat">
    {scene?.phase==='read'&&<DocumentFlight anchor={attachment} incoming count={scene.names.length}/>}
    {scene?.phase==='deliver'&&<DocumentFlight/>}
    <Stage scene={scene} leaving={handoff==='out'} entered={handoff==='in'} busy={busy} setup={setup||monthly||flow==='change'} calling={calling} team={s.dispatched||s.entries.some(item=>item.steps?.length)?team:[]} active={s.active||'lan'}/>
    <section className="nc-room">
      <div className="nc-head"><h1>{titles[flow]}</h1><span>{client?client.name:''}{flow!=='change'?(client?' · ':'')+month:''}{employee?' · '+employee:focusId?' · '+(s.context.batch?'批次 ':'版本 ')+focusId.slice(-6).toUpperCase():''}</span>
        {flow==='change'&&<label className="rv-period">拟生效月<input type="month" aria-label="拟生效月" disabled={busy}
          value={month} min="2000-01" max="2099-12" onChange={e=>{
            const el=e.currentTarget
            if(el.value&&el.validity.valid&&el.value!==month)changePeriod(el.value)
          }}/></label>}
      </div>
      <div className="nc-log" ref={log} aria-live="polite">
        <Reply item={{agent:'lan',text:s.initialFlow==='setup'&&s.clientAtStart?'我会请小文核对资料，再交给小规起草薪酬规则。':intro[s.initialFlow]}}/>
        {s.entries.map((item,i)=><Reply item={item} api={api} base={s.client&&'/clients/'+s.client.id} target={item===scene?.sent?attachment:null} key={i} download={download}
          retry={setup&&!busy&&!files.length&&item.failure&&s.failedUpload?.failure===item.failure
            ? ()=>showUpload(s.failedUpload.files):null}/>)}
      </div>
      {!busy&&<div className="nc-options" aria-label="建议提问">{employee&&<button onClick={()=>{type('核对 '+employee+' 的工资明细');input.current.focus()}}>核对 {employee}</button>}{hints.filter(v=>v!==templatePrompt||(allowTemplate&&!files.length)).map(value=><button key={value} translate={choose&&board.clients.length?"no":undefined} onClick={()=>{if(value===templatePrompt&&allowTemplate)showUpload(templatePrompt);else if(value===pickPeriod)openPeriods();else {type(value);input.current.focus()}}}>{value}</button>)}</div>}
      <form className="nc-form" data-drag={drag} onDragOver={e=>{e.preventDefault();setDrag(true)}} onDragLeave={()=>setDrag(false)}
        onDrop={e=>{e.preventDefault();setDrag(false);add(e.dataTransfer.files)}} onSubmit={e=>{e.preventDefault();send()}}>
        <div className="nc-files" translate="no">{files.map((f,i)=><div key={i}><span>{f.name}</span>
          <button type="button" aria-label={'移除 '+f.name} onClick={()=>attach(files.filter((_,k)=>k!==i))}><Icon name="close"/></button></div>)}</div>
        <textarea ref={input} rows={2} placeholder={choose?'公司全称':flow==='setup'&&!client?'公司全称和计薪要求':'告诉阿岚你的要求…'}
          aria-label="发送给阿岚" disabled={busy} value={text} onChange={e=>type(e.target.value)}
          onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send()}}}/>
        {allowed&&<p className="rx-consent">发送即确认本轮内容已脱敏，允许在线模型分析。请勿提供姓名、身份证号等个人信息。</p>}
        <div className="nc-tools">
          <input hidden ref={file} type="file" multiple accept=".xlsx,.docx,.json,.png,.jpg,.jpeg" onChange={e=>{add(e.target.files);e.target.value=''}}/>
          <button type="button" disabled={busy} onClick={()=>collecting?showUpload([]):file.current.click()}>
            <Icon name={collecting?'upload':'folder'}/>{collecting?'上传资料':'选择或拖入资料'}
          </button>
          <button type="button" disabled={busy} aria-pressed={allowed} title="仅授权本轮在线模型分析，请先确认本轮内容已经脱敏" onClick={()=>allow(!allowed)}>
            {allowed?'已授权本轮脱敏内容外发':'本轮授权在线分析'}</button>
          <button className="nc-primary" aria-label="发送" disabled={busy||(!text.trim()&&!files.length)}><Icon name="send"/></button>
        </div>
      </form>
    </section>
    {upload!==null&&<RuleUpload company={client?.name||s.state.companyName}
      monthly={monthly} month={month}
      sample={import.meta.env.NEXUS_TEAM_PREVIEW && monthly && client?.version &&
        !board.clients.find(c=>c.id===client.id)?.task && s.state.mode!=='images' && s.state.checkedRule===client.version && !s.state.partialUpload ?
        async()=>{const {monthlySample}=await import('./monthlySample.js');return monthlySample(month,client,api)}:null}
      suggestions={s.state.document?.jobs} allowTemplate={allowTemplate} startTemplate={upload===templatePrompt}
      existing={files.filter(f=>f.kind!=='rule-template')} incoming={Array.isArray(upload)?upload:[]} onPick={pickRule} onClose={()=>showUpload(null)}/>}
  </main>
}
