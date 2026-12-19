import { Office } from './office.js'
import { getAccount } from '../accounts.js'

const destinations = {
  'work/clients': 'clients',
  'work/tasks': 'todos',
  'work/overview': 'board',
  'work/batch': 'payroll',
}

// Keep the repository guide's scripts, styles and chapter hashes inside its own document.
export function createGuide(close) {
  const frame = document.createElement('iframe')
  frame.title = '算薪流程指南'
  frame.src = './guide/docs/index.html'
  frame.onload = () => {
    const doc = frame.contentDocument
    const win = frame.contentWindow
    const link = doc.getElementById('prototype')
    if (!link) return
    const style = doc.createElement('style')
    style.textContent = `
      header .brand {display:none}
      #guideStart { border-radius:12px; padding:8px 15px; background:var(--lime); color:#171e12; font-size:14px; font-weight:550; white-space:nowrap }
      #guideStart:hover { background:#dae9af }
      #guideStart::after { content:"↗"; margin-left:9px }
      @media(min-width:901px){header .frame{height:56px} #team{margin-left:auto;margin-right:20px}}
      @media(max-width:365px){#team .faces {display:none} #guideStart {padding:8px 11px}}
    `
    doc.head.append(style)
    if (frame.parentElement && !frame.parentElement.hidden) frame.focus()

    // This entry opens the chapter's workspace. The footer remains step-specific.
    const start = doc.createElement('button')
    start.id = 'guideStart'
    start.type = 'button'
    doc.getElementById('team').after(start)
    const chapter = () => doc.querySelector('#chapters [aria-current]').hash.slice(1).split('/')[0]
    const sales = () => getAccount().id === 'sales'
    start.onclick = () => {
      const key = chapter()
      close()
      if (key === 'setup') return sales() ? Office.setup() : Office.clients()
      if (key === 'change') return sales() ? Office.setup('A',1,'edit') : Office.company('A','rules')
      Office.changePeriod('2026-08')
      if (key === 'monthly') Office.company('A','payroll')
      else Office.payroll()
    }

    // render() in flow-guide.js assigns a legacy URL for each new step.
    function syncDestination() {
      start.textContent = {
        setup:sales() ? '新建公司' : '查看客户',
        monthly:'进入当期算薪',
        change:sales() ? '修改规则' : '查看规则',
        batch:'进入批量算薪',
      }[chapter()]
      const path = link.hash.slice(1)
      const route = destinations[path] || path.replace(/^work\//, 'company/')
      link.href = new URL('#' + route, window.location.href)
    }
    syncDestination()
    win.addEventListener('hashchange', syncDestination)
    link.onclick = e => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return
      e.preventDefault()
      const [page, code, detail] = link.hash.slice(1).split('/')
      close()
      if (page === 'company') Office.company(code, detail)
      else if (page === 'files') Office.files(code, detail)
      else if (Object.values(destinations).includes(page)) Office[page]()
    }

    // Reading the guide must not add entries to the main workspace's Back history.
    doc.addEventListener('click', e => {
      const anchor = e.target.closest('a[href^="#"]')
      if (!anchor || e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey) return
      e.preventDefault()
      win.location.replace(anchor.href)
    })
    win.addEventListener('keydown', e => {
      if (doc.querySelector('dialog[open]') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
        return
      }
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || e.target.matches('input, select')) return
      const step = doc.querySelector('#steps [aria-current]')
      const next = e.key === 'ArrowLeft' ? step.previousElementSibling : step.nextElementSibling
      e.preventDefault()
      e.stopPropagation()
      if (next) win.location.replace(next.href)
    }, true)
  }
  return frame
}
