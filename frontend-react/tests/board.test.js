import test from 'node:test'
import assert from 'node:assert/strict'
import { setAccount } from '../src/accounts.js'
import { validateRulePlan } from '../src/ruleEngine.js'
import { parseRoute, routeURL } from '../src/routes.js'
import {
  registerRuleSource, checkRule, runRuleValidation, publishRules, addProfile, boardRows, DEMO_MONTH, dispatchBatch, readProfiles, ruleVersions, saveDelivery, reviewRules, storeSetup, storeDraft, removeProfile, disableProfile, isInactive,
} from '../src/boardState.js'

// The test file runs in an isolated Node process. Mount only the browser
// primitives needed for project timers and storage, without a DOM.
const storage = new Map()
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: key => storage.delete(key),
  key: n => [...storage.keys()][n],
  get length() {return storage.size},
} })
globalThis.location = { hash: '' }
globalThis.window = new EventTarget()
globalThis.document = { querySelectorAll: () => [] }
globalThis.matchMedia = () => ({ matches: false })
const { Office } = await import('../src/shared/office.js')
const { ProjectFlow } = await import('../src/shared/flow.js')
const { Docs } = await import('../src/shared/documents.js')
for (const code of ['A','B','C']) registerRuleSource(code, Docs.data(code,'rules'))
const { projects } = Office
const rows = (month = DEMO_MONTH) => boardRows(month, projects, readProfiles())

function basis(code) {
  const row = rows().find(r=>r.code === code)
  return {revision:row.setup?.revision,version:row.versions.length,draftAt:row.ruleDraft?.at}
}

function approve(code, expected=basis(code)) {
  setAccount('manager')
  try {
    reviewRules(code,expected)
    runRuleValidation(code,basis(code))
    return publishRules(code,basis(code))
  }
  finally {setAccount('sales')}
}

function submit(code,summary,source='示例',expected=basis(code)) {
  const details = {scope:'全员', effectiveDate:'2026-09-01',
    materials:['出勤表 · 工号、出勤天数 · 每月必交'],formula:'日薪标准 × 实际出勤天数', expectedAmount:3000}
  const draft = storeDraft(code,summary,source,'edit',expected,details)
  for (const item of draft.items)
    checkRule(code,basis(code),item.id,'confirmed',item.issue ? '核对原件后按原标准' : '')
  return storeDraft(code,summary,source,'review',basis(code))
}

function publish(code, summary) {
  submit(code,summary)
  approve(code)
}

test('32 directory entries keep monthly payroll, rules and local profiles independent', () => {
  const all = rows()
  assert.equal(all.length, 32)
  assert.equal(new Set(all.map(r => r.code)).size, 32)
  assert.deepEqual(all.filter(r => r.project).map(r => r.code), ['A', 'B', 'C'])
  assert.equal(rows('2026-09').filter(r => r.project).length, 0)
  const extras = all.slice(3)
  assert.equal(extras[0].name, '客户公司 04')
  assert.equal(extras.at(-1).name, '客户公司 32')
  for (const {code, count, state, canStart, issue} of extras) {
    assert.deepEqual({count, state, canStart, issue}, {count: 0, state: 'setup', canStart: false, issue: ''})
    assert.deepEqual(parseRoute('#company/' + code, projects, readProfiles()), {page: 'company', code})
    assert.deepEqual(parseRoute('#flow/' + code, projects, readProfiles()), {page: 'board'})
  }
  assert.deepEqual(dispatchBatch(DEMO_MONTH, extras.map(r => r.code), {projects, dispatch: assert.fail}), [])
  assert.throws(() => addProfile(' 客户公司０４', projects))
  assert.throws(() => addProfile('m32', projects))
  assert.equal(storage.size, 0)
  publish('M04', '测试规则')
  saveDelivery('M04', DEMO_MONTH, { payroll: '2026-08-29' })
  assert.equal(rows()[3].delivery.payroll, '2026-08-29')
  assert.equal(rows('2026-09')[3].delivery.payroll, '')
  assert.equal(rows('2026-09')[3].versions[0].summary, '测试规则')
  assert.equal(rows()[4].versions.length, 0)
  assert.equal(rows()[3].canStart, false)
})

test('customer profiles and published versions are independent from sample payroll data', () => {
  const code = addProfile('测试客户', projects)
  assert.equal(code, 'X1')
  assert.equal(rows().length, 33)
  assert.deepEqual(JSON.parse(storage.get('nexus:client-profiles:v1')), [{code, name:'测试客户'}])
  assert.throws(() => addProfile('Ａ公司', projects))
  assert.throws(() => addProfile(' 测试 客户', projects))
  assert.equal(projects[code], undefined)
  assert.deepEqual(parseRoute('#company/' + code, projects, readProfiles()), { page: 'company', code })
  assert.deepEqual(parseRoute('#flow/' + code, projects, readProfiles()), { page: 'board' })
  assert.equal(rows()[0].canStart, false)
  assert.equal(rows()[0].versions.length, 0)
  for (const text of ['标准一', '标准二']) publish(code, text)
  assert.deepEqual(rows()[0].versions.map(v => v.summary), ['标准一', '标准二'])
  assert.deepEqual(ruleVersions('A', true).map(v => v.source), ['初始规则'])
})

test('setup links accept new profiles and existing client ids without exposing payroll projects', () => {
  for (const [code,role] of [['new',0],['M05',0],['M05',1]]) {
    assert.deepEqual(parseRoute('#setup/' + code + '/' + role, projects, readProfiles()), {page:'setup', code, role})
  }
  for (const hash of ['#setup/new/1','#setup/A/0','#setup/M05/2','#setup/X999/1','#setup/M05/1/extra']) {
    assert.deepEqual(parseRoute(hash, projects, readProfiles()), {page:'board'})
  }
})

test('profile handoff, local rule drafts and approvals stay isolated from payroll and other companies', () => {
  const code = addProfile('独立演示客户', projects)
  const row = () => rows().find(r => r.code === code)
  const info = { count:18, service:'薪酬代算', period:'月薪', base:'员工表', attendance:'每天 8 小时', attachments:['测试.xlsx'] }
  assert.equal(rows()[0].code, code)
  assert.deepEqual(parseRoute('#setup/' + code + '/1', projects, readProfiles()), {page:'setup',code,role:1})
  assert.throws(() => storeSetup('A', info))
  assert.throws(() => storeSetup(code, {...info, count:0}))
  const first = storeSetup(code, info)
  assert.equal(storeSetup(code, info).revision, first.revision)
  assert.deepEqual(row().setup.events.map(item=>item.to), ['阿岚', '小规'])
  assert.ok(row().setup.events.every(item=>item.at > 0))
  assert.equal(row().configured, false)
  assert.equal(row().rule, '小规待制定')
  storeDraft(code, '草稿条款', '小文交接资料', 'edit', basis(code))
  assert.equal(row().ruleDraft.summary, '草稿条款')
  submit(code, '第一条', '小文交接资料')
  assert.equal(row().ruleDraft.stage, 'review')
  assert.throws(()=>storeSetup(code, {...info, count:20}), /审核中/)
  assert.equal(row().configured, false)
  assert.equal(rows().find(r => r.code === 'M04').ruleDraft, null)
  approve(code)
  assert.equal(row().ruleDraft, null)
  assert.ok(row().versions[0].submittedAt)
  assert.throws(() => approve(code,{revision:1,version:0}), /已更新/)
  assert.equal(row().configured, true)
  assert.equal(row().project, null)
  assert.equal(row().canStart, false)
  assert.deepEqual(dispatchBatch(DEMO_MONTH, [code], {projects, dispatch:assert.fail}), [])
  storeSetup(code, {...info, period:'日薪'})
  assert.equal(row().configured, false)
  assert.equal(row().rule, '小规待复核')
  assert.throws(()=>storeSetup(code, {...info, version:1}), /另一页面/)
  const stale = {revision:1, version:1}
  assert.throws(() => storeDraft(code, '旧草稿', '旧资料', 'review', stale), /已更新/)
  assert.throws(() => approve(code, stale), /已更新/)
  assert.equal(row().versions.length, 1)
  publish(code, '第二条')
  assert.equal(row().configured, true)
  assert.deepEqual(row().versions.map(v=>v.revision), [1,2])
  assert.equal(rows('2026-09').find(r => r.code === code).setup.period, '日薪')
  assert.deepEqual(Object.keys(projects), ['A','B','C'])
})

test('role-specific review requires a current submission and a reason on return', () => {
  const code = 'A'
  const original = basis(code)
  submit(code,'新规则','修订',original)
  const pending = basis(code)
  assert.throws(()=>reviewRules(code,pending), /审核经理/)
  assert.throws(()=>storeDraft(code,'替换','修订','edit',pending), /等待/)
  setAccount('manager')
  assert.throws(()=>storeDraft(code,'替换','修订','edit',pending), /业务员/)
  assert.throws(()=>reviewRules(code,pending,'  '), /原因/)
  const returned = reviewRules(code,pending,'请补充标准')
  assert.equal(returned.stage,'returned')
  assert.equal(returned.reason,'请补充标准')
  assert.equal(ruleVersions(code,true).length,1)
  assert.throws(()=>reviewRules(code,pending),/已更新/)
  setAccount('sales')
  submit(code,'修订后','修订')
  assert.throws(()=>approve(code,pending),/已更新/)
  const version = approve(code)
  assert.equal(version.returns[0].reason,'请补充标准')
  assert.notEqual(version.submittedBy,version.operator)
  assert.equal(version.summary,'修订后')
  assert.equal(version.version,2)
  assert.throws(()=>approve(code),/暂无/)
  for (const section of ['rules','payroll']) {
    const route = {page:'company',code,section}
    assert.deepEqual(parseRoute(routeURL(route),projects,readProfiles()),route)
  }
})

test('deleted customer links, stale drafts and notifications cannot bind to a replacement', () => {
  const name = '临时档案'
  const code = addProfile(name,projects)
  const info = {count:1, service:'薪酬代算',period:'月薪',base:'工资表',attendance:'每日 8 小时'}
  storeSetup(code,info)
  saveDelivery(code,DEMO_MONTH,{owner:'测试'})
  publish(code,'第一条')
  submit(code,'第二条','修订')
  const stale = basis(code)
  setAccount('manager')
  assert.throws(()=>removeProfile(code),/业务员/)
  setAccount('sales')
  for (const fixed of ['A','M04']) assert.throws(()=>removeProfile(fixed),/业务员/)
  assert.throws(()=>removeProfile(code),/审核中/)
  assert.throws(()=>disableProfile(code),/审核中/)
  setAccount('manager')
  reviewRules(code,stale,'请修改')
  setAccount('sales')
  removeProfile(code)
  assert.throws(()=>removeProfile(code),/删除/)
  assert.throws(()=>approve(code,stale),/档案/)
  assert.throws(()=>storeSetup(code,info),/档案/)
  assert.throws(()=>saveDelivery(code,DEMO_MONTH,{}),/档案/)
  const replacement = addProfile(name,projects)
  assert.notEqual(replacement,code)
  assert.deepEqual(basis(replacement), {version:0,revision:undefined,draftAt:undefined})
  assert.equal([...storage.keys()].some(k => k.split(':').includes(code)), false)
  for (const hash of ['#company/'+code+'/rules','#setup/'+code+'/1'])
    assert.deepEqual(parseRoute(hash,projects,readProfiles()), {page:'board'})
})

test('ungrouped payroll requires the same source checks, exceptions and final approval', async t => {
  const {resolveGate} = await import('../src/batchRules.js')
  const line = code => rows().find(row => row.code === code)
  const handle = (code, note) => resolveGate(line(code), note)
  const { setAccount } = await import('../src/accounts.js')
  const sales = setAccount('sales')
  t.after(() => setAccount('sales'))
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  const advance = () => {
    for (let n = 0; n < 60 && Object.values(projects).some(p => p.active); n++)
      t.mock.timers.tick(15000)
    assert.ok(Object.values(projects).every(p => !p.active && !p.nextAt))
  }
  const service = { projects, dispatch: (code, request) => ProjectFlow.start(code, request) }
  assert.ok(rows().every(row => !row.issue))
  assert.deepEqual(dispatchBatch('2026-09', ['A'], service), [])
  assert.deepEqual(dispatchBatch(DEMO_MONTH, ['A', 'A', 'X1', 'B', 'C'], service), ['A', 'B', 'C'])
  assert.deepEqual(dispatchBatch(DEMO_MONTH, ['A'], service), [])
  advance()
  assert.ok(rows('2026-09').every(row => !row.issue && !row.project && !row.canStart))
  for (const { code, gate, project } of rows().filter(r => r.project)) {
    assert.equal(gate, 'input')
    setAccount('manager')
    assert.equal(ProjectFlow.confirmInput(code), false)
    if (code !== 'A') assert.equal(ProjectFlow.takeOver(code, true), false)
    ProjectFlow.answer(code, '确认识别结果')
    assert.equal(project.awaitingInput, true)
    assert.equal(ProjectFlow.history(code).at(-1).to, sales.name)
    setAccount('sales')
    ProjectFlow.answer(code, '确认')
    assert.equal(project.awaitingInput, true)
    assert.equal(ProjectFlow.work(code, 2).ready, false)
    assert.equal(ProjectFlow.archive(code), false)
    assert.equal(project.groupId, undefined)
    if (code !== 'A') {
      assert.equal(ProjectFlow.confirmInput(code), false)
      ProjectFlow.answer(code, '确认资料并计算')
      assert.doesNotMatch(project.messages.at(-1).text, /批量/)
      assert.equal(project.inputConfirmed, undefined)
      assert.equal(ProjectFlow.evidence(code).key, code === 'B' ? 'onsite' : 'rules')
      if (code === 'B') {
        assert.equal(line(code).batchGate.stage,'supply')
        assert.ok(Docs.data('B','onsite').rows.every(line => line[5] === "缺出勤记录"))
        assert.equal(ProjectFlow.evidence('B').focus.column,5)
        ProjectFlow.answer(code, '按满月试算')
        assert.ok(!project.onsiteSupplied)
        handle(code)
        assert.equal(project.onsiteSupplied, true)
      } else {
        assert.equal(line(code).batchGate.stage,'submit')
        handle(code, '客户核实 8 月全员按病假天数计算')
        assert.equal(line(code).batchGate.stage,'approve')
        assert.equal(ProjectFlow.confirmInput(code), false)
        assert.throws(() => handle(code))
        setAccount('manager')
        handle(code)
        setAccount('sales')
        assert.equal(project.batchRuleVersion,2)
        assert.equal(line(code).versions[1].validation.checks[0].actual,60)
      }
      assert.ok(!line(code).batchGate)
      assert.equal(project.awaitingInput,true)
      setAccount('manager')
      assert.equal(ProjectFlow.takeOver(code,true),true)
      assert.equal(ProjectFlow.decisionOwner(project).id,'manager')
      setAccount('sales')
      assert.equal(ProjectFlow.confirmInput(code),false)
      setAccount('manager')
      assert.equal(ProjectFlow.takeOver(code,false),true)
      setAccount('sales')
    }
    assert.equal(ProjectFlow.confirmInput(code), true)
    assert.equal(ProjectFlow.confirmInput(code), false)
  }
  advance()
  for (const [code, questions] of Object.entries({
    A: ['meals'], B: ['deferred'], C: ['unassigned', 'missing'],
  })) {
    for (const key of questions) {
      const p = projects[code]
      assert.equal(p.waiting, true)
      assert.equal(ProjectFlow.archive(code), false)
      setAccount('manager')
      ProjectFlow.answer(code, ProjectFlow.question(code).confirm)
      assert.equal(p.waiting, true)
      assert.ok(!p.decisions[key])
      setAccount('sales')
      ProjectFlow.answer(code, ProjectFlow.question(code).confirm)
      assert.ok(p.decisions[key])
      advance()
    }
    const row = rows().find(r => r.code === code)
    assert.equal(row.gate, 'review')
    assert.equal(row.state, 'waiting')
    const manager = setAccount('manager')
    assert.equal(ProjectFlow.archive(code), false)
    ProjectFlow.answer(code, '确认归档')
    assert.ok(!row.project.archived)
    assert.match(row.project.messages.at(-1).text, /业务员/)
    setAccount('sales')
    assert.equal(ProjectFlow.history(code).at(-1).to, sales.name)
    assert.ok(row.project.reviewSubmittedAt > 0)
    assert.equal(ProjectFlow.archive(code), true)
    setAccount('sales')
    const history = ProjectFlow.history(code)
    assert.equal(history.at(-1).from, sales.name)
    const managerActions = ['批准规则','校验规则','发布 V2']
    assert.ok(history.filter(e => e.type === '决策').every(e =>
      e.from === (code === 'C' && managerActions.includes(e.decision) ? manager.name : sales.name)))
    assert.equal(ProjectFlow.archive(code), false)
    assert.equal(rows().find(r => r.code === code).state, 'done')
    assert.ok(ProjectFlow.history(code).every(e => !e.from.startsWith('小') || !e.to.startsWith('小')))
  }
})

test('built-in August rules use actual clause text and reject unsupported formula suffixes', () => {
  const sample = {scope:'适用人员', effectiveDate:'2026-09-01', materials:['逐日考勤 · 工号、日期、班次 · 每月必交']}
  for (const code of ['A','B','C']) {
    const first=ruleVersions(code,true)[0]
    const summary=first.summary.replace('夜班数 × 15 元','夜班数 × 18 元')
    const trial = validateRulePlan(code,{...sample,summary},first)
    assert.ok(trial.ok, JSON.stringify(trial))
    if (code==='A') assert.deepEqual(trial.checks.map(c=>c.actual),[60,72,null])
    if (code==='B') assert.deepEqual(trial.checks.map(c=>c.actual),[55.17,137.93])
    if (code==='C') {
      assert.equal(trial.checks[0].actual,60)
      for (const suffix of [' ÷ 0',' × 未定义参数',' + 12','，另计 40%'])
        assert.equal(validateRulePlan(code,{...sample,summary:summary.replace('20%','20%'+suffix)},first).ok,false)
    }
  }
})

test('在办批次拦截停用，有历史记录禁止删除，停用后保留历史并拦截旧入口写入',()=>{
  setAccount("sales")
  const code=addProfile("存档客户",projects)
  const key="nexus:first:v1:"+code+":2026-07"
  storage.set(key,JSON.stringify({stage:"review"}))
  assert.throws(()=>disableProfile(code),/在办/)
  assert.throws(()=>removeProfile(code),/在办/)
  storage.set(key,JSON.stringify({stage:"archived",total:998}))
  assert.throws(()=>removeProfile(code),/只能停用/)
  disableProfile(code)
  assert.ok(isInactive(code))
  assert.equal(JSON.parse(storage.get(key)).total,998)
  assert.throws(()=>storeSetup(code,{}),/已停用/)
  assert.throws(()=>saveDelivery(code,DEMO_MONTH,{}),/已停用/)
  assert.throws(()=>removeProfile(code),/已停用/)
})
