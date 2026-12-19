import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Office, Conversation, ProjectFlow, bindMain, deskActors } from './runtime.js'
import Home from './pages/Home.jsx'
import Cabinet from './pages/Cabinet.jsx'
import Desk from './pages/Desk.jsx'
import Flow from './pages/Flow.jsx'
import Album from './Album.jsx'
import Icon from './Icon.jsx'

const pages = { home: Home, files: Cabinet, desk: Desk, flow: Flow }

function Header({ screen, album }) {
  return (
    <header>
      <button className="brand" aria-label="Nexus-AI，查看员工工牌" aria-haspopup="dialog"
        onClick={() => album.current?.(screen.role ?? 4)}>
        <img src="./Nexus-AI-nav.svg" width="150" height="28" alt="Nexus-AI" draggable={false} />
      </button>
      <button id="openFiles" aria-pressed={screen.page === 'files'} onClick={() => Office.files()}>
        <Icon name="folder" /> 文件柜
      </button>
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
    <>
      <div className="ambient"><i /></div>
      <Header screen={screen} album={album} />
      <main tabIndex={-1} ref={container}>
        {ready && <Page key={screen.serial} {...screen} />}
      </main>
      <Album album={album} />
    </>
  )
}
