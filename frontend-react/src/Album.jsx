import { memo, useLayoutEffect } from 'react'
import { bindAlbum } from './shared/album.js'

// Keep the same dialog and portrait canvases across route changes.
export default memo(function Album({ album }) {
  useLayoutEffect(() => {
    const controller = bindAlbum()
    album.current = controller.open
    return () => {
      controller.destroy()
      album.current = null
    }
  }, [album])

  return (
  <dialog id="badges" aria-label="员工工牌与算薪流程指南">
    <div className="album-shell">
      <header>
        <button id="albumBrand" aria-label="Nexus-AI，关闭工牌" className="brand">
          <img src="Nexus-AI-nav.svg" width="150" height="28" alt="Nexus-AI" draggable="false" />
        </button>
        <nav className="album-tabs" aria-label="工牌和指南">
          <button id="badgeCards" aria-pressed="true" aria-controls="albumStage">员工工牌</button>
          <button id="badgeGuide" aria-pressed="false" aria-controls="guideSlot">流程指南</button>
        </nav>
        <button className="ghost" id="exitAlbum" autoFocus>返回工作室</button>
      </header>
      <div id="albumStage">
        <svg
          className="album-orbit"
          viewBox="0 0 1200 380"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path id="albumArc" d="M-10 342 Q600 -60 1210 342" />
          <use href="#albumArc" y="13" strokeDasharray="1 10" />
          <g id="arcLights"></g>
        </svg>
        <article id="pass" aria-labelledby="badgeName">
          <svg className="pass-arch" aria-hidden="true" viewBox="0 0 400 200">
            <defs><path id="passArc" d="M25 200a175 175 0 0 1 350 0" /></defs>
            <text>
              <textPath
                id="archText"
                href="#passArc"
                startOffset="50%"
                textAnchor="middle"
              ></textPath>
            </text>
            <path
              d="M10 200A190 190 0 0 1 390 200"
              fill="none"
              stroke="currentColor"
              strokeDasharray=".8 5"
            />
          </svg>
          <div id="badgeFace" aria-hidden="true"></div>
          <section className="pass-info" aria-live="polite" aria-atomic="true">
            <div className="pass-title">
              <h2 id="badgeName"></h2>
              <span id="badgeRole"></span><small id="badgeID"></small>
            </div>
            <p id="badgeBio"></p>
            <div id="badgeTools">
              <button id="enterDesk">
                进入工位
                <svg
                  aria-hidden="true"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M5 19 19 5M6 5h13v13" />
                </svg>
              </button>
            </div>
          </section>
        </article>
      </div>
      <div className="album-controls">
        <button id="previous" aria-label="上一张工牌">
          <svg viewBox="0 0 32 20"><path d="M11 2 3 10l8 8M3 10h26" /></svg>
        </button>
        <div><span id="albumcount"></span><small>左右拖动</small></div>
        <button id="next" aria-label="下一张工牌">
          <svg viewBox="0 0 32 20"><path d="m21 2 8 8-8 8M29 10H3" /></svg>
        </button>
      </div>
      <div id="guideSlot" hidden />
    </div>
  </dialog>
  )
})
