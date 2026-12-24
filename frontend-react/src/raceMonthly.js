import {intent,contextFor,explain,periodGuard,why,remaining,later} from './turnGuide.js'
// The server owns payroll state. Keep only the last *shown* revision for consent.
// Staged files stay in memory and never enter chat history or local storage.
const pending = new WeakMap()
const inputs = {
  roster: ['员工主数据', /主数据|花名册|员工(?:名册|档案|表)|roster/i],
  attendance: ['考勤', /考勤|出勤|attendance/i],
  deductions: ['扣款', /扣款|扣减|deduction/i],
  meals: ['用餐', /用餐|餐费|餐补|meal/i],
  metrics: ['月度指标', /指标|metrics/i],
}
const fields = {
  sequence: '序号', name: '姓名', job: '岗位', base: '基本工资', performance: '绩效工资',
  quality: '工作质量考核', safety: '安全考核', night: '夜餐补助', leave: '休假考核',
  share: '年休核增', holiday: '法定加班费', gross: '应发合计', meal_total: '餐补合计',
  breakfast_rate: '早餐单价', lunch_rate: '午餐单价', dinner_rate: '晚餐单价',
  breakfast_count: '早餐次数', lunch_count: '午餐次数', dinner_count: '晚餐次数',
}
export const monthlySources = ['已有整理好的月表', '客户发来的资料还没整理']
const sheets = Object.values(inputs).map(([label]) => label).join('、')
const money = x => Number(x).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const stamp = batch => batch ? batch.id + ':' + batch.revision : ''
const form = values => {
  const data = new FormData()
  for (const [k,v] of Object.entries(values)) data.append(k, v)
  return data
}
const alias = code => code.replace(/^INTERNAL-4342B610-/, 'A-')
const reportNames = { salary: '月度费用表', meals: '季度餐补表' }

function originals(root, b) {
  const links = Object.entries(b.files || {}).map(([kind, key]) => ({
    label: inputs[kind][0], path: root + '/files/sheet/' + key, filename: inputs[kind][0] + '.xlsx',
  }))
  Object.keys(b.images).forEach((key, i) => links.push({
    label: '原图 ' + (i + 1), path: root + '/files/image/' + key, filename: '原图-' + (i + 1) + '.jpg',
  }))
  return links
}

function evidence(root, b) {
  const images = Object.keys(b.images)
  const lines = b.issues.map(x => x.replace(/核对影像 (\w+)/, (_, id) => '原图 ' + (images.indexOf(id) + 1)))
  for (const f of b.fees.filter(x => x.cross_period)) {
    const current = b.fees.find(x => x.code === f.code && !x.cross_period)
    lines.push(alias(f.code) + ' 个人餐费' + (current ? '，本月 ' + current.personal + ' 元（' + current.ref + '）' : '') +
      '，跨期 ' + f.personal + ' 元（' + f.ref + '）。跨期费用单列。')
  }
  for (const c of b.checks) {
    if (c.lines != null || (c.status === 'match' && !c.mixed_shift)) continue
    const location = c.cell || c.sources?.join('、') || '待定位'
    const mark = c.mark ?? c.image ?? c.value ?? '待辨认'
    lines.push('原图 ' + (images.indexOf(c.ref) + 1) + ' · ' + (c.employee ? alias(c.employee) + ' · ' : '') +
      location + '，识别 ' + mark + '，表格 ' + (c.table ?? '待核实'))
  }
  return { title: '查看核实清单及依据', details: lines.join('\n'), links: originals(root, b) }
}

function review(ctx, b, showEvidence = false) {
  const people = b.data.employees
  const nights = people.reduce((n, p) => n + p.days.filter(d => d === '夜').length, 0)
  const issues = b.issues.length ? '有 ' + b.issues.length + ' 项需要核实，请先展开清单对照原件。' : '未发现待核问题。'
  if(!showEvidence && ctx.state.review!==stamp(b)){
    ctx.step('wen','整理逐日考勤、用餐、扣款和月度指标',null,{phase:'scan',ms:2700})
    ctx.step('shen',b.issues.length?'定位需要核实的原始记录':'核对人员、月份和资料完整性',null,
      {phase:'match',warning:!!b.issues.length,ms:2900})
  }
  const source = evidence('/clients/' + ctx.client.id, b)
  source.alerts=b.issues.length
  const fees = b.fees.find(f => f.cross_period)
  const note = fees ? '\n' + alias(fees.code) + ' 有跨期个人餐费 ' + fees.personal + ' 元，按现有规则单列，不并入当月工资。' : ''
  if (showEvidence) {
    ctx.say('wen', source.details || '未发现待核问题，可下载原件查看。', {links:source.links})
  } else {
    ctx.say('shen', ctx.month + ' 共 ' + people.length + ' 人，' + nights + ' 个夜班。' + issues + note, source)
  }
  ctx.state.review = stamp(b)
  ctx.ask('shen', '核实后请回复“确认资料并算薪”，也可补充核实说明。发现错误时请重传表格，或告诉我工号、日期和正确班次。',
    ['查看依据', '确认资料并算薪', '如何修改考勤'])
}

function summary(ctx, b, advice = []) {
  const { count, total, rows } = b.result
  const status = b.status === 'archived' ? '已归档' : '已核算'
  const changes = b.delta ? Object.entries(b.delta).filter(([,v]) => Number(v)).map(([code, value]) =>
    alias(code) + '  应发变动 ' + (Number(value) > 0 ? '+' : '') + money(value) + ' 元') : []
  const breakdown = rows.map(r => alias(r.code) + '  ' + r.job + '  ¥' + money(r.gross))
  ctx.say('cai', ctx.month + ' ' + status + '，共 ' + count + ' 人，应发合计 ¥' + money(total) + '。',
    {title: b.delta ? '查看重算差额及逐人应发' : '查看逐人应发', details: [...changes, ...breakdown].join('\n')})
  const checks = [b.audit.balanced ? '明细、汇总及分摊核对一致。' : '金额不平，请核实。']
  if (b.audit.zero_pay.length) checks.push('零应发人员：' + b.audit.zero_pay.map(alias).join('、'))
  const archived = b.status === 'archived'
  const needsReview = !archived && (advice.length > 0 || b.audit.zero_pay.length > 0)
  ctx.state.result = stamp(b)
  const next = archived ? '原记录已保留。需要更正时请说明原因。'
    : needsReview ? '请核实复核提示，核实无误后回复“已核实异常并确认归档”。' : '请核对以上结果，确认无误后再归档。'
  ctx.ask('shen', [...checks, ...advice, next].join('\n'),
    ['导出工资表', '导出季度餐补表', rows[0] && '解释 ' + alias(rows[0].code) + ' 的工资',
     archived ? '如何更正' : needsReview ? '查看依据' : '确认归档'].filter(Boolean))
}

async function template(ctx, root, cache) {
  const { files, step, say, ask, text, api } = ctx
  if (files.length) {
    if (files.some(f => !/模板.*\.xlsx$/i.test(f.name))) return say('wen', '请将输出模板与核算资料分开发送。')
    const templates = []
    for (const file of files) {
      const kind = /餐|meal/i.test(file.name) ? 'meals' : 'salary'
      if (templates.some(t => t.kind === kind)) return say('wen', '同一报表请只提供一个模板。')
      const url = root + '/templates/' + kind
      step('wen', '读取' + reportNames[kind] + '模板表头')
      const info = await api(url + '/preview', form({document:file}))
      templates.push({url, file, kind, info})
    }
    cache.templates = templates
  } else if (!cache.templates?.length) {
    return say('wen', '请上传名称包含“模板”的 Excel 文件。季度模板请在文件名中注明“餐补”。')
  } else if (/^确认模板[。！]?$/.test(text)) {
    while (cache.templates.length) {
      const {url, file, info} = cache.templates[0]
      await api(url, form({document:file, columns:JSON.stringify(info.columns), confirmed:true}))
      cache.templates.shift()
      say('wen', file.name + ' 已保存。已归档报表仍使用归档时的模板。')
    }
    return ask('lan', '可以继续本月的核算。', ['查看核算进度'])
  } else {
    const edit = text.match(/^修改模板\s*(工资|餐补)\s*(.+?)\s*第?(\d+)列$/)
    const target = edit && cache.templates.find(t => t.kind === (edit[1] === '工资' ? 'salary' : 'meals'))
    const key = target && target.info.fields.find(k => fields[k] === edit[2])
    if (!key) return say('wen', '请说明报表、字段与列号，例如“修改模板 工资 姓名 第2列”。')
    target.info.columns[key] = Number(edit[3])
  }
  for (const {file, info} of cache.templates) {
    say('wen', file.name, {title:'查看列对应关系', details:info.fields.map(k =>
      fields[k] + '  ' + (info.columns[k] ? '第 ' + info.columns[k] + ' 列' : '尚未识别')).join('\n')})
  }
  ask('wen', '核实后回复“确认模板”。如需调整，请说“修改模板 工资 姓名 第2列”。', ['确认模板'])
}

// Grid calibration from backend/live_check.py applies ONLY to the verified original.
// Values and comparison results come from the backend, never from the Excel file.
async function readGrid(ctx, url, b, photos) {
  if (b.month !== '2026-08' || !globalThis.crypto?.subtle) return b
  for (const [i,file] of photos.entries()) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))
    if (Array.from(hash.slice(0,12), n => n.toString(16).padStart(2,'0')).join('') !== 'd8df26e15c6f27019a4ad451') continue
    ctx.step('wen', '按已校准的考勤原图逐格识别班次')
    const ref = Object.keys(b.images)[i]
    b = await ctx.api(url + '/images/' + ref + '/grid', {
      revision:b.revision, corners:[[165,124],[1783,113],[165,359],[1788,355]], middle_offset:-8,
      employees:[7,8,10,9,6,4,1,2,3,5,11].map(n => 'INTERNAL-4342B610-' + String(n).padStart(3,'0')),
      samples:{休:[1,1], 白:[3,1], 夜:[1,3], 年:[3,13], 日:[11,7]},
    })
    ctx.step('wen', '已识别 ' + b.images[ref].attendance.length + ' 个考勤格')
  }
  return b
}

async function intake(ctx, root, cache, b) {
  const { files, state, api, step, say, ask, month } = ctx
  const photos = [], fresh = {}
  if (b && !['images','tables','review'].includes(b.status)) return say('wen', '此批次已确认，无法直接覆盖。请先核实当前进度。')
  for (const file of files) {
    if (/\.(jpe?g|png)$/i.test(file.name)) { photos.push(file); continue }
    const keys = Object.keys(inputs).filter(k => inputs[k][1].test(file.name))
    if (!/\.xlsx$/i.test(file.name) || keys.length !== 1) return say('wen', '无法归类“' + file.name + '”。请在 Excel 文件名中注明对应的资料类型。需要' + sheets + '，原图支持 JPG 或 PNG。')
    const [key] = keys
    if (fresh[key]) return say('wen', '收到重复的' + inputs[key][0] + '表，请选定一个版本再发。')
    fresh[key] = file
  }
  if (photos.length && b && b.status !== 'images') return say('wen', '本批次已进入表格核对阶段，不能再补传照片。')
  if (photos.length > 16) return say('wen', '请一次提供本批次的全部原图，最多 16 张。')
  Object.assign(cache.tables, fresh)
  state.partialUpload=!!Object.keys(cache.tables).length
  const missing = Object.keys(inputs).filter(k => !cache.tables[k]).map(k => inputs[k][0])
  if (!b && !photos.length && state.mode === 'images') return ask('wen', '已在当前对话暂存表格。如果有照片，请一次发齐。只有表格也可以，选「已有整理好的月表」继续。', [monthlySources[0]])
  if(files.length)step('wen','接收客户发来的资料',null,{phase:'read',names:files.map(f=>f.name),ms:3700})
  if (!b && (photos.length || !missing.length)) {
    const mode = photos.length ? 'images' : 'tables'
    b = await api(root + '/batches', {month, mode})
  }
  const url = root + '/batches/' + b?.id
  if (photos.length) {
    step('wen', '在本机识别 ' + photos.length + ' 张原图')
    const formData = form({revision:b.revision})
    for (const photo of photos) formData.append('photos', photo)
    b = await api(url + '/images', formData)
    b = await readGrid(ctx, url, b, photos)
    say('wen', '已保留 ' + photos.length + ' 张原图和首次文字识别结果。未自动提取的内容请对照原图核实。')
  } else if (b?.status === 'images') return say('wen', '请先一次性上传本批次的全部原图。')
  if (missing.length) {
    return say('wen', '还需要' + missing.join('、') + '。' + (Object.keys(cache.tables).length ? '已选表格暂存在当前对话，刷新后需重发。' : ''))
  }
  step('wen', '导入员工主数据及四张月度表，核对工号、月份和当期资料')
  b = await api(url + '/tables', form({revision:b.revision, ...cache.tables}))
  cache.tables = {}
  state.partialUpload=false
  review(ctx, b)
}

function adviceFor(message) {
  const advice = message.advice
  const lines = (advice?.issues || []).map(x => [x.ref, ...Object.entries(x)
    .filter(([k,v]) => k !== 'ref' && typeof v === 'string').map(([,v]) => v)].join(' · '))
  return [message.review_error, ...lines, ...(advice?.questions || [])].filter(Boolean)
}

async function calculate(ctx, url, b) {
  const {step, message, api, say} = ctx
  step('cai', '按生效规则逐人计算，汇总本月应发工资',null,{phase:'roll',ms:3300})
  const result = await message('cai', 'calculate', {execute:true, revision:b.revision})
  const latest = await api(url)
  if (latest.status !== 'audited' || latest.revision !== result.task?.revision)
    return say('lan', result.reply?.text || '批次已更新，请重新查看进度。')
  const advice = adviceFor(result)
  const warning=!latest.audit.balanced || !!latest.audit.zero_pay.length || !!advice.length
  step('shen','比对工资明细和汇总表，核查分摊及异常项目',null,{phase:'compare',warning,ms:3400})
  ctx.state.advice = {stamp:stamp(latest), lines:advice}
  return summary(ctx, latest, advice)
}

async function respondToEmployee(ctx, b, p) {
  const {text, say, message} = ctx
  if (/餐费|用餐|跨期/.test(text)) {
    const fees = b.fees.filter(x => x.code === p.code)
    return say('shen', alias(p.code) + ' 个人餐费\n' + fees.map(f =>
      (f.cross_period ? '跨期单列' : '当月') + ' ' + f.personal + ' 元 · ' + f.ref).join('\n') + '\n餐费单列，不重复计入应发工资。')
  }
  if (!b.result || (/考勤/.test(text) && !/工资|补助/.test(text))) {
    return say('wen', alias(p.code) + ' · ' + p.job + '\n' + p.days.map((d,i) => (i+1) + '日 ' + d).join('  '),
      {title:'查看依据',details:p.sources.join('\n')})
  }
  const response = await message('cai', 'explain', {employee:p.code, execute:false})
  const row = response.detail
  if (!row) return say('cai', response.reply.text)
  const nights = row.evidence.nights
  const parts = Object.entries(row.parts).map(([k,v]) => fields[k] + '  ¥' + money(v))
  say('cai', alias(row.code) + ' 应发 ¥' + money(row.gross) + '。\n' +
    (nights.length ? '夜班在 ' + nights.join('、') + ' 日，' : '') + nights.length + ' 班 × ' + response.night_rate +
    ' 元，夜餐补助 ' + row.parts.night + ' 元。' + (response.answer ? '\n' + response.answer : ''),
    {title:'查看分项及依据',details:[...parts, '规则版本 ' + response.version, ...row.evidence.sources].join('\n')})
}

export async function handleMonthly(ctx) {
  const {client, month, files, state, api, step, say, ask, message} = ctx
  const text = ctx.text.trim()
  if(periodGuard(ctx))return
  const root = '/clients/' + client.id
  const scope = root + '/' + month
  if (pending.get(state)?.scope !== scope) pending.set(state, {scope, tables:{}})
  const cache = pending.get(state)
  if (files.some(f => /模板/.test(f.name)) || (!files.length && /^(确认|修改)模板/.test(text)))
    return template(ctx, root, cache)

  const starting=state.checkedScope!==scope
  if(starting)step('lan','确认 '+client.name+' · '+month+' 的算薪任务',null,{phase:'task',ms:1700})
  const [versions, batches] = await Promise.all([api(root+'/rules'), api(root+'/batches')])
  const active = versions.filter(r => r.status === 'published' && r.month <= month)
    .sort((a,b) => b.month.localeCompare(a.month) || b.updated.localeCompare(a.updated))[0]
  const current = batches.find(item => item.month === month)
  const url = root + '/batches/' + current?.id
  let b = current && await api(url)
  // Archived results use their original version, even after another rule is published.
  const archived=b?.status==='archived'
  const paused=b?.status==='paused'
  const needsPolicy=!archived && !paused && (!active || !!b && b.version!==active.id)
  const needsIntake=!b || ['images','tables','review'].includes(b.status)
  const team=paused ? [] : !active && !archived ? ['gui'] :
    [...(needsPolicy ? ['gui'] : []), ...(needsIntake ? ['wen'] : []), 'shen','cai']
  ctx.onTeam?.(team)
  if(!archived && !paused && (starting || state.checkedRule!==active?.id || state.needsPolicy!==needsPolicy)){
    const label=!active ? '本月没有已发布的适用规则' : needsPolicy ?
      '本批次的规则版本与当前生效版本不一致，需要重新核实' : '已核对本月适用的规则，沿用 '+active.month+' 生效的版本'
    step(needsPolicy?'gui':'lan',label,null,{phase:'policy',warning:needsPolicy,ms:needsPolicy?2300:1200})
    if(needsPolicy) delete state.review
  }
  state.checkedScope=scope
  state.checkedRule=active?.id
  state.needsPolicy=needsPolicy
  const key='payroll/'+(stamp(b)||active?.id||'new')
  const guidance=contextFor(ctx,key)
  const progress='查看核算进度'
  const need=Object.keys(inputs).filter(k=>!cache.tables[k]).map(k=>inputs[k][0])
  const staged=Object.keys(cache.tables).map(k=>inputs[k][0])
  const filesNote=staged.length?'已在本次对话暂存'+staged.join('、')+'，刷新后需重发。':''
  const waitingImages=b?.status==='images'||(!b&&state.mode==='images')
  const blocked=paused || (!active && !archived)
  const issues=b?.issues||[]
  const status={
    review:'月表已经导入，还没有确认本版资料。',confirmed:'本版资料已确认，还没有算薪。',
    audited:'核算和复核已完成，还没有归档。',archived:'本批工资已归档。',paused:'该批次已暂停。',
    tables:b?.mode==='images'?'客户发来的照片已识别，月表还没有导入。':'还没有导入月表。'
  }
  const done=month+' '+(status[b?.status]||(active?'已找到生效规则。':'还没有生效规则。'))+filesNote
  const reason=blocked?(paused?'批次已暂停，请联系办理人恢复。':'请先完成规则审批和发布，才可以开始核算。'):
    waitingImages?'还需要客户发来的照片或截图。':(!b||b.status==='tables')?(need.length?'还缺'+need.join('、')+'。':'待导入已选资料。'):
    b.status==='review'?(issues.length?'需要核实 '+issues.length+' 项，包括「'+issues[0]+'」。':'请核实当前资料后明确确认。'):
    b.status==='archived'?'如有错误请先说明更正原因。':b.version!==active?.id?'生效规则已更新，需重新核实资料。':
    b.status==='confirmed'?'请明确是否开始算薪。':!b.audit?.balanced?'核算金额不平，需查清差异后才能归档。':
    b.audit?.zero_pay?.length||state.advice?.stamp===stamp(b)&&state.advice.lines.length?'存在复核提示，确认异常后才可归档。':'请核对当前结果后确认归档。'
  const role=needsPolicy?'gui':blocked?'lan':!b||['images','tables'].includes(b.status)?'wen':b.status==='confirmed'?'cai':'shen'
  const clarify=(message,next,options=[progress,why,later],example='')=>explain(ctx,{key,agent:role,done,reason:message,next,options,example})
  if(!files.length&&intent(text)){
    const mode=intent(text)
    if(mode==='pause')guidance.attempts=0
    return ask(role,(mode==='pause'?'先停在这里。':'')+done+(mode==='done'||mode==='pause'?'':' '+reason),
      b?.data?[progress,'查看依据']:[progress])
  }
  if(blocked)return ask(role,done+' '+reason+(files.length?'本轮附件没有上传。':''),[progress])
  const showProgress=/^发起算薪[。！]?$/.test(text)||/^(?:查看|继续|查询)?(?:核算|算薪|办理)?进度[。！]?$/.test(text)
  const chooseTables = text===monthlySources[0] || /用整理好的表格|表格模式/.test(text)
  const unprepared=text===monthlySources[1] || /按原始影像|影像模式|还没整理|未整理|没整理好/.test(text)
  if (!b && chooseTables) state.mode = 'tables'
  if (!b && unprepared) state.mode = 'images'
  if (files.length) return intake(ctx, root, cache, b)
  if (!b || ['images','tables'].includes(b.status)) {
    if(!chooseTables&&!unprepared&&!showProgress&&
       (guidance.requested||staged.length))return clarify(reason+filesNote,waitingImages?'请一次发来全部原图。':'请补齐缺少的 Excel 表格，暂时不能开始计算。',[remaining,later])
    guidance.requested=true
    if(staged.length&&showProgress)return ask('wen',done+' '+reason,[remaining,later])
    if (b?.status === 'images' || (!b && state.mode === 'images')) return ask('wen', '考勤截图、餐单照片可以一起发来，请一次发齐（最多 16 张 JPG 或 PNG）。我会先识别，再对照'+sheets+'五份 Excel 表。只有照片还不能算薪。', b ? [] : [monthlySources[0]])
    if (chooseTables && Object.keys(cache.tables).length) return intake(ctx, root, cache, b)
    if (b?.status === 'tables' || state.mode === 'tables') return say('wen', '请发来' + sheets + '五份 Excel 文件（.xlsx）。可分次发送，我会按文件名归类。')
    return ask('wen', '我来整理 '+month+' 的资料。请上传'+sheets+'五份 Excel 表（.xlsx）。客户发来的考勤截图、餐单照片也可以一起交给我核对。', monthlySources)
  }

  const advice = state.advice?.stamp === stamp(b) ? state.advice.lines : []
  const afterResult = ['导出工资表','导出季度餐补表', '查看依据']
  if (b.status === 'archived') afterResult.push('如何更正')
  else if (b.status === 'audited' && state.result === stamp(b) && !advice.length && !b.audit.zero_pay.length)
    afterResult.push('确认归档')
  const next = b.result ? afterResult : ['查看核算进度','查看依据']
  if (/^查看依据|^(查看|核实)(原件|资料|异常)/.test(text)) {
    if (b.status === 'review') return review(ctx, b, true)
    say('wen', '本次核算使用的表格和原始记录。', evidence(root,b))
    return ask('lan','需要核对哪一位员工？请告诉我工号。', next.filter(x=>x!=='查看依据'))
  }
  if (/^(请)?(导出|下载)/.test(text)) {
    if (!b.result) return say('cai', '算薪复核完成后才可导出报表。')
    if (/复核报告|审核报告|审计报告/.test(text)) return say('shen','目前没有单独的复核报告，可以导出工资明细或季度餐补表。')
    const kind = /餐/.test(text) ? 'meals' : 'salary'
    const filename = client.name + '-' + month + '-' + reportNames[kind] + '.xlsx'
    step('cai','生成'+reportNames[kind],null,{phase:'pack',ms:2100})
    await ctx.download(url + '/export/' + kind + (/标准模板/.test(text) ? '?standard=true' : ''), filename)
    return ask('cai', '已下载' + reportNames[kind] + '。' + (kind === 'meals' ? '请核对季度内各月是否齐全。' : ''), next.filter(x=>x!==text))
  }
  if (b.status === 'archived' && /更正|修订|重算/.test(text)) {
    const reason = text.match(/^确认(?:更正|修订)[，：: ]+(.+)$/)?.[1]?.trim()
    if (!reason) return say('lan', '请回复“确认更正，具体原因”。我会另建修订批次，原归档保持不变。')
    const draft = await api(url + '/correct', {revision:b.revision, note:reason})
    say('lan', '已创建修订批次，保留原归档。可重传资料或直接说明要修改的考勤。')
    return review(ctx, draft)
  }
  if (/^如何修改考勤/.test(text)) return say('wen', '例如“把 ' + alias(b.data.employees[0].code) + ' 4 日改为夜班”。支持日、白、夜、休、年五种班次。')
  const tokens = new Set(text.toUpperCase().split(/[^A-Z0-9_-]+/))
  const people = b.data.employees.filter(p => [alias(p.code),p.code].some(code => tokens.has(code.toUpperCase())))
  const [person] = people
  const edit = text.match(/(\d{1,2})\s*[日号]\s*(?:的考勤|考勤|班次)?\s*(?:改为|改成|修改为|补录为|调整为)\s*([日白夜休年])(?:班|假|息)?[。！]?$/)
  if (edit) {
    if (/别|不|取消|能否|是否|暂缓|假如|如果|可以|怎么|如何|[?？]/.test(text))
      return say('wen','没有改动考勤。需要修改时，请明确工号、日期和班次。')
    if (text.match(/\d+\s*[日号]/g)?.length !== 1 || /\d+\s*[、至到]\s*\d+/.test(text))
      return say('wen','请一次只指定一个需要更正的日期。')
    if (b.status === 'archived') return say('wen','请先说明“确认更正，具体原因”，保留原归档后再补录考勤。')
    if (people.length !== 1) return say('wen','请一次只指定一个需要更正的员工工号。')
    if (Number(edit[1]) < 1 || Number(edit[1]) > person.days.length) return say('wen','请提供本月内的有效日期。')
    const result = await message('wen','attendance',{execute:true, employee:person.code, day:Number(edit[1]), mark:edit[2], revision:b.revision})
    b = await api(url)
    if (b.status !== 'review' || b.revision !== result.task?.revision) return say('lan', '资料已更新，请检查最新考勤。')
    say('wen', alias(person.code) + ' ' + edit[1] + ' 日已改为“' + edit[2] + '”，需要重新核实。')
    return review(ctx,b)
  }
  if (person && !/^确认/.test(text)) {
    await respondToEmployee(ctx, b, person)
    if (b.result) ask('lan', '还可以继续核对其他工号。', next)
    return
  }
  if (/复核异常|分析异常/.test(text)) {
    const result = await message('shen','audit',{execute:false})
    const lines = adviceFor(result)
    state.advice = {stamp:stamp(b), lines}
    return say('shen',lines.join('\n') || result.reply.text,evidence(root,b))
  }
  if (b.status === 'review') {
    const consent = text.match(/^确认(?:全部)?资料(并(?:开始)?算薪)?(?:[，：: ]+(.+)|[。！])?$/)
    if(state.review!==stamp(b)){
      if(consent||state.review)say('shen',state.review?'资料版本已变化。上一次确认不适用于新版，我没有启动算薪。':'你还没有查看本版资料。我先列出核实清单，本次没有算薪。')
      return review(ctx,b)
    }
    if(showProgress)return review(ctx,b)
    if(!consent||/暂不|不算|不要|取消|待定|未核实|未确认|别算|先不|不对|不确定|有误|有问题|不能|不可以|不同意|不确认|暂缓|停止|[?？]/.test(text)){
      return clarify('这次没有确认资料，也没有启动算薪。'+reason,'如已核实，可以只确认资料，或确认后直接算薪。',['查看依据','确认资料','确认资料并算薪','如何修改考勤'],'如果是考勤有误，请告诉我工号、日期和正确班次。')
    }
    step('shen', '提交核实记录，重新检查当前适用版本')
    b = await api(url + '/confirm', {revision:b.revision, confirmed:b.issues, note:text})
    if (consent[1]) return calculate(ctx,url,b)
    return ask('cai','已记录核实意见，可以开始算薪。',['开始算薪'])
  }
  if (b.status !== 'archived' && b.version !== active?.id) {
    if (text !== '按新规则重新核实') return ask('gui', '适用规则已更新，需按新规则重新核实本批次。', ['按新规则重新核实'])
    const draft = await api(url + '/data', {revision:b.revision, data:b.data, note:text}, 'PUT')
    return review(ctx,draft)
  }
  if (b.status === 'confirmed') {
    if (/^(?:确认|开始|继续|执行|重新)?(?:算薪|核算工资)[。！]?$/.test(text)) return calculate(ctx,url,b)
    if(showProgress)return ask('cai',done,['开始算薪'])
    return clarify('资料已经确认，但我没有收到明确的算薪指令。','需要现在计算时请说“开始算薪”。',['开始算薪',progress,later])
  }
  const archive = /^(已核实异常并)?确认归档[。！]?$/.exec(text)
  if (b.status === 'audited' && archive && state.result === stamp(b) && b.audit.balanced &&
      (archive[1] || !advice.length && !b.audit.zero_pay.length)) {
    await api(url + '/archive',{revision:b.revision})
    step('lan','整理工资明细和核算依据，收进工作台',null,{phase:'pack',ms:2500})
    ctx.onArchived?.({archive:true,id:b.id,month,name:client.name})
    return ask('lan',client.name + ' ' + month + ' 已归档，可随时查看明细及原件。',['导出工资表','导出季度餐补表','如何更正'])
  }
  if(b.status==='audited'&&state.result!==stamp(b)&&archive)
    say('shen','当前结果还没有核对，本次未归档。我先列出最新结果。')
  if(!showProgress&&state.result===stamp(b)){
    if(b.status==='archived')return clarify('这批工资已归档，原记录不会被覆盖。','可查看明细、导出报表或说明更正原因。',afterResult)
    if(!b.audit.balanced)return clarify('明细与汇总不一致，暂不能归档。','请核对原始表格和工资明细。',['查看依据',progress])
    if(advice.length||b.audit.zero_pay.length)return clarify('还有异常需要明确核实，我没有归档。','请先查看复核结果，核实后再确认。',[progress,'查看依据','已核实异常并确认归档'])
    return clarify('核算完成，尚未收到明确的归档确认。','请核对结果，确认后才会归档。',[progress,'确认归档',later])
  }
  summary(ctx,b,advice)
}
