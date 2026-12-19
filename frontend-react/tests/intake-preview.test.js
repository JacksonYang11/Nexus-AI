import test from 'node:test'
import assert from 'node:assert/strict'
import { File } from 'node:buffer'
import { utils, write } from 'xlsx'
import { IntakeData } from '../src/shared/intake-data.js'

test('legacy XLS keeps separate sheets, leading rows and masked fields across header changes', async () => {
  const book = utils.book_new()
  const append = (title, rows) => utils.book_append_sheet(book, utils.aoa_to_sheet(rows), title)
  append('考勤', [['工资所属月', '2026-08'], [], ['员工编号', '姓名', '考勤'], ['ID-TEST', '示例姓名', 17]])
  append('工资', [['月份', '基本工资'], ['2026-08', 3000]])
  append('隐藏', [['不应显示']])
  utils.book_set_sheet_visibility(book, 2, 1)
  const file = new File([write(book, {type:'array', bookType:'xls'})], '考勤工资.xls')
  const { sheets } = await IntakeData.read(file)
  assert.deepEqual(sheets.map(s => s.name), ['考勤', '工资'])
  assert.equal(sheets[0].headerRow, 3)
  const rows = IntakeData.previewRows(sheets[0])
  assert.equal(rows[0][1], '2026-08')
  assert.deepEqual(rows[3], ['本表-001', '已脱敏', 17])
  assert.equal(IntakeData.previewRows(IntakeData.reheader(sheets[0], 1)), rows)
  assert.equal(IntakeData.previewRows(sheets[1])[1][1], 3000)
})

test('A sample uses its source row numbers, with G13 separate from G12', () => {
  const meals = IntakeData.sample('A').sheets.find(s => s.key === 'meals')
  assert.equal(IntakeData.previewRows(meals), null)
  assert.equal(meals.headers[6], '个人餐费缴纳合计')
  assert.equal(meals.rows[meals.lineNumbers.indexOf(12)][6], 84)
  assert.equal(meals.rows[meals.lineNumbers.indexOf(13)][6], 104)
})
