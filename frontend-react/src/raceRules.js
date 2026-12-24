import {intent,contextFor,explain,periodGuard,periodAnswer,questionText,why,remaining,confirmed,later} from './turnGuide.js'
import {effectiveRule,publishedNames} from './ruleVersions.js'
import {templatePrompt} from './ruleTemplates.js'
// 公司建档与薪酬规则共用同一个对话。只缓存用户看过的版本号，提交前重读后端。
const fields = {
  base: '岗位底薪', performance: '绩效基数', quality: '质量考核', safety: '安全考核',
  night_rate: '夜餐补助', divisor: '折算天数', minimum: '最低工资',
  holiday_by_base: '按底薪计算法定加班的岗位', excluded: '不参与年休分摊的岗位',
  tiers: '绩效档位', meal_rates: '三餐标准', leave_calendar: '年休折算', probation: '试用期',
}
const keys = Object.keys(fields)
const confirm = '确认整版并提交审核'
const progress = '查看审核进度'
const review = '继续核对规则'
const change = '夜餐补助改为每班 18 元'
const checklist = '每月算薪需要哪些资料？'
const materialList = '请准备员工主数据和当月的考勤、扣款、用餐、月度指标四张表。如有夜班，请在逐日考勤中标明。照片和凭证可作补充。'

function format(key, value) {
  if (value == null) return '未设定'
  if (key === 'base' && typeof value === 'object')
    return Object.entries(value).map(([job, pay]) => job + ' ' + pay + ' 元').join('、')
  if (key === 'night_rate') return value + ' 元/班'
  if (key === 'divisor') return value + ' 天'
  if (Array.isArray(value)) {
    if (!value.length) return '无'
    if (key === 'tiers' && value.length===1 && value[0]?.[1]===0) return '未启用'
    if (key === 'tiers') return value.map(t => '≥' + t?.[0] + ' 间 ' + t?.[1] + '%').join('、')
    if (key === 'meal_rates') return value.map((v, i) => ['早','午','晚'][i] + '餐 ' + v + ' 元').join('、')
    return value.join('、')
  }
  if (value === 'weekdays') return '仅工作日'
  if (value === 'base_only') return '只发底薪'
  return ['performance','quality','safety','minimum'].includes(key) ? value + ' 元' : String(value)
}

export function describeRule(rule = {}) {
  return keys.map(k => fields[k] + '　' + format(k, rule[k])).join('\n')
}

export function changeLines(changes={}) {
  return Object.entries(changes).flatMap(([key,{before,after}])=>{
    if(key==='base'&&before&&after){
      return [...new Set([...Object.keys(before),...Object.keys(after)])]
        .filter(job=>String(before[job])!==String(after[job]))
        .map(job=>[job+' · 底薪', ...[before[job],after[job]].map(v=>v==null?'未设定':v+' 元')])
    }
    return [[fields[key]||key,format(key,before),format(key,after)]]
  })
}

export function describeChanges(changes = {}) {
  return Object.entries(changes).map(([k, v]) =>
    (fields[k] || k) + '　' + format(k, v.before) + ' → ' + format(k, v.after)
  ).join('\n')
}

async function enroll({ text, api, step, ask, setClient, say, state, files }) {
  if(intent(text)&&!files.length){
    ask('lan',state.companyName?'公司名称还未确认，我没有建档。请核对「'+state.companyName+'」的全称。':'还没有确定公司全称。请先提供公司名称，再上传制度资料。',state.companyName?['确认建档']:[])
    return
  }
  const clean = text.trim().replace(/^[\s“「]|[。”」！!\s]+$/g, '')
  const command = clean.match(/^(?:阿岚[，, ]*)?(?:我想|我要|请|麻烦|帮我|请帮我)?(?:新建|创建|新增|建立)(?:一家|一个)?(?:公司|客户|档案)?[：:\s]*(.*)$/)
  const confirmed = /^(确认建档|确认新建|确认)$/.test(clean)
  let name = confirmed ? state.companyName : (command?.[1] ?? clean).trim()
  if (name) name = name.replace(/^[，,\s]*(?:公司全称|公司名(?:称)?|客户名称|名称|名叫|叫做|叫)(?:是|为|叫|[：: ])*/, '').trim()
  const size=name?.match(/[，,、\s]+(?:公司规模|员工人数|员工总数|在职人数|共计|共)\s*[:：]?\s*([1-9]\d{0,6})\s*人?$/)
  const count=confirmed?state.companyCount:size?Number(size[1]):null
  if(size)name=name.slice(0,size.index).trim()
  const suffix = /(?:公司|厂|工作室|单位|集团|事务所|商行|中心|企业)$/.test(name)
  if (!name || name.length > 100 || /[,，。\n？?！!]/.test(name) ||
      /^(?:公司|客户|建档|新建公司|新公司|一个公司|确认|新客户|使用示例资料|一个|一家|档案)$/.test(name) ||
      /怎么|如何|上传|建档|帮我|^(?:我要|我想|阿岚|请|给我|想要)/.test(name) ||
      (!suffix && /资料|规则|制度|薪资|工资|提交|文件|示例|继续|审批|核对|算薪/.test(name))) {
    delete state.companyCount
    delete state.companyName
    ask('lan', '请告诉我公司全称。我会先核对客户目录，再请小文接收薪酬制度。')
    return
  }
  if (!confirmed && !command && !(files.length && suffix)) {
    state.companyCount=count
    state.companyName = name
    ask('lan', '公司全称是「' + name + '」'+(count?'，员工 '+count+' 人':'')+'吗？如需更正，请直接回复正确名称。' +
      (files.length ? '文件已保留在输入框中，确认建档时一起发送。' : ''), ['确认建档'])
    return
  }
  step('lan', '核对客户目录，检查是否已有同名公司')
  const existing = (await api('/clients')).find(c => c.name.replace(/\s/g, '') === name.replace(/\s/g, ''))
  const client = existing || await api('/clients', count?{name,employee_count:count}:{name})
  setClient(client)
  delete state.companyCount
  delete state.companyName
  say('lan', (existing ? '已找到原档案，沿用' : '已建档') + '「' + client.name + '」。请小文接收资料，小规整理计薪标准。')
  return client
}

export function localStandards(extraction) {
  if(extraction?.method!=='local')return ''
  const sections=extraction.clauses.map(({title,lines})=>title+'\n'+lines.join('\n'))
  const rows=Object.entries(extraction.conflicts).map(([job,values])=>job+'　'+values.join(' / ')+' 元')
  if(rows.length)sections.push('原表底薪差异（待核实）\n'+rows.join('\n'))
  return sections.join('\n\n')
}

function outlineTitles(draft){
  const titles=draft.extraction.clauses.map(group=>group.title)
  if(draft.rule.base)titles.unshift('岗位底薪')
  if(Object.keys(draft.extraction.conflicts).length)titles.push('底薪差异')
  return titles.length?titles:Object.keys(draft.rule).map(k=>fields[k])
}

function showLocalDraft({say,ask},draft,updated){
  const titles=outlineTitles(draft)
  const fieldsSet=keys.filter(k=>draft.rule[k]!=null).map(k=>fields[k]+'　'+format(k,draft.rule[k]))
  const details=[...fieldsSet,localStandards(draft.extraction),'资料来源　'+draft.source,
    ...draft.questions.map((item,i)=>(i+1)+'. '+item),...(draft.resolutions||[]).map(row=>row.note)]
  say('gui',updated?'修改已保存到草稿，工作台已同步。':'我已起草 '+draft.month+' 的计薪标准，整理了'+titles.slice(0,4).join('、')+(titles.length>4?'等内容':'')+'。草稿已同步到工作台。',
    {draft,title:'查看计薪标准草稿及依据',details:details.filter(Boolean).join('\n\n')})
  const q=questionText(draft.questions[0])
  ask('gui',q,q.includes('各地市')?['各地标准不同',remaining,why]:[remaining,confirmed,why])
}

async function handOver(ctx,path,doc){
  const {step,state,ask,api,month,say}=ctx
  if(doc.resuming)say('wen','我把上次整理好的资料直接交给小规。',{
    title:'查看整理稿',report:{label:'下载整理稿',filename:'薪酬制度整理稿.docx',path:path+'/files/document/'+doc.id}
  })
  step('wen','把薪酬制度整理稿交给小规',null,{phase:'deliver',ms:3900})
  step('gui','接收整理稿，逐条核对计薪依据',null,{phase:'receive',ms:2600})
  let draft
  try{
    draft=await api(path+'/documents/'+doc.id+'/local-draft',{month})
  }catch(error){
    return ask('gui','整理稿已经保留，不用重传。'+error.message,[review])
  }
  if(draft.insufficient){
    state.document.insufficient=true
    return ask('gui','我看过整理稿了，暂时没有找到可用的计薪条款或岗位底薪。可以补充薪酬制度，没有制度时也可以用通用规则。',[templatePrompt])
  }
  const titles=outlineTitles(draft)
  step('gui','按资料起草计薪标准',null,{phase:'drafting',titles,ms:3400})
  step('gui','保存规则草稿'+(draft.questions.length?'，列出待核实项':''),null,
    {phase:'review',titles:draft.questions.map(questionText),ms:2600})
  state.hasRules=true
  delete state.document
  return showDraft(ctx,draft)
}

function showDraft({ state, month, say, ask, step, flow }, draft, updated=false) {
  const lines=changeLines(draft.changes)
  const from=state.baseLabel || '原版'
  if(flow==='change'&&draft.base_version){
    step('gui',lines.length?'已对照 '+from+'，找到 '+lines.length+' 项变更':'草稿与 '+from+' 一致',null,
      {phase:'diff',from,count:lines.length,ms:2800})
  }
  const first = !draft.base_version
  const questions = draft.questions || []
  const complete = !questions.length && keys.every(k => draft.rule[k] != null)
  const heading = month + ' 拟生效 · ' + (first ? '首版规则草稿' : '规则变更草稿')
  const source = draft.extraction?.input || draft.source
  state.seenRule = { id:draft.id, revision:draft.revision }
  if(draft.extraction?.method==='local'&&!complete&&questions.length)return showLocalDraft({say,ask},draft,updated)
  say('gui', heading + (first ? '' : lines.length ? ' · '+lines.length+' 项变更' : ' · 与已发布版本一致'), {
    draft, compareFrom:!first?from:null, title: first ? '查看依据' : '查看整版及依据',
    details: [first ? '' : describeRule(draft.rule), source, ...((draft.resolutions || []).map(x => x.note))].filter(Boolean).join('\n\n')
  })
  if (!complete) {
    const issues = questions.map((q, i) => (i + 1) + '. ' + q).join('\n')
    return ask('gui', (issues ? '还有以下内容需要核实。\n' + issues + '\n' : '') +
      '请补充完整规则参数 JSON，或说明要调整的标准。核实后请回复“已核实第 1 项，…”并写明依据。', [review])
  }
  if (!lines.length) return ask('gui', '请告诉我需要调整哪一条，或上传新制度。', [change])
  ask('gui', '请核对整版、依据和生效月份。需要调整可以直接告诉我，确认后我会提交给业务经理。', [confirm, checklist])
}

function readRulesJSON(raw) {
  let obj
  try { obj = JSON.parse(raw.replace(/^\uFEFF/, '')) } catch { throw Error('无法读取规则参数，请检查 JSON 内容。') }
  if (!obj || typeof obj !== 'object' || keys.some(k => obj[k] == null) ||
      Object.keys(obj).some(k => !keys.includes(k))) throw Error('请提供完整的规则参数 JSON，包含岗位底薪、补助、绩效等 13 项。')
  return obj
}

async function receiveMaterials(ctx,path){
  const {api,state,step,say,ask,files}=ctx
  const body=new FormData()
  for(const file of files)body.append('documents',file)
  const names=files.map(file=>file.name)
  step('wen','正在转换 '+files.length+' 份资料',names,{phase:'read',names,ms:3850})
  const {id,sections,jobs,scans,originals}=await api(path+'/document/import',body)
  const name=names.length>1?names[0]+' 等 '+names.length+' 份资料':names[0]
  state.document={id,name,jobs}
  const sources=new Set(sections.map(part=>part.file_index??part.name))
  // The import endpoint returns one completed batch. Animate only what it found.
  const sample=sections.find(part=>part.text.trim())
  if(sample)step('wen','清理文字，按来源整理 '+sections.length+' 段原文',null,
    {phase:'text',sample,ms:4100})
  const conflicts=jobs.filter(job=>job.pay==='')
  if(jobs.length){
    step('wen','提取 '+jobs.length+' 个岗位的底薪记录',null,{phase:'fields',jobs,ms:3100})
    step('wen',conflicts.length?conflicts.length+' 个岗位的底薪有差异，留待核实':'核对同一岗位的底薪标准',null,
      {phase:'check',jobs,conflicts,ms:conflicts.length?4500:3100})
  }else{
    step('wen','未找到可配对的岗位与底薪列',null,{phase:'missing',ms:3000})
  }
  const parts=sections.reduce((n,part)=>n+part.text.length,0)>24000?sections:null
  const details=parts?'':sections.map(part=>'【'+part.name+' · '+part.title+'】\n'+part.text).join('\n\n')
  const links=originals.map(item=>({label:item.name,filename:item.name,path:path+'/files/material/'+item.id}))
  const report={label:'下载整理稿',filename:'薪酬制度整理稿.docx',path:path+'/files/document/'+id}
  step('wen','保存原件和整理稿',null,{phase:'save',count:originals.length,ms:2200})
  const notice=scans?'其中 '+scans+' 页来自影像识别，请对照原件核对。':''
  say('wen','已整理 '+sources.size+' 份文件。'+notice+(state.hasRules?'':'我把整理稿交给小规。'),
    {title:'查看整理稿和原件',details,parts,links,report})
  if(state.hasRules)return ask('gui','我已收到补充资料，原有版本已保留。请告诉我要调整哪一项。',[review])
  return handOver(ctx,path,state.document)
}

async function receiveDoc({ api, state, step, say, ask }, path, file) {
  step('wen', '提取制度中的段落和表格')
  const body = new FormData()
  body.append('document', file)
  const doc = await api(path + '/document', body)
  state.document = { id:doc.id, name:file.name }
  const lines = [...doc.paragraphs, ...doc.tables.flat().map(row => row.join('　'))]
  say('wen', '已保留「' + file.name + '」，读到 ' + doc.paragraphs.length + ' 段文字、' + doc.tables.length + ' 张表。', {
    title:'查看提取内容', details:lines.filter(Boolean).join('\n')
  })
  ask('gui', '请粘贴已脱敏的制度摘录并授权本轮在线分析。原件不会自动发给在线模型。也可以直接上传完整的规则参数 JSON。')
}

function localInstruction(text) {
  // 离线消息接口按“夜班/夜餐”后第一个金额提取，避免把“从 15 元改到 18 元”误读成 15。
  const amounts = [...text.matchAll(/(\d+(?:\.\d+)?)\s*元/g)]
  if (!/夜(?:班|餐)/.test(text) || !amounts.length ||
    /[?？]|多少|为什么|不要|取消|减少|增加|提高|降低|[-负]\s*\d+(?:\.\d+)?\s*元/.test(text)) return null
  const rate = amounts.at(-1)[1]
  if (!/^\d+(?:\.\d{1,2})?$/.test(rate) || amounts.length > 2 ||
      (amounts.length === 2 && !/(?:改|调|涨|降|变|至|到)/.test(text.slice(amounts[0].index, amounts[1].index)))) return null
  return amounts.length === 1 && /夜(?:班|餐).*?\d+(?:\.\d+)?\s*元/.test(text)
    ? text : '夜餐补助改为每班 ' + rate + ' 元。原话：' + text
}

export async function handleRules(ctx) {
  const { state, files, month, flow, step, ask, say, api, model, message } = ctx
  const text = ctx.text.trim()
  let client = ctx.client
  if(!client&&periodGuard(ctx))return
  if (!client && flow === 'setup') client = await enroll(ctx)
  if (!client) {
    if (flow !== 'setup') ask('lan', '请先选择要修改薪酬规则的公司。')
    return
  }
  const path = '/clients/' + client.id
  if (state.ruleScope !== path + month) {
    delete state.seenRule
    delete state.document
    state.ruleScope = path + month
  }
  step('lan', '读取' + client.name + '的规则版本、草稿和审核意见')
  const [versions, drafts] = await Promise.all([api(path + '/rules'), api(path + '/drafts')])
  const base=effectiveRule(versions,month)
  const changing=flow==='change'
  state.baseLabel=base?publishedNames(versions).get(base.id):null
  const current = versions.find(v => v.month === month)
  const pending = versions.find(v => v.status === 'pending')
  const draft = drafts.find(d => d.status === 'draft' && d.month === month &&
    d.base_version === (base?.id ?? null) && (!current || d.updated > current.updated))
  const returned = current?.status === 'returned' && current.base_version === (base?.id ?? null) ? current : null
  state.hasRules=Boolean(versions.length||drafts.some(d=>d.status==='draft'))
  const first=draft?.questions?.[0]||''
  const local=draft?.extraction?.method==='local'
  const minimum=local&&first.includes('最低工资')&&!pending&&!state.document
  const key='rules/'+(draft?.id||pending?.id||base?.id||'new')+'/'+(draft?.revision||0)
  const guidance=contextFor(ctx,key)
  const confirmedNotes=(draft?.resolutions||[]).map(row=>row.note).filter(Boolean)
  const done=draft?'已保存 '+draft.month+' 的规则草稿。'+(confirmedNotes.length?'已记录的答复：'+confirmedNotes.join('；'):'暂时没有新增的核实记录。'):
    pending?'规则已提交，正在等待业务经理审批。':returned?'规则已退回。'+returned.comment:base?'当前执行 '+base.month+' 生效的规则。':'公司已建档，还没有规则草稿。'
  const missing=(draft?.questions||[]).map(questionText)
  const describeMissing=missing.map((q,i)=>(i+1)+'. '+q).join('\n')
  const nextRule=missing.length?questionText(first):draft?'请核对完整草稿和生效月，再决定是否送审。':base||returned?'请说明要调整的规则和新标准。':'请上传薪酬制度或资料。'
  const help=[review,remaining,confirmed]
  const clarify=(reason,next=nextRule,example='',options=help)=>explain(ctx,{agent:'gui',key,done,reason,next,example,options})
  if(periodGuard(ctx,minimum))return
  if(changing&&!pending&&!base&&!draft&&!returned){
    return ask('gui','这个月还没有已发布的计薪规则。请核对生效月，首次制定规则请从新建公司继续办理。',[progress])
  }
  if(changing&&base&&!pending&&!files.length&&!intent(text)&&text!==progress&&!/送审|提交|资料清单|需要哪些资料/.test(text)){
    step('gui','调取 '+state.baseLabel+' · '+base.month+' 生效的计薪规则',null,
      {phase:'lookup',month:base.month,from:state.baseLabel,ms:2400})
  }
  if(!files.length&&intent(text)){
    const mode=intent(text)
    if(mode==='pause')guidance.attempts=0
    const status=guidance.ambiguous?'还没确定你说的'+guidance.ambiguous+'是参考月份还是要新办理的核算月份。':
      pending?'业务经理还没有审批。请等待审批通知。':missing.length?
      '还有 '+missing.length+' 项未解决，暂时不能送审。\n'+describeMissing:nextRule
    return ask(pending?'lan':'gui',mode==='done'?done:mode==='pause'?'先停在这里。'+done:
      (mode==='missing'?'':done+'\n')+status,guidance.ambiguous?['参考'+guidance.ambiguous+'的标准','参考当月标准',later]:pending?[progress]:[review,confirmed,remaining])
  }
  if(!files.length&&minimum&&periodAnswer(text==='参考当月标准'?{...ctx,text:'参考'+month+'的标准'}:ctx,key)){
    guidance.questionShown=true
    return
  }
  const mayStart=flow==='setup'&&!state.hasRules
  const requestFiles=()=>mayStart
    ? ask('wen','请上传制度、表格、图片或压缩包。我整理好就交给小规起草。',[checklist])
    : ask('wen','请上传制度 DOCX 或完整的规则参数 JSON。',[checklist])
  const previousReport=/^(?:请|让)?小规用上一份整理稿起草规则[。！]?$/.test(text)
  if(mayStart&&!files.length&&(previousReport||/^(继续核对规则|继续建档|让小规根据整理稿起草规则|继续起草规则)$/.test(text))){
    // Resume an interrupted handoff, including a document saved by the previous release.
    if(previousReport||!state.document){
      let cursor=0
      const receipts=[]
      while(true){
        const events=await api(path+'/events?after='+cursor)
        if(!events.length)break
        receipts.push(...events.filter(e=>e.action==='wen.document'))
        if(events.length<200)break
        cursor=events.at(-1).seq
      }
      const last=receipts.at(previousReport?-2:-1)
      if(previousReport&&!last)return ask('wen','这家公司没有更早的整理稿。',[review])
      if(last)state.document={id:last.target,name:'薪酬制度整理稿',resuming:true}
    }
    if(state.document)return handOver(ctx,path,state.document)
  }
  const seen = state.seenRule
  const reviewed = draft && seen?.id === draft.id && seen.revision === draft.revision
  if (!files.length && /需要哪些资料|资料清单|要准备什么/.test(text)) {
    return ask(changing?'gui':'wen', materialList, [review])
  }
  if (!files.length && /查看当前规则|现行规则|目前的规则|夜(?:餐|班).*多少/.test(text)) {
    if(!base)return ask('gui','当月还没有已发布规则。',[review])
    return ask('gui',client.name+' · '+state.baseLabel+' · '+base.month+' 起执行',pending?[progress]:[change,review],{
      title:'查看现行规则与依据', draft:base, details:describeRule(base.rule)
    })
  }
  if (pending) {
    return ask('lan', pending.month + ' 的规则已送审，正在等待业务经理处理。' + (files.length ? '本次资料尚未上传。' : ''), [progress, '查看当前规则'])
  }
  if (!files.length && text === progress && current?.status === 'published') {
    return ask('lan', '业务经理已批准，规则从 ' + month + ' 起生效。' + (current.comment && current.comment!=='批准并发布' ? '审批意见为「'+current.comment+'」。' : ''), ['查看当前规则', checklist])
  }
  if (returned && !draft && state.reported!==returned.id) {
    say('lan','业务经理已退回，意见为「'+returned.comment+'」。')
    state.reported=returned.id
  }
  if (!files.length && text === '继续使用原草稿' && draft) {
    delete state.document
    return showDraft(ctx, draft)
  }
  if (!files.length && /^(?:确认整版并提交审核|整版已核对，提交审核|确认提交审核|确认送审|提交审核|确认提交|送审)[。！]?$/.test(text)) {
    if (state.document) return ask('gui','请先核对新制度对应的草稿。',draft?['继续使用原草稿']:[review])
    if(reviewed&&draft.questions.length)return clarify('还有 '+missing.length+' 项待核实，我没有提交。',nextRule,'可以查看全部未解决项，再逐一补充。')
    if (!reviewed || !changeLines(draft.changes).length) {
      if (draft) {
        say('gui', '请先核对最新草稿。')
        return showDraft(ctx, draft)
      }
      return ask('gui', '当前没有可送审的草稿，请先提交制度或说明调整要求。')
    }
    if(keys.some(k=>draft.rule[k]==null))return ask('gui','计薪标准还不完整，我没有提交。请先补齐缺少的项目。',[review])
    step('gui', '复查草稿版本、整版字段和未解决问题',null,changing?{phase:'verify',ms:2250}:null)
    const submitted = await api(path + '/rules', { draft:draft.id, draft_revision:draft.revision, month,
      rule:draft.rule, verified:keys, source:draft.source, questions:[] })
    if(submitted?.status!=='pending'||!submitted.id)return ask('lan','还没有收到待审核版本，请先查看审核进度。',[progress])
    delete state.seenRule
    ctx.onSubmitted?.({id:submitted.id, name:client.name, month:submitted.month, change:!!submitted.base_version})
    return ask('lan', client.name + ' ' + month + ' 的规则已提交给业务经理，正在等待审核。', [progress])
  }

  const save = async (rule, questions, resolution) => {
    const source = draft?.extraction ? draft.source : [draft?.source || returned?.source,
      !draft&&returned?.comment?'退回意见：'+returned.comment:'',
      state.document?.name, resolution].filter(Boolean).join('\n')
    const body = { month, source, rule, questions, resolution }
    if (draft) Object.assign(body, { id:draft.id, revision:draft.revision })
    else if (returned) body.rule = { ...returned.rule, ...rule }
    step('gui', '保存草稿，核对整版规则并比对差异')
    const updated = await api(path + '/drafts', body)
    state.hasRules=true
    delete state.document
    return showDraft(ctx, updated, true)
  }

  if (files.length) {
    if (flow==='setup' && !files.some(f=>f.kind==='rule-template') &&
        (files.length>1 || !/\.json$/i.test(files[0].name)))return receiveMaterials(ctx,path)
    if (files.length !== 1) return ask('wen', '请一次发送一份制度 DOCX 或规则参数 JSON。月度表格在算薪时提交。')
    const file = files[0]
    if (file.kind==='rule-template') {
      if (!mayStart || state.document&&!state.document.insufficient) return ask('gui','已有制度、草稿或历史版本。请先核对现有内容，再告诉我需要调整的项目。',[review])
      step('wen','核对模板中的岗位、底薪和补助')
      say('wen','已核对「'+file.name+'」，共 '+Object.keys(file.rule.base).length+' 类岗位。我把资料交给小规。')
      return save(file.rule, [], '建档时选用「'+file.name+'」，岗位与金额由经办人核对。')
    }
    if (/\.docx$/i.test(file.name)) return receiveDoc(ctx, path, file)
    if (!/\.json$/i.test(file.name)) return ask('wen', '当前步骤支持制度 DOCX 或完整的规则参数 JSON。月度表格在算薪时提交。')
    if (file.size > 12000000) throw Error('规则参数文件超过 12 MB。')
    step('wen', '读取规则参数，核对岗位及计薪项目')
    const rule = readRulesJSON(await file.text())
    say('wen', '已读取「' + file.name + '」，共 ' + Object.keys(rule.base).length + ' 类岗位。')
    return save(rule, draft?.questions || [], '参数来自 ' + file.name)
  }

  if (!ctx.client || text === review || /^(查看审核进度|查看草稿|继续建档|变更规则|修改规则|修改薪资规则|新建公司|确认建档|查看整版规则)$/.test(text)) {
    if (draft) return showDraft(ctx, draft)
    if (returned) say('gui', '这是退回版本。'+(returned.comment||''), {title:'查看退回规则', draft:returned, details:describeRule(returned.rule)})
    if(changing&&base&&!returned)return ask('gui','我已调出 '+state.baseLabel+'，从 '+base.month+' 起执行。'+
      (base.rule.night_rate!=null?'夜餐补助为每班 '+base.rule.night_rate+' 元。':'')+'请告诉我要调整哪一项。',[change,checklist],{
        title:'查看现行规则与依据', draft:base, details:describeRule(base.rule)
      })
    return (base || returned) ? ask('gui', '请告诉我需要调整的项目和新标准。', ['查看当前规则', change])
      : requestFiles()
  }

  const date = text.match(/(?:(20\d\d)\s*[-年/.]\s*)?(\d{1,2})\s*月(?:\s*(\d{1,2})\s*[号日])?/) ||
    text.match(/(20\d\d)-(\d\d)(?:-(\d\d))?/)
  if (date && (date[1] || month.slice(0,4)) + '-' + date[2].padStart(2, '0') !== month)
    return ask('gui', '当前生效月为 ' + month + '，与指令不一致。请先切换到目标月份，再告诉我需要调整的内容。')
  if ((date?.[3] && Number(date[3]) !== 1) || /下个?月|本月中旬|月底/.test(text))
    return ask('gui', '规则按月生效。请选择生效月份，再按该月 1 日起执行的标准说明。')

  if(draft&&!reviewed&&!state.document&&(!guidance.questionShown||seen)){
    say('gui',seen?'草稿已经更新，本次回答没有写入。请核对最新版本。':'我先核对这份草稿，本次回答还没有写入。')
    return showDraft(ctx,draft)
  }
  if((reviewed||guidance.questionShown) && local && first&&!state.document){
    const pay=text.match(/^(.{1,30}?)(?:的)?底薪(?:统一)?(?:为|按|是|改为|定为|[：: ])*([1-9]\d{0,8}(?:\.\d{1,2})?)\s*元?[。！]?$/)
    if(pay&&first.includes('底薪')&&(!Object.keys(draft.extraction.conflicts).length||
        Object.hasOwn(draft.extraction.conflicts,pay[1].trim()))){
      const base={...draft.rule.base,[pay[1].trim()]:pay[2]}
      const remaining=Object.keys(draft.extraction.conflicts).filter(name=>!Object.hasOwn(base,name))
      const next=draft.questions.slice(1)
      if(remaining.length)next.unshift('还有 '+remaining.length+' 个岗位需要核实。'+remaining[0]+'的底薪是多少？')
      if(!next.length)next.push('请补充其余考核、补助和试用期标准。')
      return save({base},next,text)
    }
    if(first.includes('底薪')&&!first.includes('暂不能送审')&&/^(按人|按员工明细|按个人|按原表|按每个人)(取值|计算|执行|来算)?[。！]?$/.test(text)){
      const next=draft.questions.slice(1)
      next.push('目前算薪只支持按岗位配置底薪，按员工逐人取值的要求已记录，暂不能送审。')
      say('gui','已理解你要按员工明细取值。当前只能按岗位计算底薪，这会阻止送审。我会先记录要求，其他条款可以继续核对。')
      return save({},next,first+' '+text)
    }
    if(minimum&&guidance.ambiguous)return clarify('还没有确定最低工资标准的参考月份，草稿未修改。','请选择参考月份，或切换核算月份。','月份和金额是两项不同的信息。',['参考'+guidance.ambiguous+'的标准','参考当月标准',later])
    if(minimum&&/各地标准不同|各地不同|不统一|分城市|按地区|各地市不同/.test(text)){
      return clarify('当前算薪只能使用一个月最低工资金额，无法分别应用各城市的标准。我没有用一个数覆盖其他城市。','草稿可以保留，分城市标准支持前无法按这项要求送审。','可先核对已确认内容，不必反复输入金额。',[confirmed,remaining,later])
    }
    const number=text.match(/^(?:各地市?|所有城市|全公司)?(?:均|统一)?(?:按|执行|采用)?(?:月最低工资|最低工资|月工资|月折算天数|每月)?(?:标准)?(?:统一)?(?:折算|按|为|是|[:：])?\s*(\d{1,9}(?:\.\d{1,2})?)\s*(元|天)(?:折算)?[。！]?$/)
    const field=minimum?'minimum':first.includes('折算')?'divisor':null
    if(number&&field&&Number(number[1])>0&&(minimum?number[2]==='元':number[2]==='天'&&Number(number[1])<=31)){
      if(minimum&&first.includes('各地')&&!/统一|均|所有城市|全公司/.test(text)){
        return ask('gui','收到 '+number[1]+' 元。当前只能设置一个金额，请确认是否所有城市统一执行。我还没有写入。',['各地统一为'+number[1]+'元','各地标准不同',later])
      }
      const next=draft.questions.slice(1)
      if(!next.length)next.push('请补充其余考核、补助和试用期标准。')
      const ref=minimum&&guidance.reference?'参考 '+guidance.reference+' 的标准，':''
      return save({[field]:number[1]},next,questionText(first)+' '+ref+text)
    }
    if(minimum)return clarify('还缺每月的最低工资金额，月份或没有单位的数字不能直接计入工资。',questionText(first),'请写明金额并带上“元”。各地标准不同时，我会说明当前限制。',['各地标准不同',remaining,later])
    if(field==='divisor')return clarify('月工资折算需要一个大于 0 且不超过 31 的天数。','请在数字后写“天”，最多保留两位小数。','例如“按 21.75 天折算”，请以实际制度为准。')
    if(first.includes('暂不能送审'))return clarify('按员工逐人取值的要求已记录。当前只能按岗位配置底薪，我没有改成统一金额。','草稿已保留，逐人底薪受支持之前无法按这个要求送审。','可以先查看已记录的答复。',[confirmed,later])
    if(first.includes('底薪'))return clarify('还没有确认具体岗位对应的底薪，不能推断金额。','请写明岗位和底薪金额。逐人取薪目前只能记录要求，不能送审。','可按“岗位名称＋底薪＋金额＋元”的格式回复。')
  }
  const answer = text.match(/^已核实第\s*(\d+)\s*项[，,：:\s]+(.+)$/s)
  if (answer && draft) {
    const i = Number(answer[1]) - 1
    if (!reviewed || !draft.questions[i] || !answer[2].trim())return clarify('这条答复无法匹配当前草稿的待核实项。')
    if(local&&/最低工资|折算|底薪|暂不能送审/.test(draft.questions[i]))return clarify('这里需要明确的计薪标准，不能用一句“已核实”代替。')
    return save({}, draft.questions.filter((_, n) => n !== i), draft.questions[i] + '：' + answer[2])
  }

  if (state.document && model) {
    step('gui', '根据已授权的脱敏摘录提取规则，核对引用和疑问')
    const doc = await api(path + '/documents/' + state.document.id + '/rules', {
      month, redacted_text:text, cleared:true
    })
    delete state.document
    return showDraft(ctx, doc)
  }
  const instruction = model ? text : localInstruction(text)
  if (!instruction || (!base && !draft && !returned && !model)) {
    if(draft||base||returned)return clarify('我没有识别到可以直接写入的调整内容，现有规则没有改动。',missing.length?nextRule:'可以说明每班夜餐补助的新金额，其他规则请提供完整的规则参数。','例如“夜餐补助改为每班 … 元”，请填写实际金额。')
    return requestFiles()
  }
  if(changing&&!model&&(/仅限|只给|仅给|仅对|仅向|限于|部分员工|指定人员|只对|仅适用|只适用|个别员工|只调整.{1,12}岗位|试用期也|包含试用期/.test(text)||
      Object.keys(base?.rule?.base||{}).some(job=>text.includes(job)))){
    return ask('gui','当前夜餐单价会应用到整家公司，无法单独调整指定人员。我没有改动规则。',[review])
  }
  if(changing&&!model&&/绩效|折算天数|最低工资|底薪|岗位津贴|加班费|质量考核|安全考核/.test(text)){
    return ask('gui','这条要求还涉及其他计薪项目。当前离线对话只能调整夜餐单价，我没有保存局部修改。请提供完整规则参数。',[review])
  }
  if(changing)step('gui','定位需要修改的条款，保留其他计薪标准')
  const execute = !draft && !returned
  const result = await message('gui', 'rules', { text:instruction, execute })
  if (result.error) throw Error(result.error)
  if (result.draft) {
    const saved = (await api(path + '/drafts')).find(d => d.id === result.draft)
    if (!saved || (saved.base_version??null)!==(base?.id??null)) throw Error('草稿或生效规则已变更，请重新读取。')
    return showDraft(ctx, saved)
  }
  if (!Object.keys(result.proposal || {}).length) return ask('gui', (result.questions || []).join('\n') || '请补充具体的调整标准。')
  const questions = [...new Set([...(draft?.questions || []), ...(result.questions || []).filter(q =>
    q !== '请补充完整的首版制度' || (!draft && !returned))])]
  return save(result.proposal, questions, text)
}
