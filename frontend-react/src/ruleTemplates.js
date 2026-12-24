// Neutral starting structures for first drafts. Never seed another client's pay.
export const templates = {monthly:'基础月薪',night:'月薪＋夜餐补助'}
export const templatePrompt = '选择通用规则'

function amount(value){
  return /^\d+(\.\d{1,2})?$/.test(value) && Number(value)>0 && Number(value)<1e10
}
export function templateAttachment({kind,jobs,minimum,divisor,night}){
  if(!Object.hasOwn(templates,kind))throw Error('请选择规则模板。')
  const entries=jobs.map(({job,pay})=>[job.trim(),pay])
  if(!entries.length||entries.some(([name])=>!name||name.length>100))throw Error('请填写岗位名称。')
  if(new Set(entries.map(([name])=>name)).size!==entries.length)throw Error('岗位名称重复，请合并或更名。')
  if(!amount(divisor)||Number(divisor)>31)throw Error('请填写有效的月折算天数，最多 31 天。')
  if(![minimum,...entries.map(([,pay])=>pay),...(kind==='night'?[night]:[])].every(amount))
    throw Error('金额必须大于零，最多保留两位小数。')
  return {
    kind:'rule-template',name:'通用规则 · '+templates[kind],
    rule:{
      base:Object.fromEntries(entries),minimum,divisor,night_rate:kind==='night'?night:0,
      performance:0,quality:0,safety:0,holiday_by_base:[],excluded:[],
      tiers:[[0,0]],meal_rates:[0,0,0],leave_calendar:'weekdays',probation:'base_only'
    }
  }
}
