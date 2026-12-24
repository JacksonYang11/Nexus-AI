// V numbers describe publication order within one company. API calls always use the original ID.
export function publishedNames(records) {
  const released=records.filter(r=>r.status==='published').reverse()
    .sort((a,b)=>String(a.updated).localeCompare(String(b.updated)))
  return new Map(released.map((r,i)=>[r.id,'V'+(i+1)]))
}

export function effectiveRule(records,month) {
  return records.filter(r=>r.status==='published' && r.month<=month)
    .sort((a,b)=>b.month.localeCompare(a.month)||String(b.updated).localeCompare(String(a.updated)))[0]
}

function same(a,b) {
  if(a===b)return true
  if(!a || !b || typeof a!=='object' || typeof b!=='object')return false
  const keys=Object.keys(a)
  return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]))
}

export function ruleDiff(before,after) {
  const result={}
  for(const key of new Set([...Object.keys(before),...Object.keys(after)])){
    if(!same(before[key],after[key]))result[key]={before:before[key],after:after[key]}
  }
  return result
}

export function ruleState(record,active,month) {
  if(record.status!=='published')return {draft:'草稿',pending:'待审核',returned:'已退回'}[record.status]||'记录'
  if(record.id===active?.id)return '当月适用'
  return record.month>month?'尚未生效':'历史版本'
}
