import {officeIcons,iconKey,iconRotation} from './shared/ui.js'

export default function Icon({name,size=20,label,...attrs}){
  const key=iconKey(name)
  return <svg data-icon={key} viewBox="0 0 24 24" width={size} height={size}
    aria-hidden={label?undefined:true} role={label?'img':undefined}
    aria-label={label} focusable="false" {...attrs}>
    <use href={officeIcons[key]} transform={iconRotation(name)}/>
  </svg>
}
