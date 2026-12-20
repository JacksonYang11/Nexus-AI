import test from 'node:test'
import assert from 'node:assert/strict'
import { aRequest } from '../src/aConversation.js'

test('chat edits require a single affirmative instruction tied to a field', () => {
  const correction = aRequest('把 A-002 的夜班改成 5 班，原因：补录 1 班')
  assert.equal(correction.value, 5)
  assert.equal(correction.reason, '补录 1 班')
  assert.equal(aRequest('把 G13 改为 80.5 元').value, 80.5)
  assert.equal(aRequest('夜班补贴怎么算的？', 'A-002').query, 'A-002')
  for (const text of ['别把 A-002 的夜班改成7次','把 A-002 的夜班改成5班，或者6班',
    '把 A-002 夜班改成5，6','把 A-002 的夜班改成5班吗？','把 G13 改成 80 元会怎样',
    '把 A-002 和 A-003 的夜班改成5班','把 A-002 的夜班改成5元','把 G13 改成5班',
    '请把每班夜班补贴标准改成 20 元'])
    assert.equal(aRequest(text)?.value, undefined, text)
})

test('A edits reopen input checks, invalidate old approval and stay in the selected month', async t => {
  const storage = new Map()
  Object.defineProperty(globalThis, 'localStorage', { value: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  } })
  globalThis.location = { hash: '' }
  globalThis.window = new EventTarget()
  globalThis.document = { querySelectorAll: () => [] }
  globalThis.matchMedia = () => ({ matches:false })
  const { setAccount } = await import('../src/accounts.js')
  const { Office } = await import('../src/shared/office.js')
  const { ProjectFlow: flow } = await import('../src/shared/flow.js')
  const { readA } = await import('../src/aPayroll.js')
  setAccount('sales')
  t.mock.timers.enable({ apis:['Date','setTimeout'], now:1000 })
  let review
  window.addEventListener('a:review', e => {review=e.detail})
  const august = Office.projects.A
  Office.changePeriod('2026-09')
  const p = Office.projects.A
  const current = () => readA(p.period)
  const advance = () => {
    for (let i = 0; i < 60 && p.active; i++) t.mock.timers.tick(15000)
    assert.ok(!p.active && !p.nextAt)
  }
  assert.equal(p.period,'2026-09')
  assert.equal(flow.start('A','帮我算 A 公司 8 月工资'),false)
  assert.equal(flow.start('A','帮我算 A 公司 9 月工资'),true)
  advance()
  assert.ok(p.awaitingInput)
  assert.equal(p.journal.filter(e => e.work.startsWith('算前 · ')).length,3)
  assert.equal(flow.confirmInput('A'),true)
  advance()
  assert.match(flow.question('A').message,/104.*50,105/)
  assert.ok(current().locked)
  flow.answer('A','确认跨期补扣')
  advance()
  assert.ok(p.done)
  flow.answer('A','把 8 月 A-002 的夜班改成 5 班')
  assert.equal(current().batch,1)
  flow.replyA('A','把 A-002 的夜班从4班改为6班',2)
  assert.equal(current().batch,1)
  assert.equal(review.draft.delta,30)
  assert.equal(review.draft.total,50135)
  const submittedAt = p.reviewSubmittedAt
  review.cancel()
  review.confirm()
  assert.equal(current().total,50105)
  assert.ok(p.done && !p.active)
  assert.equal(p.reviewSubmittedAt,submittedAt)
  flow.replyA('A','把 A-002 的夜班改成 6 班',2)
  review.confirm()
  assert.equal(current().changes[0].origin,'小财')
  assert.deepEqual(p.journal.slice(-3,-1).map(e=>[e.from,e.to]),[['小财','阿岚'],['阿岚','小文']])
  assert.equal(p.messages.at(-1).from,'小文')
  assert.ok(p.active && p.rechecking && !p.done && !p.reviewSubmittedAt && !p.waiting && !p.decisions.meals)
  assert.equal(current().batch,2)
  assert.equal(current().total,50135)
  setAccount('manager')
  assert.equal(flow.archive('A'),false)
  Office.changePeriod('2026-08')
  assert.equal(Office.projects.A,august)
  assert.ok(!august.started && !august.messages.length)
  assert.equal(readA(august.period).total,50105)
  Office.changePeriod('2026-09')
  assert.equal(Office.projects.A,p)
  advance()
  assert.ok(p.awaitingInput)
  assert.equal(flow.confirmInput('A'),false)
  setAccount('sales')
  const beforeQuery = p.journal.length
  assert.match(flow.replyA('A','A-002 的夜餐补贴怎么算的？',2),/6 班 × 15 元/)
  assert.equal(p.journal.length,beforeQuery)
  assert.match(flow.replyA('A','A-002 的夜餐怎么算？',0),/6 班 × 15 元/)
  assert.deepEqual(p.journal.slice(-2).map(e=>[e.from,e.to]),[['小文','阿岚'],['阿岚','小财']])
  assert.equal(p.messages.at(-1).from,'小财')
  assert.ok(p.awaitingInput && !p.active && !p.nextAt)
  assert.equal(current().batch,2)
  assert.equal(flow.confirmInput('A'),true)
  advance()
  assert.ok(p.waiting)
  assert.match(flow.question('A').message,/50,135/)
  flow.answer('A','把 G13 改为80元')
  assert.ok(p.waiting)
  assert.equal(review.draft.delta,0)
  review.confirm()
  advance()
  assert.ok(flow.confirmInput('A'))
  advance()
  assert.match(flow.question('A').message,/80 元/)
  flow.answer('A','本月补扣104元')
  assert.ok(p.waiting)
  flow.answer('A','确认跨期补扣')
  advance()
  setAccount('manager')
  assert.ok(flow.archive('A'))
  setAccount('sales')
  assert.match(flow.replyA('A','把 A-002 的夜班改成 6 班'),/已归档/)
  assert.equal(current().batch,3)
})
