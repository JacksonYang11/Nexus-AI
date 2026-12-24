import Icon from './Icon.jsx'
import './monthlyDesk.css'

const steps={
  task:['dispatch','确认任务'],policy:['rules','核对生效规则'],scan:['scan','扫描月表'],
  match:['evidence','核对资料'],roll:['calculator','计算工资'],compare:['compare','比对明细与汇总'],pack:['folder','整理报表']
}

// Intentionally no company records here. Findings belong to the evidence panel.
function Sheet(){
  return <div className="mp-sheet">
    {Array.from({length:5},(_,i)=><span key={i}><i/><i/><i/></span>)}
  </div>
}

export default function MonthlyDesk({phase,warning=false}){
  const [icon,label]=steps[phase]
  return <div aria-hidden="true" className="wen-screen mp-desk" data-phase={phase} data-warning={warning}>
    <div className="wen-caption"><Icon name={warning?'warning':icon} size={17}/>{warning&&phase==='match'?'定位待核记录':label}</div>
    {phase==='task'?<div className="mp-route"><Icon name="company-profile"/><i/><Icon name="calendar"/><i/><Icon name="verified"/></div>:
      phase==='roll'?<div className="mp-math">
        {['+','×','Σ'].map((symbol,i)=><div key={symbol} style={{'--order':i}}>
          <b>{symbol}</b><span/>{[0,1,2,3,4].map(j=><i key={j} style={{'--offset':j+i}}/>)}
        </div>)}
      </div>:phase==='pack'?<div className="mp-pack"><i/><i/><i/><b><Icon name="archive"/></b></div>:
      <div className="mp-sheets"><Sheet/>{phase==='compare'&&<Sheet/>}<em/></div>}
  </div>
}
