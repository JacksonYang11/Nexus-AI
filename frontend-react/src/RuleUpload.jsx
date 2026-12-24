import {useLayoutEffect,useRef,useState} from 'react'
import {folderArtwork} from './shared/folderArtwork.js'
import './styles/folderArtwork.css'
import {CustomerFile,previewable} from './CustomerFiles.jsx'
import Icon from './Icon.jsx'

import {templates,templateAttachment,templatePrompt} from './ruleTemplates.js'

const artwork={__html:folderArtwork()}
export const materialAccept='.docx,.xlsx,.xls,.csv,.tsv,.pdf,.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff,.txt,.md,.zip,.json'
export function ruleFileError(files){
  if(files.length>20)return '每次最多选择 20 份资料。'
  let total=0
  for(const file of files){
    if(!materialAccept.split(',').includes(file.name.slice(file.name.lastIndexOf('.')).toLowerCase()))
      return file.name+' · 暂不支持此格式，请转换后再上传。'
    if(!file.size)return '文件是空的，请重新选择。'
    if(file.size>12000000)return '文件超过 12 MB，请重新选择。'
    total+=file.size
  }
  return total>30000000?'资料合计超过 30 MB，请分批上传。':''
}

function TemplateForm({back,attach,suggestions}){
  const [kind,setKind]=useState('monthly')
  const [jobs,setJobs]=useState(suggestions?.length?suggestions:[{job:'',pay:''}])
  const [minimum,setMinimum]=useState(''),[divisor,setDivisor]=useState('21.75')
  const [night,setNight]=useState(''),[error,warn]=useState('')
  function edit(i,key,value){
    setJobs(rows=>rows.map((row,index)=>index===i?{...row,[key]:value}:row))
  }
  function submit(e){
    e.preventDefault()
    try{attach(templateAttachment({kind,jobs,minimum,divisor,night}))}
    catch(err){warn(err.message)}
  }
  return <form className="nc-template" onSubmit={submit} onChange={()=>warn('')}>
    <div className="nt-kinds">
      {Object.entries(templates).map(([id,label])=><button key={id} type="button" aria-pressed={kind===id}
        onClick={()=>{setKind(id);warn('')}}>
        <Icon name={id==='monthly'?'payroll':'attendance'}/>{label}
      </button>)}
    </div>
    {!!suggestions?.length&&<p>{suggestions.some(j=>!j.pay)?'同一岗位有多个底薪标准，已留空，请对照原表确认。':'岗位和底薪来自刚才的表格，请核对。'}</p>}
    <div className="nt-jobs">
      {jobs.map(({job,pay},i)=><div key={i}>
        <label>岗位名称<input required maxLength={100} value={job} onChange={e=>edit(i,'job',e.target.value)}/></label>
        <label>岗位底薪（元/月）<input required inputMode="decimal" value={pay} onChange={e=>edit(i,'pay',e.target.value)}/></label>
        {jobs.length>1&&<button type="button" aria-label="移除岗位" onClick={()=>setJobs(jobs.filter((_,j)=>i!==j))}><Icon name="close"/></button>}
      </div>)}
      <button type="button" className="nt-add" onClick={()=>setJobs([...jobs,{job:'',pay:''}])}><Icon name="add"/>添加岗位</button>
    </div>
    <div className="nt-values">
      <label>最低工资（元/月）<input required inputMode="decimal" value={minimum} onChange={e=>setMinimum(e.target.value)}/></label>
      <label>月折算天数<input required inputMode="decimal" value={divisor} onChange={e=>setDivisor(e.target.value)}/></label>
      {kind==='night'&&<label>夜餐补助（元/班）<input required inputMode="decimal" value={night} onChange={e=>setNight(e.target.value)}/></label>}
    </div>
    <p>按最低工资折算法定加班，试用期只发底薪。绩效、质量、安全考核和三餐费用暂不计入。</p>
    {error&&<div role="alert" className="nc-error">{error}</div>}
    <div className="nt-actions">
      <button type="button" onClick={back}><Icon name="back"/>返回上传</button>
      <button className="nc-primary" type="submit">放入对话<Icon name="arrow"/></button>
    </div>
  </form>
}

function stage(files,batch,monthly){
  const next=[...files,...batch]
  const error=monthly&&next.some(f=>!/[.](xlsx|png|jpe?g)$/i.test(f.name))?'请上传 Excel（.xlsx）、JPG 或 PNG 文件。':ruleFileError(next)
  return {files:error?files:next,error}
}
function fileSize(bytes){
  if(bytes<1000)return bytes+' B'
  return bytes<1000000?Math.ceil(bytes/1000)+' KB':(bytes/1000000).toFixed(2)+' MB'
}

export default function RuleUpload({monthly,month,sample,company,existing,incoming,onPick,onClose,allowTemplate,startTemplate,suggestions}){
  const [editing,edit]=useState(startTemplate&&allowTemplate)
  const dialog=useRef(null),picker=useRef(null),list=useRef(null)
  const [drag,highlight]=useState(false)
  // Keep edits local until confirmation, including files dropped onto the composer.
  const [{files,error},setDraft]=useState(()=>stage(existing,incoming,monthly))
  const [preparing,prepare]=useState(false)
  const hasFiles=files.length>0
  useLayoutEffect(()=>{
    const node=dialog.current
    node.showModal()
    return ()=>node.close()
  },[])
  useLayoutEffect(()=>{
    if(list.current)list.current.scrollTop=list.current.scrollHeight
  },[files.length])
  function choose(items){
    const batch=Array.from(items)
    if(batch.length)setDraft(draft=>stage(draft.files,batch,monthly))
  }
  return <dialog ref={dialog} id="intakeDialog" className={'nc-upload'+(drag?' intake-drop':'')}
    aria-labelledby="rule-upload-title" onCancel={onClose}
    onDragOver={e=>{e.preventDefault();if(!editing)highlight(true)}}
    onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget))highlight(false)}}
    onDrop={e=>{e.preventDefault();highlight(false);if(!editing)choose(e.dataTransfer.files)}}>
    <header>
      <div><h2 id="rule-upload-title">{editing?'通用规则模板':monthly?'上传月度资料':'上传资料'}</h2><small><span translate={company?'no':undefined}>{company||'新建公司'}</span>{monthly?' · '+month:''}　/　小文</small></div>
      <button type="button" onClick={onClose} aria-label="关闭上传资料"><Icon name="close"/></button>
    </header>
    {editing?<TemplateForm suggestions={suggestions} back={()=>edit(false)} attach={onPick}/>:<>
    <input hidden type="file" multiple accept={monthly?'.xlsx,.jpg,.jpeg,.png':materialAccept} ref={picker}
      onChange={e=>{if(e.target.files.length)choose(e.target.files);e.target.value=''}}/>
    <button type="button" id="fileDrop" data-picked={hasFiles}
      onClick={()=>picker.current.click()} aria-label="选择上传资料">
      <span dangerouslySetInnerHTML={artwork}/>
      {hasFiles?<b><em>继续添加文件</em>，或拖到这里</b>:
        <><b>将文件拖到这里，或 <em>选择文件</em></b>{monthly?<small>员工主数据、考勤、扣款、用餐、月度指标（.xlsx）<br/>可附客户发来的照片、截图（JPG、PNG）</small>:<small>Word（DOCX）、Excel、PDF、图片、ZIP、CSV、TXT、JSON 等<br/>支持多选 · 单份 12 MB 以内，合计不超过 30 MB</small>}</>}
    </button>
    {error&&<p role="alert" className="nc-error">{error}</p>}
    {hasFiles&&<ul ref={list} className="nc-pending">
      {files.map((file,i)=><li key={i}>
        <Icon name="document"/>
        <span translate="no" title={file.name}>{previewable(file.name)?<CustomerFile filename={file.name} file={file}/>:file.name}</span>
        <small>{fileSize(file.size)}</small>
        <button type="button" aria-label={'移除 '+file.name} onClick={()=>
          setDraft({files:files.filter((_,index)=>index!==i),error:''})}><Icon name="close" size={17}/></button>
      </li>)}
    </ul>}
    {sample&&!hasFiles&&<button type="button" className="nc-sample" disabled={preparing} onClick={async()=>{
      prepare(true)
      try{choose(await sample())}catch(e){setDraft(prev=>({...prev,error:e.message}))}
      finally{prepare(false)}
    }}><Icon name="table"/>{preparing?'正在准备月表…':'使用演示资料'}<Icon name="arrow"/></button>}
    {allowTemplate&&!hasFiles&&<button className="nc-sample" type="button" onClick={()=>{setDraft({files:[],error:''});edit(true)}}>
      <Icon name="template"/>没有制度资料？{templatePrompt}<Icon name="arrow"/>
    </button>}
    <div className="nc-pick-actions">
      <small role="status">已选择 <strong>{files.length} / 20</strong> · {fileSize(files.reduce((sum,f)=>sum+f.size,0))} / 30 MB</small>
      <button type="button" onClick={onClose}>取消</button>
      <button type="button" className="nc-primary" disabled={!hasFiles&&!existing.length} onClick={()=>onPick(files)}>确定</button>
    </div>
    </>}
    <footer><Icon name="lock"/>点击发送后，小文才会接收文件。</footer>
  </dialog>
}
