import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { handleRules } from './raceRules.js'

const rule = JSON.parse(readFileSync(new URL('../../backend/a_rules.json', import.meta.url), 'utf8'))
const client = {id:'sample', name:'测试客户'}
const version = { id:'v1', month:'2026-08', status:'published', rule, updated:'1' }

function prepare(overrides = {}) {
  const calls = [], replies = []
  const ctx = {
    flow:'change', month:version.month, state:{}, client,
    step(){}, ask(_,message){ replies.push(message) }, say(_,message){ replies.push(message) },
    setClient(value){ctx.client = value},
    async api(path, body) {
      calls.push({path,body})
      if (body) throw Error('未预期的写操作 ' + path)
      if (path.endsWith('/rules')) return [version]
      if (path.endsWith('/drafts')) return []
      throw Error('未预期的请求 ' + path)
    },
    ...overrides,
  }
  return { calls, replies, send:(text, files=[]) => handleRules({...ctx,text,files}) }
}

test('建档意图、模糊输入或单独点击确认不会创建公司', async () => {
  const { calls, send } = prepare({flow:'setup',client:null})
  await send('新建公司')
  await send('帮我新建一家公司')
  await send('确认建档')
  await send('上传薪资制度')
  assert.deepEqual(calls, [])
})

test('公司已存在时沿用原档案，不向模型发送建档指令', async () => {
  let selected
  const { send } = prepare({flow:'setup',client:null,model:true,
    setClient(c){selected = c},
    async api(path, body) {
      assert.equal(body, undefined)
      return path === '/clients' ? [client] : []
    }
  })
  await send('新建公司 测试客户')
  assert.deepEqual(selected,client)
})

test('变更取新金额，不将原价当成新价；拒绝错误月份和非月初调整', async () => {
  const run = []
  const {send} = prepare({async message(agent,intent,fields) {
    run.push([agent,intent,fields])
    return { questions:['请核实适用范围'] }
  }})
  await send('2026 年 9 月 1 日起，夜餐改为 18 元')
  await send('8 月 15 日起，夜餐改为 18 元')
  await send('夜餐补助多少元？')
  await send('从 8 月 1 日起，每夜班补助从 15 元改为 18 元')
  assert.equal(run.length,1)
  assert.deepEqual(run[0].slice(0,2),['gui','rules'])
  assert.match(run[0][2].text,/^夜餐补助改为每班 18 元/)
})

test('提交审核必须明确确认最新、无疑问的整版草稿', async () => {
  const draft = { id:'draft', status:'draft', base_version:'v1', month:version.month, updated:'2',
    questions:['核实标准'], revision:1, rule:{...rule,night_rate:18},
    changes:{night_rate:{before:15,after:18}}, source:'通知' }
  const sent = [], receipts = []
  const {send} = prepare({onSubmitted:r=>receipts.push(r),async api(path,body) {
    if (path.endsWith('/drafts')) return [draft]
    if (body) {
      sent.push(body)
      return {id:'review-v2',month:version.month,status:'pending',base_version:'v1'}
    }
    return [version]
  }})
  await send('继续核对规则')
  await send('确认整版并提交审核')
  draft.questions = []
  draft.revision++
  await send('确认整版并提交审核')
  assert.equal(sent.length,0)
  assert.deepEqual(receipts,[])
  await send('确认整版并提交审核')
  assert.equal(sent.length,1)
  assert.deepEqual(receipts,[{id:'review-v2',name:client.name,month:version.month,change:true}])
  assert.equal(sent[0].draft_revision,2)
  assert.deepEqual(sent[0].verified.sort(), Object.keys(rule).sort())
})

import {templateAttachment,templatePrompt} from './ruleTemplates.js'
const settings={kind:'monthly',jobs:[{job:'专员',pay:'4300'}],minimum:'2400',divisor:'21.75',night:'25'}

test('通用模板只带入本公司填写的岗位和金额，基础月薪不沿用夜餐补助',()=>{
  const basic=templateAttachment(settings)
  assert.deepEqual(basic.rule.base,{'专员':'4300'})
  assert.equal(basic.rule.night_rate,0)
  assert.equal(templateAttachment({...settings,kind:'night'}).rule.night_rate,'25')
  assert.deepEqual(Object.keys(basic.rule).sort(),Object.keys(rule).sort())
  assert.throws(()=>templateAttachment({...settings,minimum:''}))
  assert.throws(()=>templateAttachment({...settings,divisor:'0'}))
  assert.throws(()=>templateAttachment({...settings,jobs:[...settings.jobs,{job:' 专员 ',pay:'5500'}]}))
  assert.throws(()=>templateAttachment({...settings,kind:'night',night:'-3'}))
})

test('首次建档无制度时可从上传窗使用通用规则，发送后只保存首版草稿',async()=>{
  const writes=[],options=[],agents=[]
  const {send}=prepare({flow:'setup',ask(_,text,hints){options.push(...hints||[])},
    step(agent){agents.push(agent)},
    async api(path,body){
      if(!body)return []
      writes.push(path)
      return {...body,id:'test',revision:1,changes:{base:{after:body.rule.base}}}
    }})
  await send('继续核对规则')
  assert.ok(!options.includes(templatePrompt))
  assert.deepEqual(writes,[])
  await send('',[templateAttachment(settings)])
  assert.deepEqual(writes,['/clients/sample/drafts'])
  assert.deepEqual(agents.slice(-2),['wen','gui'])
  assert.ok(options.includes('确认整版并提交审核'))
})

test('已有规则或草稿时不允许通用模板覆盖',async()=>{
  for(const published of [true,false]){
    const {send,replies}=prepare({flow:'setup',async api(path,body){
      assert.equal(body,undefined)
      if(path.endsWith('/rules'))return published?[version]:[]
      return published?[]:[{id:'test',status:'draft',month:version.month,base_version:null}]
    }})
    await send('',[templateAttachment(settings)])
    assert.match(replies.at(-1),/已有制度/)
  }
})

function localDraft(id='file'){
  return {id:'first',status:'draft',revision:1,source:'岗位.xlsx',month:version.month,rule:{base:{专员:'4300'}},
    changes:{base:{after:{专员:'4300'}}},questions:['适用的月最低工资是多少？'],
    extraction:{method:'local',document:id,clauses:[],conflicts:{}}}
}

test('小文交接后小规直接保存草稿，未提交、不提示选模板',async()=>{
  const state={},writes=[],messages=[],options=[],stages=[]
  const {send}=prepare({flow:'setup',state,say(_,text,details){messages.push(details)},
    step:(agent,label,files,scene)=>{if(scene)stages.push([agent,scene.phase])},
    ask(_,text,hints){options.push(...hints||[])},
    async api(path,body){
      if(!body)return []
      writes.push(path)
      if(path.endsWith('/document/import')){
        assert.equal(body.getAll('documents').length,2)
        return {id:'file',originals:[],scans:0,sections:[{name:'岗位.xlsx',title:'工资',text:'专员 4300'}],jobs:settings.jobs}
      }
      assert.deepEqual(body,{month:version.month})
      return localDraft()
    }})
  await send('',[new File(['test'],'岗位.xlsx'),new File(['test'],'补充.pdf')])
  assert.deepEqual(writes,['/clients/sample/document/import','/clients/sample/documents/file/local-draft'])
  assert.deepEqual(stages.slice(-4),[['wen','deliver'],['gui','receive'],['gui','drafting'],['gui','review']])
  assert.ok(!options.includes(templatePrompt))
  assert.match(messages[0].details,/专员 4300/)
  assert.match(messages[1].details,/岗位底薪/)
  assert.equal(state.document,undefined)
  assert.equal(state.seenRule.id,'first')
})

test('接续已有整理稿不重传文件，交接失败可重试，只有资料不足才提示通用规则',async()=>{
  let tries=0
  const prompts=[]
  const {send}=prepare({flow:'setup',ask:(_,text,hints)=>prompts.push(hints),async api(path,body){
    if(!body)return path.includes('/events')?[{action:'wen.document',target:'stored'}]:[]
    assert.equal(path,'/clients/sample/documents/stored/local-draft')
    if(!tries++)throw Error('暂时不可用')
    return {insufficient:true}
  }})
  await send('继续核对规则')
  assert.deepEqual(prompts[0],['继续核对规则'])
  await send('继续核对规则')
  assert.deepEqual(prompts[1],[templatePrompt])
})

test('新建公司按转换结果展示原文、同岗差异与可下载的整理稿',async()=>{
  const sample={name:'标准.xlsx',title:'薪资',text:'工程师　5600'}
  const jobs=[{job:'工程师',pay:''},{job:'文员',pay:'4200'}]
  const scenes=[],answers=[]
  const {send}=prepare({flow:'setup',step:(_,label,files,scene)=>{if(scene)scenes.push(scene)},
    say:(agent,text,data)=>answers.push({agent,text,data}),
    api:async(path,body)=>!body?[]:path.endsWith('local-draft')?localDraft('sheet'):{id:'sheet',sections:[sample],originals:[],jobs,scans:0}})
  await send('',[new File(['sample'],sample.name)])
  assert.deepEqual(scenes.map(s=>s.phase),['read','text','fields','check','save','deliver','receive','drafting','review'])
  assert.equal(scenes[1].sample.text,sample.text)
  assert.deepEqual(scenes[3].conflicts,[jobs[0]])
  assert.match(answers[0].text,/交给小规/)
  assert.equal(answers[0].data.report.path,'/clients/sample/files/document/sheet')
  assert.equal(answers[0].data.report.filename,'薪酬制度整理稿.docx')
})

test('小文无匹配岗位时不展示核对通过，转换失败时不生成交付记录',async()=>{
  const scenes=[],reports=[]
  let failed=false
  const {send}=prepare({flow:'setup',step:(_,label,files,scene)=>{if(scene)scenes.push(scene.phase)},
    say:(_,text,data)=>reports.push(data.report),
    async api(path,body){
      if(!body)return []
      if(failed)throw Error('无法读取')
      if(path.endsWith('local-draft'))return {insufficient:true}
      return {id:'note',sections:[{name:'制度.txt',text:'节假日'}],originals:[],jobs:[],scans:0}
    }})
  const files=[new File(['note'],'制度.txt')]
  await send('',files)
  assert.deepEqual(scenes,['read','text','missing','save','deliver','receive'])
  failed=true
  scenes.length=0
  await assert.rejects(send('',files),/无法读取/)
  assert.deepEqual(scenes,['read'])
  assert.equal(reports.length,1)
})

test('建档多份大表一次发送，分段查看，跨段按文件计数且只提供一份整理稿',async()=>{
  const files=['工资.xlsx','工资.xlsx','费用.xlsx','规则.docx'].map((name,i)=>new File([String(i)],name))
  const sections=[0,0,1,2,3].map(i=>({file_index:i,name:files[i].name,title:'正文',text:'甲'.repeat(6000)}))
  const reports=[],requests=[]
  const {send}=prepare({flow:'setup',say:(_,text,data)=>reports.push({text,data}),
    async api(path,body){
      if(!body)return []
      if(path.endsWith('local-draft'))return {insufficient:true}
      requests.push(path)
      assert.deepEqual(body.getAll('documents').map(f=>f.name),files.map(f=>f.name))
      return {id:'combined',sections,originals:[],jobs:[],scans:0}
    }})
  await send('',files)
  assert.deepEqual(requests,['/clients/sample/document/import'])
  assert.equal(reports.length,1)
  assert.match(reports[0].text,/已整理 4 份文件/)
  assert.equal(reports[0].data.parts.length,5)
  assert.equal(reports[0].data.report.path,'/clients/sample/files/document/combined')
})

test('只在明确指定上一份时回到前一份整理稿',async()=>{
  const used=[]
  for(const text of ['小规用上一份整理稿起草规则','继续核对规则']){
    const {send}=prepare({flow:'setup',async api(path,body){
      if(!body)return path.includes('/events')?['earlier','latest'].map(target=>({action:'wen.document',target})):[]
      used.push(path)
      return localDraft()
    }})
    await send(text)
  }
  assert.deepEqual(used,['/clients/sample/documents/earlier/local-draft','/clients/sample/documents/latest/local-draft'])
})

function localReview(){
  const draft={...localDraft(),base_version:null}, changes=[],answers=[]
  draft.questions=['各地市分别执行哪个月最低工资标准？','月工资按多少天折算？','目前算薪只支持按岗位配置底薪，按员工逐人取值的要求已记录，暂不能送审。']
  draft.resolutions=[{note:'按员工明细取值'}]
  const {send}=prepare({flow:'setup',ask(_,text,options){answers.push({text,options})},
    async api(path,body){
      if(path.endsWith('/rules'))return []
      if(!body)return [structuredClone(draft)]
      changes.push(body)
      Object.assign(draft.rule,body.rule)
      draft.questions=body.questions
      draft.revision++
      return structuredClone(draft)
    }})
  return {send,answers,changes,draft}
}
test('旧草稿回答八月、7月先澄清参考月份，明确城市统一及金额后才保存',async()=>{
  const {send,answers,changes}=localReview()
  await send('继续核对规则')
  assert.doesNotMatch(answers.at(-1).text,/哪个月/)
  await send('8月')
  assert.match(answers.at(-1).text,/金额/)
  await send('7月')
  assert.match(answers.at(-1).text,/参考/)
  await send('参考2026年7月的标准')
  await send('2500元')
  assert.equal(changes.length,0)
  assert.ok(answers.at(-1).options.includes('各地统一为2500元'))
  await send('各地统一为2500元')
  assert.equal(changes.length,1)
  assert.equal(changes[0].month,'2026-08')
  assert.equal(changes[0].rule.minimum,'2500')
  assert.match(changes[0].resolution,/2026-07/)
  assert.match(answers.at(-1).text,/折算/)
  await send('7月')
  await send('31.5天')
  await send('按21.75天折算')
  assert.equal(changes[1].rule.divisor,'21.75')
  await send('按员工明细取值')
  await send('确认提交审核')
  assert.equal(changes.length,2)
})
test('不猜金额、单位或地区，三次失败停止循环，进度查询不写草稿',async()=>{
  const {send,answers,changes}=localReview()
  await send('继续核对规则')
  for(const x of ['八月','七月','7月'])await send(x)
  assert.match(answers.at(-1).text,/先停/)
  await send('参考当月标准')
  await send('各地标准不同')
  assert.match(answers.at(-1).text,/无法分别/)
  for(const x of ['2500','8天','统一为2500元吗？','已核实第1项，8月','切换到7月','为什么不能继续','现在还缺什么','稍后处理','刚刚已经确认了什么'])await send(x)
  assert.match(answers.at(-1).text,/按员工明细取值/)
  assert.equal(changes.length,0)
})
test('建档时分离公司名称和企业员工人数',async()=>{
  let created
  const {send}=prepare({client:null,flow:'setup',api:async(path,body)=>{
    if(!body)return []
    created=body
    return {...body,id:'c1'}
  }})
  await send('新建公司 松林设计有限公司，员工人数 128 人')
  assert.deepEqual(created,{name:'松林设计有限公司',employee_count:128})
})
test('变更规则未识别时不重复宣读草稿，暂停和进度查询无写入',async()=>{
  const {send,replies}=prepare()
  await send('改一下')
  await send('改一下')
  await send('改一下')
  assert.match(replies.at(-1),/先停/)
  await send('为什么不能继续')
  assert.match(replies.at(-1),/规则/)
})

test('首版只在送审成功后交接，接口失败不通知、不丢失可重试的草稿',async()=>{
  const draft={id:'d',status:'draft',month:version.month,base_version:null,revision:1,rule,questions:[],changes:{base:{after:rule.base}},source:'样稿'}
  const received=[]
  let fail=true
  const {send}=prepare({flow:'setup',onSubmitted:r=>received.push(r),async api(path,body){
    if(path.endsWith('/drafts'))return [draft]
    if(!body)return []
    if(fail)throw Error('提交失败')
    return {id:'r1',status:'pending',month:version.month,base_version:null}
  }})
  await send('查看草稿')
  await assert.rejects(send('确认整版并提交审核'),/提交失败/)
  assert.deepEqual(received,[])
  fail=false
  await send('确认整版并提交审核')
  assert.deepEqual(received,[{id:'r1',name:client.name,month:version.month,change:false}])
})

import {publishedNames, effectiveRule, ruleDiff, ruleState} from './ruleVersions.js'
import {changeLines} from './raceRules.js'

test('版本号只计算已发布记录，按工资月选择生效版并支持同月再发布',()=>{
  const later={...version,id:'s',updated:'2',month:'2026-09'}
  const sameMonth={...later,id:'new',updated:'4'}
  const records=[sameMonth,{...later,id:'r',status:'returned'},later,{...later,id:'p',status:'pending'},version]
  assert.deepEqual([...publishedNames(records)],[['v1','V1'],['s','V2'],['new','V3']])
  assert.equal(effectiveRule(records,'2026-07'),undefined)
  assert.equal(effectiveRule(records,'2026-08'),version)
  assert.equal(effectiveRule(records,'2026-09'),sameMonth)
  assert.equal(ruleState(sameMonth,version,'2026-08'),'尚未生效')
  assert.equal(ruleState(version,sameMonth,'2026-09'),'历史版本')
})

test('跨版差异只列变动岗位，岗位顺序不产生变更',()=>{
  const old={base:{甲:3000,乙:3500},night_rate:'25',meal_rates:[5,8,8]}
  assert.deepEqual(ruleDiff(old,{...old,base:{乙:3500,甲:3000},meal_rates:[5,8,8]}),{})
  const rows=changeLines(ruleDiff(old,{...old,base:{乙:3500,丙:4800},night_rate:'30'}))
  assert.deepEqual(rows,[['甲 · 底薪','3000 元','未设定'],['丙 · 底薪','未设定','4800 元'],['夜餐补助','25 元/班','30 元/班']])
})

test('文字变更只调用阿岚和小规，读取实际基版，在草稿保存后比对',async()=>{
  const steps=[]
  let saved
  const {send}=prepare({month:'2026-09',step:(who,label,files,scene)=>steps.push([who,scene?.phase]),
    async message(who,intent,input){
      assert.equal(who,'gui')
      assert.equal(input.execute,true)
      saved={id:'s',revision:1,month:'2026-09',base_version:version.id,status:'draft',
        rule:{...rule,night_rate:30},changes:{night_rate:{before:rule.night_rate,after:30}},questions:[]}
      return {draft:saved.id}
    },
    async api(path){return path.endsWith('/rules')?[version]:saved?[saved]:[]}})
  await send('夜餐补助改为每班30元')
  assert.deepEqual(steps.filter(x=>x[1]),[['gui','lookup'],['gui','diff']])
  assert.ok(steps.every(([who])=>['lan','gui'].includes(who)))
})

test('待审核、跨月、局部人员调整、没有生效版均不发起规则写入',async()=>{
  const pending={...version,status:'pending',id:'pending'}
  const run=prepare({api:async(path,body)=>{
    assert.equal(body,undefined)
    return path.endsWith('/rules')?[pending,version]:[]
  }})
  await run.send('夜餐补助改为每班31元')
  assert.match(run.replies.at(-1),/已送审/)
  const other=prepare()
  await other.send('9月1日起夜餐补助改为每班30元')
  assert.match(other.replies.at(-1),/拟生效月/)
  await other.send('仅给前台夜餐补助改为每班50元')
  assert.match(other.replies.at(-1),/无法单独/)
  const empty=prepare({month:'2026-07'})
  await empty.send('夜餐补助改为每班30元')
  assert.match(empty.replies.at(-1),/没有已发布/)
})

test('退回重提保留先前改动、不覆盖旧申请，未返回待审核记录不播放送审成功',async()=>{
  const returned={...version,id:'r',base_version:version.id,status:'returned',rule:{...rule,night_rate:28,safety:422},
    comment:'重新核对',month:'2026-09',updated:'2',source:'九月制度'}
  let draft
  const flights=[]
  const {send,replies}=prepare({month:'2026-09',onSubmitted:v=>flights.push(v),
    async message(_,__,input){assert.equal(input.execute,false);return {proposal:{night_rate:30}}},
    async api(path,body){
      if(path.endsWith('/rules'))return body?{}:[returned,version]
      if(!body)return draft?[draft]:[]
      assert.equal(body.id,undefined)
      draft={...body,id:'draft',status:'draft',revision:1,updated:'3',base_version:version.id,changes:ruleDiff(rule,body.rule)}
      return draft
    }})
  await send('夜餐补助改为每班30元')
  assert.match(draft.source,/退回意见：重新核对/)
  assert.equal(draft.rule.safety,422)
  assert.equal(returned.rule.night_rate,28)
  assert.equal(draft.rule.night_rate,30)
  await send('确认整版并提交审核')
  assert.deepEqual(flights,[])
  assert.match(replies.at(-1),/还没有收到/)
})

test('不能把单岗位或同时涉及多项的要求误写成全公司夜餐单价',async()=>{
  const {send,replies}=prepare()
  const job=Object.keys(rule.base)[0]
  await send(job+'夜餐补助改为每班30元')
  assert.match(replies.at(-1),/无法单独/)
  await send('夜餐改为每班30元，绩效改为800元')
  assert.match(replies.at(-1),/没有保存局部/)
})
