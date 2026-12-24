import test from 'node:test'
import assert from 'node:assert/strict'
import {overview} from './officeOverview.js'

const month='2026-08'
const a={id:'A',owner:'sales',version:'v1',task:{month,status:'review',batch:'r',issues:['1','2']}}
const back={client:'A',action:'returned',target:'v2',month,reason:'请更正标准'}
test('A returned change and a payroll review are two tasks with separate destinations',()=>{
  const g=overview({month,clients:[a],todos:[{client:'A',action:'review',target:'r',month},back]})
  assert.equal(g.mine.length,2)
  assert.equal(g.mine[0].selection.target,'v2')
  assert.equal(g.mine[0].reason,back.reason)
  assert.equal(g.mine[1].selection.batch,'r')
  assert.equal(g.review.length,1)
  assert.equal(g.all.length,1)
  assert.equal(g.runs.length,1)
})
test('Rule events account for effective month, publication and submission order',()=>{
  const clients=['A','B','C','D'].map(id=>({id,version:id==='A'?'v1':null}))
  const events=['gui.published','gui.draft','gui.submitted','gui.draft','gui.sent','gui.submitted'].map((action,i)=>({
    client:'ABBBBC'[i],action,month,seq:i+1,target:String(i)
  }))
  events.push({client:'B',action:'gui.submitted',month,seq:8,target:'new'},
    {client:'C',action:'gui.submitted',month:'2026-09',seq:10,target:'later'},
    {client:'D',action:'gui.draft',month,seq:9,target:'doc'})
  const g=overview({clients,month,todos:[]},events.reverse())
  assert.deepEqual(g.pending.map(r=>r.selection.target),['new','5'])
  assert.equal(g.draft[0].selection.draft,'doc')
  assert.equal(g.unstarted.length,4)
  assert.equal(g.runs.length,0)
  assert.equal(g.setup.length,0)
})
test('Unstarted, archived and paused use different denominators. Other period returns remain dated.',()=>{
  const clients=['images','tables','paused','audited','archived',null].map((status,id)=>({id,version:'v',task:status?{status,batch:id,month}:null}))
  const g=overview({month,clients,todos:[{...back,client:0,month:'2026-09'}]})
  assert.equal(g.intake.length,2)
  assert.equal(g.archived.length,1)
  assert.equal(g.paused.length,1)
  assert.equal(g.runs.length,5)
  assert.equal(g.unstarted.length,1)
  assert.equal(g.mine[0].period,'2026-09')
  assert.equal(g.returned.length,0)
})
test('No client data yields no fake projects',()=>{
  const g=overview({month,clients:[],todos:[]})
  assert.ok(Object.values(g).every(rows=>rows.length===0))
})
