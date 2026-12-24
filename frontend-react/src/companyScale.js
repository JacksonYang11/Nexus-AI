export function companyScale(value){
  const label=String(value||'').trim()
  const named={微:'small',小:'small',中:'medium',大:'large'}[label[0]]
  if(named)return {size:named,label}
  const count=Number(label.match(/^\d+/)?.[0])
  if(!count)return {size:'neutral',label:''}
  return {size:count>=300?'large':count>=50?'medium':'small',label:/人/.test(label)?label:label+' 人'}
}
