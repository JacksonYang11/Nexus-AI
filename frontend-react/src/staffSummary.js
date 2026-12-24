// One current batch per company and payroll period. Rule versions are separate work.
export function staffSummary(board,events,versions,roster=[]){
  const team=new Map()
  function member(name){
    if(!team.has(name))team.set(name,{name,clients:[],reviews:[],completed:0,open:0,issues:0})
    return team.get(name)
  }
  for(const name of roster)member(name)
  const archivedBy=new Map(),submittedAt=new Map()
  for(const e of events){
    if(e.action==='archived')archivedBy.set(e.target,e.actor)
    if(e.action==='gui.submitted')submittedAt.set(e.target,e.at)
  }
  for(const c of board.clients){
    const owner=member(c.owner)
    const task=c.task?.month===board.month?c.task:null
    const archived=task?.status==='archived'
    const handler=archived?archivedBy.get(task.batch):c.handler||c.owner
    owner.clients.push({...c,task,handler})
    if(archived)owner.completed++
    else if(task){
      owner.open++
      owner.issues+=task.issues?.length||0
    }
    for(const r of versions.get(c.id)||[]){
      if(!r.author)continue
      member(r.author).reviews.push({...r,company:c.name,submitted:submittedAt.get(r.id)})
    }
  }
  for(const employee of team.values()){
    employee.reviews.sort((a,b)=>(b.submitted||b.updated).localeCompare(a.submitted||a.updated))
    employee.monthly=employee.reviews.filter(r=>r.month===board.month)
  }
  return [...team.values()].sort((a,b)=>b.clients.length-a.clients.length||a.name.localeCompare(b.name,'zh-CN'))
}
