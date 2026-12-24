import {useState,useEffect,useRef} from 'react'
import Icon from './Icon.jsx'

export const previewable=name=>/\.(?:xlsx?|csv|tsv|pdf|png|jpe?g|webp|bmp|gif|docx|txt|md|json)$/i.test(name)
export function CustomerFile({api,path,download,filename,label=filename,file,highlight=false}){
  const [busy,setBusy]=useState(false)
  const [error,fail]=useState('')
  const active=useRef(false)
  const item=useRef(null)
  useEffect(()=>{
    if(highlight)item.current?.scrollIntoView({block:'nearest'})
  },[highlight])
  useEffect(()=>{active.current=true;return ()=>{active.current=false}},[])
  async function open(){
    if(busy)return
    setBusy(true);fail('')
    try{
      const blob=file||await api.file(path)
      if(blob.size>12*1024*1024)throw Error('文件超过 12 MB，请下载后查看。')
      const input=file||new File([blob],filename)
      const [{IntakeData},{openPreview}]=await Promise.all([import('./shared/intake-data.js'),import('./shared/file-preview.jsx')])
      let doc
      if(/\.(docx|txt|md|json)$/i.test(filename)){
        const text=/\.docx$/i.test(filename)?await IntakeData.readRuleText(input):await input.text()
        doc={kind:'text',name:filename,text}
      }else doc=await IntakeData.read(input)
      const release=()=>IntakeData.release(doc)
      if(!active.current)return release()
      openPreview(doc,0,release)
    }catch(e){fail(e.message||'文件暂时无法预览，请下载后查看。')}
    finally{setBusy(false)}
  }
  const canPreview=previewable(filename)
  return <span className="cf-item" ref={item} data-highlight={highlight}>
    {canPreview&&<button type="button" className="cf-preview" disabled={busy} onClick={open} title={'预览 '+filename}>
      <Icon name="preview"/>{busy?'读取中…':label}</button>}
    {download&&<button type="button" aria-label={'下载'+label} title={'下载 '+filename}
      onClick={()=>{fail('');download(path,filename).catch(e=>fail(e.message))}}><Icon name="download"/>{!canPreview&&label}</button>}
    {error&&<small role="alert">{error}</small>}
  </span>
}
