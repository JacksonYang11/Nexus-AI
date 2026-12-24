// One monthly payroll per client. Rule work and a payroll can coexist.
const ruleState = {
  'gui.draft':'draft', 'gui.submitted':'pending', 'gui.returned':'returned',
  'gui.published':'published', 'gui.sent':'sent'
}
const priority = ['returned','review','paused','images','tables','confirmed','audited','draft','setup','pending','ready','archived']

export function overview(board, events=[]) {
  const rules = new Map()
  for(const e of events) {
    if(!ruleState[e.action] || e.month!==board.month)continue
    if((rules.get(e.client)?.seq ?? -1)<e.seq)rules.set(e.client,e)
  }
  const clients=new Map(board.clients.map(c=>[c.id,c]))
  const groups=Object.fromEntries(['mine','unstarted','all','intake','runs',...priority].map(id=>[id,[]]))
  const returned=new Map()
  function item(client,status,period=board.month,target,reason) {
    const rule=['returned','draft','pending','setup','ready'].includes(status)
    const selection=rule
      ? {client,section:'rules',target:['returned','pending'].includes(status)?target:null,draft:status==='draft'?target:null}
      : {client,batch:target}
    return {client,status,period,selection,reason,handler:rule?client.owner:(client.handler||client.owner),
      key:[client.id,period,status,target].join(':')}
  }
  // Returned rules can have a different effective month. Keep those dates visible in My tasks.
  for(const t of board.todos) {
    const client=clients.get(t.client)
    if(!client)continue
    const row=item(client,t.action,t.month,t.target,t.reason)
    if(t.action==='returned' && t.month===board.month)returned.set(client.id,row)
    groups.mine.push(row)
  }
  for(const c of board.clients) {
    const event=rules.get(c.id)
    const back=returned.get(c.id)
    const state=ruleState[event?.action]
    const rule=back || (['draft','pending'].includes(state)?item(c,state,board.month,event.target):
      !c.version?item(c,'setup'):null)
    if(rule)groups[rule.status].push(rule)
    let run
    if(c.task) {
      run=item(c,c.task.status,c.task.month,c.task.batch)
      groups.runs.push(run)
      groups[run.status]?.push(run)
      if(['images','tables'].includes(run.status))groups.intake.push(run)
    }else groups.unstarted.push(rule || item(c,'ready'))
    groups.all.push(back || run || rule || item(c,'ready'))
  }
  for(const key of ['mine','all','unstarted','runs']) {
    groups[key].sort((a,b)=>priority.indexOf(a.status)-priority.indexOf(b.status))
  }
  return groups
}
