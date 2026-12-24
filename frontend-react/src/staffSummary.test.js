import test from 'node:test'
import assert from 'node:assert/strict'
import {staffSummary} from './staffSummary.js'

test('员工管理按公司和期间汇总，退回重提不增加算薪单，保留原提交人与实际归档人',()=>{
  const month='2026-08',clients=[
    {id:'a',name:'A',owner:'甲',task:{month,status:'archived',batch:'last'}},
    {id:'b',name:'B',owner:'甲',task:{month,status:'review',issues:['跨期']}},
    {id:'c',name:'C',owner:'乙',task:{month:'2026-07',status:'archived'}}]
  const versions=new Map([['a',['returned','published','pending'].map((status,i)=>({
    id:'r'+i,author:'乙',month:i===2?'2026-07':month,status,updated:String(i)
  }))]])
  const events=[{action:'gui.submitted',target:'r1',at:'2'},{action:'archived',target:'last',actor:'丙'}]
  const [a,b]=staffSummary({month,clients},events,versions)
  assert.equal(a.completed,1)
  assert.equal(a.open,1)
  assert.equal(a.issues,1)
  assert.equal(a.clients[0].handler,'丙')
  assert.equal(a.reviews.length,0)
  assert.equal(b.completed,0)
  assert.equal(b.monthly.length,2)
  assert.equal(b.reviews.length,3)
  assert.equal(b.monthly[0].submitted,'2')
})

test('空闲员工只在提供名册时出现，不凭空增加公司、算薪或审批记录',()=>{
  const board={clients:[],month:'2026-08'}
  assert.deepEqual(staffSummary(board,[],new Map()),[])
  const staff=staffSummary(board,[],new Map(),['林悦'])
  assert.deepEqual(staff,[{name:'林悦',clients:[],reviews:[],monthly:[],completed:0,open:0,issues:0}])
})
