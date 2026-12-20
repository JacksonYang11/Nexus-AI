import test from 'node:test'
import assert from 'node:assert/strict'
import { intent } from '../src/intent.js'
import { parseRoute, routeURL } from '../src/routes.js'
import { PayrollRecords } from '../src/shared/records.js'
import { RawAData } from '../src/shared/raw-a-data.js'

test('hash links preserve company, role zero and the active document', () => {
  for (const route of [
    {page: 'board'}, {page: 'todos'}, {page: 'company', code: 'A'},
    {page: 'home'}, {page: 'flow', code: 'C'},
    {page: 'desk', code: 'A', role: 0, docKey: 'attendance'},
    {page: 'desk', code: 'B', role: 3, docKey: undefined},
    {page: 'files', code: 'B', docKey: 'salary'},
    {page: 'files', code: 'A', docKey: '表格 1/2'},
  ]) {
    assert.deepEqual(parseRoute(routeURL(route), PayrollRecords), route)
  }
})

test('customer directory and payroll queue refresh independently of project ids', () => {
  for (const page of ['clients', 'payroll']) {
    const hash = '#' + page
    assert.equal(routeURL({page}), hash)
    assert.deepEqual(parseRoute(hash, PayrollRecords), {page})
    assert.deepEqual(parseRoute(hash + '/A', PayrollRecords), {page:'board'})
  }
})

test('client files can open for all clients, a payroll project or a newly created client', () => {
  const profiles = [{code:'X2'}]
  for (const route of [{page:'materials'}, {page:'materials',code:'A'}, {page:'materials',code:'X2'}]) {
    assert.deepEqual(parseRoute(routeURL(route), PayrollRecords, profiles), route)
  }
  for (const hash of ['#materials/X2', '#materials/toString', '#materials/A/other'])
    assert.deepEqual(parseRoute(hash, PayrollRecords), {page:'board'})
})

test('invalid or malformed links safely return to the customer board', () => {
  for (const hash of ['', '#files/D', '#desk/A/-1', '#desk/B/4', '#desk/%E0/0', '#flow/toString', '#unknown/A']) {
    assert.deepEqual(parseRoute(hash, PayrollRecords), {page: 'board'})
  }
})

test('distinguish actual payroll requests from previews, questions and denials', () => {
  for (const text of ['不用算 A 公司工资', 'A 公司工资算了吗？', '帮我算 B 公司 7 月工资', '查看 C 公司工资表']) {
    assert.equal(intent(text).payroll, false, text)
  }
  const request = intent('帮我算一下Ｃ公司 2026 年 8 月的工资')
  assert.deepEqual(request.codes, ['C'])
  assert.equal(request.payroll, true)
  assert.deepEqual(intent('帮我算 A、B 公司工资').codes, ['A', 'B'])
})

test('masked August samples and the source of the outstanding meal claim', () => {
  const { A, B, C } = PayrollRecords
  assert.equal(A.salary.length, 11)
  assert.equal(Math.round(A.salary.reduce((sum, row) => sum + row[3], 0) * 100), 5010500)
  assert.equal(B.length, 259)
  assert.equal(C.salary.length, 22)
  assert.equal(RawAData.proofs.length, 6)
  const issue = RawAData.issues.find(row => row.cell === 'G13')
  const proof = RawAData.proofs.find(item => item.key === issue.proof)
  assert.equal(proof.fields.find(field => field.cell === issue.cell).value, 104)
})
