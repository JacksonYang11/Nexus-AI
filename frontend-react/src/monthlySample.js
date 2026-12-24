// Explicit opt-in from the local hotel preview. The normal upload path checks every workbook.
export async function monthlySample(month,client,api){
  const [{utils,write},rules]=await Promise.all([import('xlsx'),api('/clients/'+client.id+'/rules')])
  const active=rules.find(r=>r.id===client.version&&r.status==='published'&&r.month<=month)
  const roles=Object.keys(active?.rule?.base||{})
  if(!roles.length)throw Error('当月没有可用的岗位标准，请先核对生效规则。')
  const [year,m]=month.split('-').map(Number)
  const days=Array.from({length:new Date(year,m,0).getDate()},(_,i)=>i+1)
  const staff=Array.from('甲乙丙丁戊己',(tag,i)=>['T-00'+(i+1),'员工'+tag,roles[i%roles.length]])
  const shared=['员工编号','姓名','工资所属期']
  const sheets={
    员工主数据:[['员工主数据'],['演示资料'],[month],['员工编号','姓名','岗位','部门','备注','状态'],
      ...staff.map(row=>[...row,'运营部','','正常'])],
    考勤:[[...shared,'岗位','法定节假日加班天数',...days],
      ...staff.map(([id,name,job],i)=>[id,name,month,job,0,...days.map(d=>['白','白','夜','休','休'][((d+i)%5)])])],
    扣款:[[...shared,'扣款金额','扣款项目'],[...staff[0].slice(0,2),month,0,'工作质量考核']],
    用餐:[[...shared,'早餐次数','中餐次数','晚餐次数','个人餐费','说明','备注','归属'],
      ...staff.map(([id,name])=>[id,name,month,3,5,2,50,'','','当月']),
      [...staff[0].slice(0,2),month,0,0,0,32,'','','跨期']],
    月度指标:[['字段','数值','单位','工资所属期'],['散客房间数',180,'间',month]]
  }
  return Object.entries(sheets).map(([label,rows])=>{
    const book=utils.book_new()
    utils.book_append_sheet(book,utils.aoa_to_sheet(rows),label)
    return new File([write(book,{type:'array',bookType:'xlsx'})],'演示·'+label+'.xlsx',
      {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
  })
}
