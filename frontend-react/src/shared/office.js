import { sharedStore } from "../dataStore.js";
import { dataset } from "../localData.js";
import { flushSync } from 'react-dom'
import { byId, main, reduced } from './ui.js'
import { readProfiles, rememberMonth, month, DEMO_MONTH } from '../boardState.js'
import { intent } from '../intent.js'
import { parseRoute, routeURL } from '../routes.js'

// Keep the zoom anchor in the browser history entry, never in the payroll
// project. A nested desk can return to its card, then Home to its own opener.
function anchorFor(target, next) {
  if (!target?.closest) return
  if (next.page === 'board' && target.closest('#openBoard')) return '#openBoard'
  if (next.page === 'home') {
    if (target.closest('.wb-secretary')) return '.wb-secretary'
    if (target.closest('.sn-home')) return '.sn-home'
  }
  if (next.page === 'setup' && target.closest('.wb-new')) return '.wb-new'
  if (next.page === 'setup' && target.closest('.wb-heading .wb-primary')) return '.wb-heading .wb-primary'
  if (next.page === 'desk') {
    for (const cls of ['station', 'relay-station']) {
      if (target.closest('.' + cls)) return `.${cls}[data-actor="${next.role}"]`
    }
  }
  if (next.page === 'flow' || next.page === 'company' || next.page === 'materials') {
    for (const cls of ['project', 'wb-client', 'wb-todo', 'wb-decision']) {
      if (target.closest('.' + cls)) return `.${cls}[data-code="${CSS.escape(next.code)}"]`
    }
  }
}

// Scale each axis to the actual visible bounds. All four edges then travel
// directly from the button or card to the corresponding viewport edges.
function measure(selector) {
  if (!selector) return
  const node = document.querySelector(selector)
  if (!node) return
  const rect = node.getBoundingClientRect()
  const left = Math.max(0, rect.left), top = Math.max(0, rect.top)
  const w = Math.min(innerWidth, rect.right) - left, h = Math.min(innerHeight, rect.bottom) - top
  if (w <= 0 || h <= 0) return
  const sx = w / innerWidth, sy = h / innerHeight
  const x = left + (w - innerWidth) / 2, y = top + (h - innerHeight) / 2
  const radius = parseFloat(getComputedStyle(node).borderTopLeftRadius) || 12
  return {
    transform: `translate(${x}px, ${y}px) scale(${sx}, ${sy})`,
    clip: `inset(0 round ${radius / sx}px / ${radius / sy}px)`,
  }
}

function setZoom(direction, frame) {
  const root = document.documentElement
  if (!frame) {
    delete root.dataset.pageZoom
    root.style.removeProperty('--page-frame')
    root.style.removeProperty('--page-clip')
    return
  }
  root.dataset.pageZoom = direction
  root.style.setProperty('--page-frame', frame.transform)
  root.style.setProperty('--page-clip', frame.clip)
}

export const Office = (() => {
  const storage = "nexus:office:2026-08:dispatch-v2";
  let active = "A", transition;
  let services;
  const scrolls = new Map();
  const projects = {};
  let cached;
  try { cached = JSON.parse(sharedStore.getItem(storage)); } catch {}
  for (const {code, name, count} of dataset.clients) {
    projects[code] = {
      role: 0, summary: "资料已备好", status: "待安排",
      started: false, done: false, waiting: false, active: false,
      decisions: {}, events: [], messages: [],
      ...cached?.projects?.[code],
      code, name, count, period:DEMO_MONTH,
    };
  }
  const valid = code => Object.hasOwn(projects, code);
  if (valid(cached?.active)) active = cached.active;
  // Preserve the existing August store. The September scenario borrows the
  // source sheets but owns a separate task, chat, approvals and history.
  const august = projects.A;
  const nextPeriod = dataset.monthsA[1];
  const nextKey = storage.replace(DEMO_MONTH,nextPeriod);
  let september;
  try { september = JSON.parse(sharedStore.getItem(nextKey)); } catch {}
  september = {
    role:0, summary:"沿用 8 月班次和其他工资项试算", status:"待安排",
    started:false, done:false, waiting:false, active:false,
    decisions:{}, events:[], messages:[], ...september,
    code:"A", name:august.name, count:august.count, period:nextPeriod,
  };
  function syncPeriod() {
    const next = month === nextPeriod ? september : august;
    if (projects.A === next) return;
    projects.A = next;
    if (next === september) active = "A";
    window.dispatchEvent(new Event("office:period"));
  }
  syncPeriod();
  window.addEventListener("office:month", syncPeriod);
  window.addEventListener("office:board", syncPeriod);
  function persist() {
    try {
      sharedStore.setItem(storage, JSON.stringify({projects:{...projects,A:august}, active}));
      if (projects.A === september) sharedStore.setItem(nextKey,JSON.stringify(september));
    } catch {}
  }
  function save(code, patch) {
    if (!valid(code)) return;
    Object.assign(projects[code], patch);
    persist();
    window.dispatchEvent(new Event('office:board'));
    return projects[code];
  }

  function dispatch(code, request) {
    const { payroll, codes, period } = intent(request)
    if (!payroll || !valid(code) || projects[code].started || codes.length > 1 ||
        (codes.length && codes[0] !== code)) return false
    if (period && period !== projects[code].period) return false
    return services.ProjectFlow.start(code, request.trim())
  }

  const fromURL = () => parseRoute(location.hash, projects, readProfiles())
  const listeners = new Set()
  let route = fromURL()
  if (route.section === 'payroll' && ['B','C'].includes(route.code) && rememberMonth(DEMO_MONTH)) syncPeriod()
  if (valid(route.code)) active = route.code
  let serial = 0
  let opener = window.history?.state?.opener
  let click, goingBack = false
  const screen = (request, y, returningFrom) => ({
    ...route, code: route.code ?? active, request, y, serial: ++serial,
    zoomParent: opener?.page, returningFrom, sourceCode: window.history?.state?.sourceCode,
    editRules: !!window.history?.state?.editRules,
  })
  let snapshot = screen('', 0)

  function subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  function navigate(next, request = '', mode = 'push') {
    const target = routeURL(next)
    const current = routeURL(route)
    if (mode !== 'pop' && (goingBack || (transition && location.hash === target))) return
    services.Conversation.navigate(next)
    scrolls.set(current, scrollY)
    if (byId('badges')?.open) byId('exitAlbum').click()
    if (next.page === 'home' && route.page === 'home' && !transition) {
      byId('request')?.focus()
      return
    }
    if (mode === 'push' && location.hash === target && current === target) {
      if (['board', 'todos', 'clients', 'materials', 'payroll'].includes(route.page)) return
      mode = 'replace'
    }
    const selector = mode === 'push' && anchorFor(click?.eventPhase ? click.target : null, next)
    // A client created from a dialog has no underlying company card yet.
    const fromDirectory = (next.page === 'company' && ['clients', 'payroll'].includes(route.page)) ||
      (route.page === 'materials' && ['company', 'setup', 'desk', 'files'].includes(next.page)) ||
      (next.page === 'materials' && route.page === 'company')
    const incoming = mode === 'pop' ? history.state?.opener : (selector || fromDirectory) ? {
      selector, from: current, page: route.page, y: scrollY, frame: measure(selector),
      listX: document.querySelector('.wb-list')?.scrollLeft,
    } : undefined
    const closing = mode === 'pop' && opener?.from === target ? opener : null
    const opening = incoming?.from === current ? incoming : null
    if (mode !== 'pop') {
      const directory = route.page === 'setup' ? history.state?.directory :
        route.page === 'company' ? opener?.page : route.page
      const state = {office: true, opener: incoming, sourceCode: route.code}
      if (next.page === 'setup' || next.page === 'company') state.directory = directory
      if (next.editRules) state.editRules = true
      history[mode + 'State'](state, '', target)
    }
    const y = closing?.y ?? (next.page === 'home' || mode === 'pop' ? scrolls.get(target) || 0 : 0)
    if (valid(next.code)) active = next.code
    persist()

    transition?.skipTransition()
    transition = undefined
    setZoom()
    const enter = () => {
      const previous = route.page
      route = next
      if (route.section === 'payroll' && ['B','C'].includes(route.code) && rememberMonth(DEMO_MONTH)) syncPeriod()
      opener = incoming
      snapshot = screen(request, y, closing ? previous : undefined)
      flushSync(() => listeners.forEach(listener => listener()))
      if (closing?.listX) document.querySelector('.wb-list')?.scrollTo(closing.listX, 0)
    }
    if (reduced.matches || !document.startViewTransition) return enter()
    // Suppress detached portrait snapshots on these routes only. All other
    // transitions, including voice handoff and the album, retain their names.
    if (closing) setZoom('close', closing.frame)
    else if (opening) setZoom('open', mode === 'pop' ? measure(opening.selector) : opening.frame)
    const pending = document.startViewTransition(() => {
      if (transition !== pending) return
      enter()
      if (closing) setZoom('close', measure(closing.selector) || closing.frame)
    })
    transition = pending
    pending.ready.catch(error => {
      if (error.name !== 'AbortError') console.warn('View transition unavailable', error)
    })
    pending.finished.finally(() => {
      if (transition !== pending) return
      transition = undefined
      setZoom()
    })
  }

  function board() {
    if (route.page === 'company' && opener?.page === 'board') return back()
    navigate({page: 'board'})
  }
  function switchBoard() {
    if (route.page === 'home' && ['.wb-secretary', '.sn-home'].includes(opener?.selector)) return back()
    board()
  }
  function switchHome() {
    if (opener?.page === 'home' && opener.selector === '#openBoard') return back()
    home()
  }
  function clients() { navigate({page: 'clients'}) }
  function materials(code) {
    const next = {page: 'materials', code: code || undefined}
    if (parseRoute(routeURL(next), projects, readProfiles()).page === 'materials') navigate(next)
  }
  // Refining the company filter should not add a new history entry or reset the search.
  function replaceMaterials(code) {
    if (route.page !== 'materials' || route.code === (code || undefined)) return
    if (code && !valid(code) && !readProfiles().some(item => item.code === code)) return
    route = {page: 'materials', code: code || undefined}
    if (valid(code)) { active = code; persist() }
    history.replaceState(history.state, '', routeURL(route))
  }
  function payroll() { navigate({page: 'payroll'}) }
  function customerList() {
    if (route.page === 'company' && ['clients', 'materials', 'payroll'].includes(opener?.page)) return back()
    if (history.state?.directory === 'materials') return materials(route.code)
    if (history.state?.directory === 'clients') return clients()
    if (history.state?.directory === 'payroll') return payroll()
    board()
  }
  function setup(code = 'new', role = 0, mode, request = '') {
    const next = {page: 'setup', code, role, editRules:role === 1 && mode === 'edit'}
    if (parseRoute(routeURL(next), projects, readProfiles()).page === 'setup') navigate(next, code === 'new' ? request : '', mode === 'resume' ? 'replace' : 'push')
  }
  function todos() { navigate({page: 'todos'}) }
  function company(code, section, focus) {
    const next = {page: 'company', code, section, focus}
    if (parseRoute(routeURL(next), projects, readProfiles()).page === 'company') navigate(next)
  }
  function home() { navigate({page: 'home'}) }
  function flow(code = active, request = '') { navigate({page: 'flow', code}, request) }
  function desk(code = active, role, docKey) { navigate({page: 'desk', code, role, docKey}) }
  function files(code = active, docKey) {
    if (route.page === 'files' && !docKey) return back()
    docKey ??= main.querySelector('#sourceTable .pay-doc')?.dataset.key
    navigate({page: 'files', code, docKey})
  }
  function back() {
    if (goingBack) return
    if (!history.state?.office) return board()
    goingBack = true
    history.back()
  }
  function start(dependencies) {
    services = dependencies
    const handlers = new AbortController()
    const options = { signal: handlers.signal }
    history.scrollRestoration = 'manual'
    // The click is only valid in its own dispatch. A spoken command or an
    // album selection must never inherit an earlier card's geometry.
    addEventListener('click', event => { click = event }, { ...options, capture: true })
    addEventListener('click', () => { click = undefined }, options)
    addEventListener('popstate', () => {
      goingBack = false
      navigate(fromURL(), '', 'pop')
    }, options)
    addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return
      if (!event.repeat && (history.state?.opener || (route.page !== 'home' && route.page !== 'board'))) back()
    }, options)
    return () => handlers.abort()
  }
  return {
    start, subscribe, getSnapshot: () => snapshot,
    board, switchBoard, switchHome, clients, materials, replaceMaterials, payroll, customerList, setup, todos, company, home, flow, desk, files, back, projects, save, intent, dispatch, syncPeriod,
    changePeriod(value) {
      if (rememberMonth(value)) {syncPeriod();window.dispatchEvent(new Event("office:board"))}
    },
    projectAt: period => period === nextPeriod ? september : august,
    get materialCode() { return route.page === 'materials' ? route.code : undefined },
    get active() { return active },
    get page() { return route.page },
    get role() { return route.role },
    select(code) { if (valid(code)) { active = code; persist() } },
    // The cabinet controls its document locally. Updating the deep link must
    // not remount its search box, overlay, or the currently selected row.
    replaceFile(code, docKey) {
      if (!valid(code)) return
      route = {page: 'files', code, docKey}
      active = code
      persist()
      history.replaceState(history.state, '', routeURL(route))
    },
  }
})()

export function show(index) {
  if (index === 4) {
    if (Office.page === 'home') byId('request')?.focus()
    else Office.home()
  } else Office.desk(Office.active, index)
}
