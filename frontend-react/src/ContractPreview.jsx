import {useState} from 'react'
import Icon from './Icon.jsx'
import {contractPages, downloadContract} from './contract.js'
import './styles/contract.css'

export default function ContractPreview({data, edit, ui=value=>value}) {
  const pages = contractPages(data);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  async function save(format) {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await downloadContract(data, format); }
    catch { setError("下载失败，请重试。"); }
    finally { setBusy(false); }
  }
  return <>
    <div className="lc-pages" tabIndex="0" aria-label={ui(pages[0].title+"全文")}>
      {pages.map(({title,subtitle,fields,sections,signatures},i)=><article key={i} className={fields && "lc-cover"}>
        {title && <h3>{title}</h3>}
        {subtitle && <div className="lc-subtitle">{subtitle}</div>}
        {fields && <dl>{fields.map(([label,value],index)=><div key={index}>
          <dt>{label}</dt><dd>{value}</dd>
        </div>)}</dl>}
        {sections?.map(({heading,lines},n)=><section key={n}>
          {heading && <h4>{heading}</h4>}
          {lines.map((line,j)=><p key={j}>{line}</p>)}
        </section>)}
        {signatures && <div className="lc-signatures">
          {signatures.map((column,index)=><div key={index}>
            {column.map((line,j)=><p key={j}>{line}</p>)}
          </div>)}
        </div>}
        <div className="lc-folio">{ui("脱敏演示 · 未签署")}<span>{ui("第")} {i+1} {ui("页　共")} {pages.length} {ui("页")}</span></div>
      </article>)}
    </div>
    {error && <p role="alert">{ui(error)}</p>}
    <footer>
      {edit&&<button disabled={busy} onClick={edit}><Icon name="back"/>{ui("返回修改")}</button>}
      <button disabled={busy} onClick={()=>save("docx")}><Icon name="download"/>{ui("下载 Word")}</button>
      <button disabled={busy} className="lc-primary" onClick={()=>save("pdf")}><Icon name="download"/>{ui("下载 PDF")}</button>
    </footer>
  </>;
}
