import { officeIcons } from './shared/ui.js'

export default function Icon({ name, ...attrs }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.4"
      fill="none" strokeLinecap="round" strokeLinejoin="round" {...attrs}>
      <path d={officeIcons[name] ?? officeIcons.list} />
    </svg>
  )
}
