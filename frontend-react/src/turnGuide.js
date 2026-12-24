// The current question belongs to one company, period and revision. Clarifications
// stay in this conversation; only a valid business answer can update a record.
export const why='为什么不能继续'
export const remaining='现在还缺什么'
export const confirmed='已确认了什么'
export const later='稍后处理'
export const pickPeriod='打开薪资核算选月'
export const legacyMinimum='各地市分别执行哪个月最低工资标准？'
export const uniformMinimum='各地市是否执行统一的月最低工资？如统一，请告诉我每月多少元；如有差异，请回复“各地标准不同”。'
export const questionText=q=>q===legacyMinimum?uniformMinimum:q

export function intent(text){
  const s=text.trim().replace(/[。？?!！\s]/g,'')
  if(/^(稍后处理|先停一下|先放着|先暂存|先不处理|暂不处理|先保存进度)$/.test(s))return 'pause'
  if(/^(为什么|为何|怎么)(还|又)?(卡住|不动|不能继续|无法继续|不继续|没反应|一直问|过不去|不行|没法继续|重复提问)?(了|呢|啊|呀)?$|^(卡在哪|哪里出问题了|为什么卡在这里|哪里卡住了|卡住了)$/.test(s))return 'why'
  if(/^(现在|当前|我|我们)?(还)?(缺什么|差什么|有哪些待确认项|需要补充什么|缺哪些资料|有什么问题|缺什么资料|有哪些问题)$/.test(s))return 'missing'
  if(/^(刚刚|刚才|我|已经|现在|目前|我们|已)*(确认|保存|核实|完成)(了|过|过了)?(什么|哪些|哪些内容|哪些事项)$/.test(s))return 'done'
  return ''
}

export function contextFor(ctx,key){
  const id=[ctx.client?.id,ctx.month,ctx.flow,key].join('/')
  if(ctx.state.guidance?.id!==id)ctx.state.guidance={id,attempts:0}
  return ctx.state.guidance
}

export function explain(ctx,{key,agent,done,reason,next,options=[],example='',details}){
  const state=contextFor(ctx,key)
  const mode=intent(ctx.text)
  const hints=[...new Set(options)]
  const tell=(text,buttons)=>ctx.ask(agent,text,buttons,details)
  if(mode==='pause'){
    state.attempts=0
    return tell('先停在这里。'+done+' '+next,hints)
  }
  if(mode==='done')return tell(done,hints)
  if(mode==='why'||mode==='missing')return tell((mode==='why'?done+' ':'')+reason+' '+next,hints)
  if(++state.attempts>=3){
    return tell('我先停在这一步，不再反复询问。'+reason+' '+done+' '+next,[...new Set([...hints,later])])
  }
  if(state.attempts===2)return tell(reason+' '+(example||next),[...new Set([...hints,later])])
  return tell(reason+' '+next,hints)
}

const digits=['','一','二','三','四','五','六','七','八','九','十','十一','十二']
const periodPattern=/(?<!\d)(?:(20\d{2})\s*年\s*)?(\d{1,2}|十一|十二|[一二三四五六七八九十])\s*月|(?<!\d)(20\d{2})-(\d{2})(?!\d)/g
export function periods(text,month){
  return [...text.matchAll(periodPattern)].map(m=>{
    const part=m[2]||m[4], n=Number(part)||digits.indexOf(part)
    return n>=1&&n<=12?(m[1]||m[3]||month.slice(0,4))+'-'+String(n).padStart(2,'0'):null
  })
}
export function periodGuard(ctx,minimum=false){
  const {text,month}=ctx
  const all=periods(text,month)
  if(!all.length)return false
  const switching=/(切换|换到|转到|切到|改办|办理月份改|核算月份改|算薪月份改)/.test(text)&&!(/参考|标准/.test(text)&&!/办理月份|核算月份|算薪月份/.test(text))
  const reference=minimum&&!switching&&!ctx.files.length&&
    !/算薪|核算|归档|生效|考勤|工资表|送审|提交|夜餐|夜班/.test(text)
  if(reference&&all.every(Boolean))return false
  if(all.every(p=>p===month)&&!switching)return false
  const problem=all.includes(null)?'月份需要在 1 到 12 月之间。':
    '当前办理 '+month+'，这条消息提到了'+[...new Set(all)].join('、')+'。'
  if(ctx.flow==='change'){
    ctx.ask('lan',problem+' 请在对话上方选择拟生效月，再发送要求。本次没有写入。',['查看当前规则'])
    return true
  }
  ctx.ask('lan',problem+' 我没有变更月份或提交操作。要办理其他月份，请在薪资核算中选择月份。'+
    (ctx.files.length?'附件还没有上传。':''),[pickPeriod,why])
  return true
}

export function periodAnswer(ctx,key){
  const {text,month}=ctx
  const refs=periods(text,month)
  if(!refs.length)return false
  const state=contextFor(ctx,key)
  const p=refs[0]
  const label=p?.replace(/^(\d+)-0?(\d+)$/,'$1年$2月')
  if(!p||refs.length!==1||/[?？]|不按|不要|别用|取消/.test(text)){
    delete state.reference
    explain(ctx,{key,agent:'gui',done:'草稿没有改动。',reason:'我还不能确定要参考哪一期标准。当前办理月份仍是 '+month+'。',next:'请单独说明要参考的月份。',options:['参考当月标准',remaining,later]})
  }else if(p!==month&&!/标准|参考|沿用|采用/.test(text)){
    delete state.reference
    state.ambiguous=label
    explain(ctx,{key,agent:'gui',done:'当前仍在办理 '+month+'，草稿没有改动。',
      reason:'你提到'+label+'，但当前办理的是 '+month+'。我还不能确定你要改哪一个月份。',
      next:'是参考该月的最低工资标准，还是想改办该月的工资？',
      example:'选择参考标准只影响这轮答复。要换核算月份，请打开薪资核算选月。',
      options:['参考'+label+'的标准',pickPeriod,'参考当月标准']})
  }else{
    if(state.reference!==p)state.attempts=0
    delete state.ambiguous
    state.reference=p
    explain(ctx,{key,agent:'gui',done:'草稿仍保留在 '+month+'。',reason:'我理解你说的是'+label+'的标准。现有资料没有确认统一金额，单凭月份无法得出最低工资。',
      next:'如果各地统一，请回复“统一为…元”。如不统一，请告诉我各地标准不同。',
      example:'请把金额和单位一起发来，也可以先查看待核实项。',options:['各地标准不同',remaining,later]})
  }
  return true
}
