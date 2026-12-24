import {memo,useId} from 'react'

// Symbolic skylines. A roster or a payroll batch never implies company size.
const shapes={
  neutral:[[97,111,36,73],[60,122,23,38]],
  small:[[110,103,26,45],[73,122,40,53]],
  medium:[[115,110,26,57],[81,114,33,82],[55,128,24,36]],
  large:[[147,102,21,55],[75,104,24,62],[110,119,29,94],[49,120,19,36],[76,133,24,54]]
}

function Tower({x,y,w,h,refId}){
  const d=w*.43
  return <g transform={'translate('+x+' '+(y-h)+')'} strokeLinejoin="round" strokeWidth=".95">
    <path d={'M0 0l'+w+' '+(-d)+' '+(-w)+' '+(-d)+' '+(-w)+' '+d+'Z'} fill={'url(#'+refId+'roof)'}/>
    <path d={'M0 0v'+h+'l'+w+' '+(-d)+'v'+(-h)+'Z'} fill={'url(#'+refId+'side)'}/>
    <path d={'M0 0v'+h+'l'+(-w)+' '+(-d)+'v'+(-h)+'Z'} fill={'url(#'+refId+'face)'}/>
    <g strokeWidth=".76">
      {[-1,1].map(sign=><g key={sign} transform={'matrix('+sign+' -.43 0 1 0 0)'}>
        <rect x="3" y="5" width={w-6} height={h-10} stroke="none" fill={'url(#'+refId+(sign===1?'bars':'lines')+')'}/>
        <path d={'M0 3H'+w+'M0 '+(h-5)+'H'+w} opacity=".65"/>
      </g>)}
    </g>
    <path d={'M0 '+h+'V0L'+w+' '+(-d)} stroke="white" opacity=".9" fill="none"/>
    <circle r="1.6" fill="white" stroke="none"/>
  </g>
}

export default memo(function CompanyMark({size}){
  const id='tower'+useId().replace(/[^a-z0-9]/gi,'')
  return <svg aria-hidden="true" viewBox="0 0 190 164" className="company-mark" fill="none" stroke="currentColor">
    <defs>
      {['roof','side','face'].map((side,i)=><linearGradient id={id+side} key={side} x1="0" x2="0.4" y2="1">
        <stop stopColor="currentColor" stopOpacity={[.4,.24,.12][i]}/>
        <stop offset="1" stopColor="var(--nx-panel)" stopOpacity=".92"/>
      </linearGradient>)}
      <pattern id={id+'bars'} patternUnits="userSpaceOnUse" width="5" height="9">
        <path d="M2 0v9" strokeOpacity=".6"/><path d="M0 5h5" strokeOpacity=".3"/>
      </pattern>
      <pattern id={id+'lines'} patternUnits="userSpaceOnUse" width="8" height="6">
        <path d="M0 2h6" strokeOpacity=".8"/><path d="M1 0v6" strokeOpacity=".22"/>
      </pattern>
      <linearGradient id={id+'ground'} x2="0" y2="1"><stop stopColor="white"/><stop offset="1" stopColor="white" stopOpacity="0"/></linearGradient>
      <mask id={id+'fade'}><rect width="190" height="164" fill={'url(#'+id+'ground)'}/></mask>
    </defs>
    <g mask={'url(#'+id+'fade)'} opacity=".75">
      {Array.from({length:10},(_,i)=><path key={i} d={'M0 '+(55+10*i)+'l190 81M0 '+(136+10*i)+'l190 -81'} strokeWidth=".65"/>)}
    </g>
    <path d="M15 112L90 80 178 117 103 150Z M28 117l75 32 63-27" strokeWidth=".9" opacity=".46"/>
    {shapes[size].map(([x,y,w,h],i)=><Tower key={i} {...{x,y,w,h,refId:id}}/>)}
    <path d="M10 123l59 25 33-14m10 8 52-22" strokeWidth=".85" opacity=".75"/>
    <circle cx="10" cy="123" r="1.5" fill="currentColor"/><circle cx="164" cy="120" r="1.3" fill="currentColor"/>
  </svg>
})
