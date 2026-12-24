import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Office, Conversation, ProjectFlow, bindMain, deskActors, secretaryGreeting } from './runtime.js'
import Workbench from './pages/Workbench.jsx'
import Home from './pages/Home.jsx'
import AccountMenu from './pages/AccountMenu.jsx'
import SideNav from './pages/SideNav.jsx'
import BoardArt from './pages/BoardArt.jsx'
import Cabinet from './pages/Cabinet.jsx'
import SetupDesk from './pages/SetupDesk.jsx'
import Desk from './pages/Desk.jsx'
import Flow from './pages/Flow.jsx'
import Album from './Album.jsx'
import { show } from './shared/office.js'
import { getAccount } from './accounts.js'
import CorrectionReview from './pages/CorrectionReview.jsx'
import { AppearanceProvider, useText } from './pages/Appearance.jsx'
import Contract from './pages/Contract.jsx'
import Icon from './Icon.jsx'
import './styles/transitions.css'
import "./styles/desk-states.css"
import "./styles/office-states.css"

const albumRoutes = {
  get page(){return Office.page},
  enter(index){if(index !== Office.role) show(index)},
  sales: () => getAccount().id === 'sales',
  start(key) {
    if (key === 'setup') return this.sales() ? Office.setup() : Office.clients()
    if (key === 'change') return this.sales() ? Office.setup('A',1,'edit') : Office.company('A','rules')
    Office.changePeriod('2026-08')
    if (key === 'monthly') Office.company('A','payroll')
    else Office.payroll()
  },
  visit(page, code, detail) {
    if (page === 'company') Office.company(code, detail)
    else if (page === 'files') Office.files(code, detail)
    else if (['clients','todos','board','payroll'].includes(page)) Office[page]()
  },
}

const pages = { board: Workbench, clients: Workbench, materials: Workbench, payroll: Workbench, todos: Workbench, company: Workbench, home: Home, files: Cabinet, desk: Desk, setup: SetupDesk, flow: Flow }

function Header({ screen, album }) {
  const ui = useText();
  const [accountHost, setAccountHost] = useState(null)
  const business = pages[screen.page] === Workbench || screen.page === 'files'
  const openAlbum = () => album.current?.(screen.role ?? 4)
  const parent = screen.page === 'home' && screen.zoomParent
  const label = { board: '返回工作台', clients: '返回客户中心', materials: '返回客户中心', payroll: '返回薪资核算', company: '返回公司详情', files: '返回客户资料', todos: '返回待办' }[parent]
  return (
    <header>
      {business && <SideNav screen={screen} openAlbum={openAlbum} accountRef={setAccountHost} />}
      <button className="brand" aria-label={ui("Nexus-AI，查看员工工牌")} aria-haspopup="dialog"
        onClick={openAlbum}>
        <img src="./Nexus-AI-nav.svg" width="150" height="28" alt="Nexus-AI" draggable={false} />
      </button>
      <span className="environment-label">{ui("脱敏演示环境")}</span>
      {pages[screen.page] === Workbench ? <div id="workbenchTools" /> : !business && <nav className="line">
        <button id="openBoard" title={ui(label || "打开工作台")} onClick={Office.switchBoard}>
          <Icon name={label ? 'back' : 'work'} />{ui("工作台")}
        </button>
        {screen.page !== 'setup' && <button id="openFiles" onClick={() => Office.materials(Office.active)}>
          <Icon name="folder" /> {ui("客户资料")}
        </button>}
      </nav>}
      {screen.page === 'files' && <button className="wb-secretary am-files-home" aria-label={ui("阿岚，进入数字员工办公室")} onClick={Office.switchHome}>
        <img src={secretaryGreeting} alt=""/><span>{ui("阿岚")}</span><Icon name="arrow"/>
      </button>}
      <AccountMenu accountHost={business ? accountHost : null} />
    </header>
  )
}

export default function App() {
  const album = useRef(null)
  const container = useRef(null)
  const [ready, setReady] = useState(false)
  const screen = useSyncExternalStore(Office.subscribe, Office.getSnapshot)
  const Page = pages[screen.page]

  // Document widgets resolve their host during their own layout effects.
  useLayoutEffect(() => {
    bindMain(container.current)
    setReady(true)
    return Office.start({ Conversation, ProjectFlow })
  }, [])

  useLayoutEffect(() => {
    document.body.dataset.page = screen.page
    if (!ready) return
    for (const [index, actor] of deskActors) {
      actor.el.style.viewTransitionName = 'employee-' + index
    }
    window.scrollTo(0, screen.y)
    container.current.focus({ preventScroll: true })
    return () => deskActors.clear()
  }, [ready, screen])

  return (
    <AppearanceProvider>
      <CorrectionReview />
      <Contract key={screen.serial} />
      <BoardArt />
      <Header screen={screen} album={album} />
      <main tabIndex={-1} ref={container}>
        {ready && <Page key={screen.serial} {...screen} />}
      </main>
      <Album album={album} routes={albumRoutes} />
    </AppearanceProvider>
  )
}
