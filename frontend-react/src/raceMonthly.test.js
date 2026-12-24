import test from 'node:test'
import assert from 'node:assert/strict'
import {handleMonthly} from './raceMonthly.js'

function setup() {
  const calls = [], replies = []
  const month = '2026-08'
  const batch = {
    id:'aug', version:'r1', revision:3, month, status:'review', images:{}, issues:['重复扣款'], checks:[], fees:[],
    data:{employees:[{code:'E01', days:['夜']},{code:'E02', days:['白']}]},
  }
  const ctx = {
    state:{}, client:{id:'company', name:'测试公司'}, month, files:[], step(){},
    ask:(_, text)=>replies.push(text), say:(_, text)=>replies.push(text),
    async api(path, body) {
      if (body) calls.push([path, body])
      if (path.endsWith('/rules')) return [{id:'r1', status:'published', month}]
      if (path.endsWith('/batches')) return [batch]
      if (path.endsWith('/confirm')) Object.assign(batch,{status:'confirmed', revision:batch.revision + 1})
      return batch
    },
    async message(agent, intent, params) {
      calls.push([intent,params])
      Object.assign(batch, {status:'audited', revision:batch.revision+1,
        result:{count:2,total:'100.00',rows:[]}, audit:{balanced:true, zero_pay:[]}})
      return {task:{revision:batch.revision}}
    },
  }
  const send = (text, files=[]) => handleMonthly({...ctx,text,files})
  return {send,calls,replies,batch,ctx}
}

test('浏览和过期确认不会核算，业务员明确确认当前版本后调用算薪会话', async () => {
  const {send,calls,batch} = setup()
  await send('查看进度')
  await send('确认资料并算薪，暂不执行')
  batch.revision++
  await send('确认资料并算薪')
  assert.equal(calls.length, 0)
  await send('确认资料并算薪，核实两笔独立发生')
  assert.deepEqual(calls.map(c=>c[0]), ['/clients/company/batches/aug/confirm','calculate'])
  assert.deepEqual(calls[0][1].confirmed,['重复扣款'])
  assert.equal(calls[0][1].revision,4)
  assert.equal(calls[1][1].execute,true)
  await send('可以确认归档吗？')
  assert.equal(calls.length, 2)
  await send('确认归档')
  assert.equal(calls[2][0],'/clients/company/batches/aug/archive')
})

test('考勤修订必须明确一个员工、一个有效日期和班次', async () => {
  const {send,calls} = setup()
  await send('把 E01 和 E02 1 日改为夜班')
  await send('把 E01 0 日改为夜班')
  await send('不要把 E02 1 日改为夜班')
  assert.equal(calls.length,0)
})

test('仅收齐五张表才交给小文，名称归类，严禁串用其他公司的资料',async()=>{
  const {send,calls,ctx} = setup()
  const file = label => new File(['abc'],label+'.xlsx')
  await send('',[file('员工主数据')])
  ctx.client.id = 'other'
  await send('', ['考勤','扣款','月度指标','用餐'].map(file))
  assert.equal(calls.length,0)
  await send('', [file('员工主数据')])
  assert.equal(calls.length,1)
  assert.equal(calls[0][0], '/clients/other/batches/aug/tables')
  assert.equal(calls[0][1].get('metrics').name,'月度指标.xlsx')
  assert.equal(calls[0][1].get('attendance').name,'考勤.xlsx')
})

test('核对中说明原因，否定和疑问不能算薪，过期确认说明版本变化',async()=>{
  const {send,calls,replies,batch}=setup()
  await send('查看核算进度')
  await send('为什么不能继续')
  assert.match(replies.at(-1),/重复扣款/)
  for(const q of ['确认资料并算薪，先不执行','确认资料并算薪？','好'])await send(q)
  assert.match(replies.at(-1),/先停/)
  batch.revision++
  await send('确认资料并算薪')
  assert.ok(replies.some(line=>line.includes('版本已变化')))
  assert.equal(calls.length,0)
  await send('确认资料并算薪')
  batch.audit.zero_pay=['E02']
  await send('确认归档')
  assert.match(replies.at(-1),/异常/)
  assert.equal(calls.length,2)
})
test('部分表格只在会话暂存，追问缺什么不要求已经提交过的表',async()=>{
  const {send,calls,replies,batch}=setup()
  batch.status='tables'
  await send('',[new File(['abc'],'考勤.xlsx')])
  await send('现在还缺什么')
  assert.match(replies.at(-1),/暂存考勤/)
  assert.doesNotMatch(replies.at(-1).split('还缺').at(-1),/考勤/)
  assert.equal(calls.length,0)
})

test('月度算薪按版本核实，动画不携带薪资或员工数据，只有完成归档才收纳',async()=>{
  const {ctx,send}=setup()
  const steps=[],receipts=[]
  ctx.step=(who,_,__,scene)=>{if(scene)steps.push([who,scene])}
  ctx.onArchived=receipt=>receipts.push(receipt)
  await send('发起算薪')
  await send('查看依据')
  await send('确认资料并算薪')
  assert.deepEqual(steps.map(([who,s])=>who+'/'+s.phase),['lan/task','lan/policy','wen/scan','shen/match','cai/roll','shen/compare'])
  assert.equal(steps[3][1].warning,true)
  assert.equal(steps[5][1].warning,false)
  for(const [,scene] of steps)assert.ok(Object.keys(scene).every(k=>['phase','ms','warning'].includes(k)))
  assert.equal(receipts.length,0)
  await send('确认归档')
  assert.equal(steps.at(-1)[1].phase,'pack')
  assert.deepEqual(receipts,[{archive:true,id:'aug',month:'2026-08',name:'测试公司'}])
})

test('正常月薪保留版本检查，按批次进度安排小文，不邀请小规',async()=>{
  const {ctx,batch,send}=setup()
  let team
  ctx.onTeam=members=>{team=members}
  await send('发起算薪')
  assert.deepEqual(team,['wen','shen','cai'])
  batch.status='confirmed'
  await send('查看核算进度')
  assert.deepEqual(team,['shen','cai'])
})

test('无生效规则时小规解释阻断原因，规则恢复后正常收件',async()=>{
  const {ctx,send,calls}=setup()
  let ready=false,team,reply
  ctx.api=async path=>path.endsWith('/rules')&&ready?[{id:'r2',status:'published',month:ctx.month}]:[]
  ctx.onTeam=members=>{team=members}
  ctx.ask=(who,text)=>{reply={who,text}}
  await send('发起算薪')
  assert.deepEqual(team,['gui'])
  assert.equal(reply.who,'gui')
  assert.match(reply.text,/审批和发布/)
  ready=true
  await send('查看核算进度')
  assert.equal(team.includes('gui'),false)
  assert.equal(reply.who,'wen')
  assert.equal(calls.length,0)
})

test('版本变化时小规提醒重新核实，已归档的历史批次不触发提示',async()=>{
  const {ctx,send,batch,calls}=setup()
  let team
  const steps=[]
  ctx.onTeam=members=>{team=members}
  ctx.step=(who,_,__,scene)=>steps.push([who,scene?.phase])
  batch.status='confirmed'
  batch.version='old'
  await send('开始算薪')
  assert.ok(team.includes('gui'))
  assert.ok(steps.some(([who,phase])=>who==='gui'&&phase==='policy'))
  assert.equal(calls.length,0)
  batch.status='archived'
  batch.result={count:2,total:'100',rows:[]}
  batch.audit={balanced:true,zero_pay:[]}
  steps.length=0
  await send('查看核算进度')
  assert.deepEqual(team,['shen','cai'])
  assert.ok(!steps.some(([who])=>who==='gui'))
  assert.equal(calls.length,0)
})

test('客户照片和已整理表格可以切换，资料不足时说明缺少什么，不自动开单',async()=>{
  const {ctx,send,replies,calls}=setup()
  const origin=ctx.api
  ctx.api=(path,body)=>!body&&path.endsWith('/batches')?[]:origin(path,body)
  await send('客户发来的资料还没整理')
  assert.match(replies.at(-1),/只有照片还不能算薪/)
  await send('已有整理好的月表')
  assert.match(replies.at(-1),/员工主数据、考勤、扣款、用餐、月度指标/)
  assert.equal(calls.length,0)
})
