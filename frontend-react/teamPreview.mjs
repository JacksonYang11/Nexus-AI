// Only called by demo.mjs --team or --employees with a newly created, isolated database.
import {monthlySample} from './src/monthlySample.js'

const rule={
  base:{客房服务员:4200,前台接待:4800,客房主管:6200},performance:800,quality:300,safety:200,
  night_rate:25,divisor:21.75,minimum:2600,holiday_by_base:['客房主管'],excluded:[],
  tiers:[[0,0],[120,60],[160,80],[200,100]],meal_rates:[5,12,12],leave_calendar:'weekdays',probation:'base_only'
}

export async function seedTeam(origin,tokens,employees=false){
  const month='2026-08'
  const fixtures=[
    ['星洲酒店集团',580,'clerk',employees?'archived':'published'],['松林酒店有限公司',128,'clerk','draft'],
    ['月湾酒店有限公司',36,'clerk','pending'],['栖岸酒店有限公司',82,'clerk','returned'],
    ['远山酒店',156,'ling','pending'],['星海酒店',90,'ling','returned'],
    ['青溪酒店',200,'ling','archived'],['望江酒店',126,'ling','review'],
    ['银湖酒店',60,'zhou','archived'],['长风酒店',50,'zhou','draft']
  ]
  for(const [name,employee_count,owner,status] of fixtures){
    const call=async(path,body,who=owner)=>{
      const file=body instanceof FormData
      const headers={Authorization:'Bearer '+tokens[who]}
      if(!file)headers['Content-Type']='application/json'
      const response=await fetch(origin+'/v1'+path,{method:body?'POST':'GET',headers,body:file?body:JSON.stringify(body)})
      if(!response.ok)throw Error('演示数据初始化失败 '+path+' '+response.status+' '+await response.text())
      return response.json()
    }
    const c=await call('/clients',{name,employee_count})
    const base='/clients/'+c.id
    const d=await call(base+'/drafts',{month,source:'演示资料 · 酒店岗位与计薪标准',rule,questions:[],resolution:'资料已核对'})
    if(status==='draft')continue
    const v=await call(base+'/rules',{draft:d.id,draft_revision:d.revision,month,rule:d.rule,verified:Object.keys(d.rule),source:d.source,questions:[]})
    if(status==='pending')continue
    await call(base+'/rules/'+v.id+'/decision',{approve:status!=='returned',comment:status==='returned'?'请将夜餐补助由每班25元调整为每班30元后重新提交。':'批准并发布'},'manager')
    if(!['archived','review'].includes(status))continue
    const files=await monthlySample(month,{...c,version:v.id},call)
    const b=await call(base+'/batches',{month,mode:'tables'})
    const path=base+'/batches/'+b.id
    const form=new FormData()
    form.append('revision',b.revision)
    const keys=['roster','attendance','deductions','meals','metrics']
    files.forEach((file,index)=>form.append(keys[index],file))
    const review=await call(path+'/tables',form)
    if(status==='review')continue
    const confirmed=await call(path+'/confirm',{confirmed:review.issues,revision:review.revision,note:'演示资料，已核对跨期餐费'})
    const result=await call(path+'/calculate',{revision:confirmed.revision})
    await call(path+'/archive',{revision:result.revision})
  }
}
