export const payrollParts=Object.entries({base:'基本工资',performance:'绩效',quality:'工作质量',safety:'安全',night:'夜餐补助',leave:'休假考核',share:'年休核增',holiday:'法定加班'})
export const employeeCode=value=>String(value??'').replace(/^INTERNAL-4342B610-/, 'A-')
export function staffFor(batch){
  const roster=batch.data?.employees||[]
  const byCode=new Map(roster.map(p=>[p.code,p]))
  return (batch.result?.rows||roster).map(p=>{
    const record=byCode.get(p.code)||{}
    const gender=record.gender??record.sex??p.gender??p.sex
    return {...record,...p,gender:({M:'男',F:'女','男':'男','女':'女'})[gender]||'',
      sources:p.evidence?.sources||p.sources||record.sources||[]}
  })
}
export function filterPeople(rows,query){
  const term=query.trim().toLowerCase()
  return rows.filter(p=>[employeeCode(p.code),p.name,p.job].some(v=>String(v??'').toLowerCase().includes(term)))
}
export function contractFor(client,person){
  return {kind:'employee',sample:true,version:1,client:client.name,employee:employeeCode(person.code),
    workerName:person.name||'待核实',job:person.job||'待核实',salary:person.parts?.base??null,
    agency:'派遣单位待核实',location:'【工作地点待核实】',hours:'【工时制度待核实】',payday:'【待核实】'}
}
