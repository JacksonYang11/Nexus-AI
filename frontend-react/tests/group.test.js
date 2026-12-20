import test from 'node:test'
import assert from 'node:assert/strict'
import { setAccount, noticesFor } from '../src/accounts.js'
import { tasksFor } from '../src/insights.js'
import { boardRows, registerRuleSource, startGroup, DEMO_MONTH, ruleVersions, storeDraft } from '../src/boardState.js'

const data = new Map()
Object.defineProperty(globalThis, 'localStorage', {value: {
  getItem: key => data.get(key) ?? null,
  setItem: (key, value) => data.set(key, value),
  removeItem: key => data.delete(key),
}})
globalThis.location = {hash:''}
globalThis.window = new EventTarget()
globalThis.document = {querySelectorAll: () => []}
globalThis.matchMedia = () => ({matches:false})
const {Office} = await import('../src/shared/office.js')
const {ProjectFlow} = await import('../src/shared/flow.js')
const {Docs} = await import('../src/shared/documents.js')
const {resolveGate,batchGate} = await import('../src/batchRules.js')
const {projects} = Office
const service = {projects, save:Office.save,dispatch:(code,request)=>ProjectFlow.start(code,request)}
for (const code of Object.keys(projects)) registerRuleSource(code,Docs.ruleSource(code))
const rows = () => boardRows(DEMO_MONTH,projects,[])
const row = code => rows().find(r=>r.code===code)
const gate = code => batchGate(row(code))
const handle = (code,evidence,reason) => resolveGate(row(code),evidence,reason)

test('an unrelated C draft is preserved and a single dispatch receives no group id', () => {
  const sales = setAccount('sales')
  const copy = {...projects.C,started:true,awaitingInput:true,groupId:"existing-case"}
  const original = storeDraft("C","正在修改的原有条款","客户来函","edit",{version:1})
  const line = boardRows(DEMO_MONTH,{C:copy},[])[0]
  assert.equal(batchGate(line).stage,"existing")
  assert.equal(line.ruleDraft.at,original.at)
  assert.equal(line.ruleDraft.summary,"正在修改的原有条款")
  assert.equal(tasksFor(line,sales)[0].action,"查看当前规则")
  data.delete("nexus:rule-draft:v1:C")
  const one = {projects:{A:{code:"A",period:DEMO_MONTH}}, dispatch:()=>true, save:assert.fail}
  assert.deepEqual(startGroup(DEMO_MONTH,["A","A","B"],one),["A"])
  setAccount("manager")
  assert.deepEqual(startGroup(DEMO_MONTH,["A","B","C"], service),[])
  setAccount("sales")
})

test('a batch holds only the affected companies and resumes through real rule approval and separate archives', t => {
  t.mock.timers.enable({apis:['Date','setTimeout'], now:150000})
  const settle = () => {
    for (let n=0; n<70 && Object.values(projects).some(p=>p.active); n++) t.mock.timers.tick(2000)
    assert.ok(Object.values(projects).every(p=>!p.active))
  }
  const sales = setAccount('sales')
  assert.deepEqual(startGroup(DEMO_MONTH,['A','B','X','C','C'],service),['A','B','C'])
  settle()
  const {A,B,C} = projects
  assert.ok(A.groupId && A.groupId===B.groupId && B.groupId===C.groupId)
  assert.deepEqual(C.groupCodes,['A','B','C'])
  assert.deepEqual(startGroup(DEMO_MONTH,['A','B','C'],service),[])
  assert.equal(gate('A'),null)
  assert.equal(gate('B').stage,'supply')
  assert.equal(gate('C').stage,'submit')
  assert.equal(ProjectFlow.confirmInput('B'),false)
  ProjectFlow.answer('C','确认资料并计算')
  assert.ok(C.awaitingInput && !C.inputConfirmed)
  setAccount('manager')
  assert.ok(ProjectFlow.takeOver('A',true))
  assert.equal(ProjectFlow.confirmInput('A'),true)
  settle()
  assert.ok(A.waiting)
  assert.equal(A.takenBy,'manager')
  ProjectFlow.answer('A',ProjectFlow.question('A').confirm)
  settle()
  assert.ok(A.done && !B.done && !C.done)
  assert.equal(ProjectFlow.archive('A'),false)
  assert.equal(tasksFor(row('A'),setAccount('manager'))[0].action,'交还业务员')
  setAccount('sales')
  assert.equal(ProjectFlow.archive('A'),false)
  assert.deepEqual(tasksFor(row('A'),sales),[])
  setAccount('manager')
  assert.ok(ProjectFlow.takeOver('A',false))
  setAccount('sales')
  assert.equal(tasksFor(row('A'),sales)[0].action,'复核与归档')
  assert.ok(ProjectFlow.archive('A'))
  const manager = setAccount('manager')
  assert.throws(()=>handle('B'))
  setAccount('sales')
  const archivedAt = A.archivedAt
  handle('B')
  assert.ok(B.onsiteSupplied && B.awaitingInput)
  assert.equal(B.status,'待确认识别结果')
  assert.ok(Docs.data('B','onsite').rows.every(line=>line[5]==='满月已核'))
  assert.equal(ProjectFlow.confirmInput('B'),true)
  settle()
  assert.match(B.status,/6 笔延付/)
  ProjectFlow.answer('B',ProjectFlow.question('B').confirm)
  settle()
  assert.ok(B.done)
  assert.doesNotMatch(B.summary,/待补|出勤记录仍待/)
  assert.throws(()=>handle('C',' '))
  assert.equal(tasksFor(row('C'),sales)[0].issue,'病假规则冲突')
  handle('C','客户回函确认按病假天数计算')
  assert.equal(gate('C').stage,'approve')
  assert.throws(()=>handle('C'))
  assert.ok(noticesFor(manager,rows(),projects).some(n=>n.code==='C' && n.title==='薪资规则待审核'))
  assert.equal(tasksFor(row('C'),sales).length,0)
  setAccount('manager')
  handle('C',undefined,'请补充回函编号')
  setAccount('sales')
  assert.equal(gate('C').stage,'submit')
  handle('C','客户回函 8 月第 2 号')
  setAccount('manager')
  handle('C')
  assert.equal(row('C').versions.at(-1).validation.checks[0].actual,60)
  assert.equal(C.batchRuleVersion,2)
  assert.match(Docs.data('C','rules').rows[2][2],/^病假天数 × 日工资 × 20%/)
  assert.match(Docs.ruleSource('C').rows[2][2],/待确认/)
  assert.equal(gate('C'),null)
  assert.equal(ProjectFlow.archive('B'),false)
  assert.equal(ProjectFlow.confirmInput('C'),false)
  setAccount('sales')
  assert.ok(ProjectFlow.archive('B'))
  assert.ok(ProjectFlow.confirmInput('C'))
  for (const expected of [/原图 6/,/缺少考勤/]) {
    settle()
    assert.match(C.status,expected)
    ProjectFlow.answer('C',ProjectFlow.question('C').confirm)
  }
  settle()
  assert.ok(ProjectFlow.archive('C'))
  assert.ok(Object.values(projects).every(p=>p.archived))
  assert.doesNotMatch(C.messages.map(m=>m.text).join(' '),/扣减比例暂按/)
  assert.doesNotMatch(B.messages.map(m=>m.text).join(' '),/实际出勤和延付金额还要确认/)
  assert.equal(A.archivedAt,archivedAt)
  assert.equal(ruleVersions('C',true).length,2)
  const persisted = JSON.parse(data.get('nexus:office:2026-08:dispatch-v2'))
  assert.equal(persisted.projects.C.groupId,A.groupId)
  assert.equal(persisted.projects.C.batchRuleVersion,2)
  setAccount('sales')
})
