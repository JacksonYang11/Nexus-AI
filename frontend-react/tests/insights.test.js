import test from 'node:test'
import assert from 'node:assert/strict'
import { achievements, deliveryDeadline, dueState, needsDecision, normalizeDelivery, stageOf, workStages } from '../src/insights.js'
import { boardRows, saveDelivery } from '../src/boardState.js'

const month = '2026-08'
const row = (code, count, journal, patch = {}) => ({
  code, month, count, project: { started: true, journal, ...patch },
})
const log = (type, from, to = '', key = '') => ({ type, from, to, key, at: 1 })
const totals = rows => achievements(rows, month).map(person => person.count)

test('all lifecycle stages are mutually exclusive, including paused exceptions and both approvals', () => {
  const cases = [
    [{ state: 'setup' }, 'setup'],
    [{ state: 'idle' }, 'idle'],
    [row('A', 11, [], { role: 0 }), 'intake'],
    [row('A', 11, [], { role: 1 }), 'running'],
    [row('C', 22, [], { role: 3, awaitingInput: true }), 'waiting'],
    [row('B', 259, [], { done: true }), 'waiting'],
    [row('B', 259, [], { waiting: true, held: true }), 'paused'],
    [row('A', 11, [], { intakePaused: true }), 'paused'],
    [row('A', 11, [], { workPaused: true }), 'paused'],
    [row('A', 11, [], { done: true, archived: true }), 'done'],
  ]
  for (const [item, expected] of cases) {
    assert.equal(stageOf(item), expected)
    assert.equal(needsDecision(item), expected === 'waiting')
    assert.equal(workStages.filter(s => s.id === expected).length, 1)
  }
})

test('delivery dates use local calendar boundaries, advance with progress and never assume a missing date', () => {
  const delivery = normalizeDelivery({ input: '2026-09-01', payroll: '2026-09-03', pay: '2026-09-10' })
  const item = { delivery, project: { started: true } }
  const due = () => deliveryDeadline(item).dueDate
  assert.equal(due(), delivery.input)
  for (const [today, status] of [
    ['2026-08-28', 'normal'], ['2026-08-29', 'soon'], ['2026-09-01', 'soon'], ['2026-09-02', 'overdue'],
  ]) assert.equal(dueState({ dueDate: due() }, today), status)
  assert.equal(dueState({}, '2026-09-01'), null)
  item.project.inputConfirmed = true
  assert.equal(due(), delivery.payroll)
  item.project.done = true
  assert.equal(due(), delivery.pay)
  item.project.archived = true
  assert.equal(due(), '')
  assert.equal(dueState({ ...item, dueDate: delivery.pay }, '2026-09-15'), null)
  assert.throws(() => normalizeDelivery({ input: '2026-02-29' }))
  assert.throws(() => normalizeDelivery({ payroll: '2026-09-20', pay: '2026-09-10' }))
})

test('monthly delivery data is scoped to the chosen client and can be cleared', () => {
  const storage = new Map()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value),
  } })
  const projects = { A: { code: 'A' }, B: { code: 'B' } }
  const rows = period => boardRows(period, projects, [])
  saveDelivery('A', month, { owner: '经办人', pay: '2026-09-30' })
  assert.equal(rows(month)[0].dueDate, '2026-09-30')
  assert.equal(rows(month)[1].dueDate, '')
  assert.equal(rows('2026-09')[0].delivery.owner, '')
  saveDelivery('A', month, {})
  assert.equal(rows(month)[0].dueDate, '')
})

test('preloaded samples, unfinished intake and pre-payroll checks do not count as completed work', () => {
  const events = [log('委托', '我', '阿岚'), log('整理', '小文')]
  const sample = row('A', 11, events, { started: false })
  assert.deepEqual(totals([sample]), [0,0,0,0,0])
  const active = row('A', 11, events)
  assert.deepEqual(totals([active]), [1,0,0,0,0])
  events.push(log('交接', '小文', '阿岚', 'attendance'), log('核对', '小审', '阿岚', 'attendance'))
  assert.deepEqual(totals([active]), [1,1,0,0,0])
  assert.deepEqual(totals([{ ...active, month: '2026-07' }]), [0,0,0,0,0])
})

test('deduplicate A rework, wait for B onsite approval, count C only after the missing-record decisions', () => {
  const rules = log('规则', '小规')
  const trial = log('试算', '小财')
  const payroll = log('交接', '小财', '阿岚', 'salary')
  const audit = log('复核', '小审')
  const report = log('交接', '小审', '阿岚', 'review')
  const a = row('A', 11, [rules, trial, payroll, audit, trial, payroll, audit, report], { done: true })
  const b = row('B', 259, [rules, trial, log('核对', '小财', '阿岚', 'onsite')])
  const c = row('C', 22, [log('核对', '小文', '阿岚', 'missing')])
  assert.deepEqual(totals([a,a,b,c]), [0,0,2,11,11])
  b.project.journal.push(trial, payroll, audit, log('核对', '小审', '阿岚', 'review'))
  c.project.journal.push(rules, trial, payroll, audit, report)
  c.project.done = true
  assert.deepEqual(totals([a,b,c]), [0,0,3,292,33])
  b.project.journal.push(report)
  b.project.done = true
  assert.deepEqual(totals([a,b,c]), [0,0,3,292,292])
})
