import { flushSync } from 'react-dom'
import { byId, main, reduced } from './ui.js'
import { intent } from '../intent.js'
import { parseRoute, routeURL } from '../routes.js'

export const Office = (() => {
  const storage = "nexus:office:2026-08:dispatch-v2";
  let active = "A", transition;
  let services;
  const scrolls = new Map();
  const projects = {};
  let cached;
  try { cached = JSON.parse(localStorage.getItem(storage)); } catch {}
  for (const [code, count] of [["A",11], ["B",259], ["C",22]]) {
    projects[code] = {
      role: 0, summary: "资料已备好", status: "待安排",
      started: false, done: false, waiting: false, active: false,
      decisions: {}, events: [], messages: [],
      ...cached?.projects?.[code],
      code, name: code + " 公司", count,
    };
  }
  const valid = code => Object.hasOwn(projects, code);
  if (valid(cached?.active)) active = cached.active;
  function persist() {
    try { localStorage.setItem(storage, JSON.stringify({projects, active})); } catch {}
  }
  function save(code, patch) {
    if (!valid(code)) return;
    Object.assign(projects[code], patch);
    persist();
    return projects[code];
  }

  function dispatch(code, request) {
    const { payroll, codes } = intent(request)
    if (!payroll || !valid(code) || projects[code].started || codes.length > 1 ||
        (codes.length && codes[0] !== code)) return false
    return services.ProjectFlow.start(code, request.trim())
  }

  const fromURL = () => parseRoute(location.hash, projects)
  const listeners = new Set()
  let route = fromURL()
  active = route.code ?? active
  let serial = 0
  const screen = (request, y) => ({ ...route, code: active, request, y, serial: ++serial })
  let snapshot = screen('', 0)

  function subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  function navigate(next, request = '', mode = 'push') {
    services.Conversation.navigate(next)
    scrolls.set(routeURL(route), scrollY)
    if (byId('badges')?.open) byId('exitAlbum').click()
    if (next.page === 'home' && route.page === 'home' && !transition) {
      byId('request')?.focus()
      return
    }
    const target = routeURL(next)
    if (mode === 'push' && location.hash === target) mode = 'replace'
    if (mode !== 'pop') history[mode + 'State']({office: true}, '', target)
    const y = next.page === 'home' || mode === 'pop' ? scrolls.get(target) || 0 : 0
    active = next.code ?? active
    persist()

    // Commit React's new tree inside the browser snapshot callback, preserving
    // the portrait's shared transition name even when a route changes rapidly.
    transition?.skipTransition()
    transition = undefined
    const enter = () => {
      route = next
      snapshot = screen(request, y)
      flushSync(() => listeners.forEach(listener => listener()))
    }
    if (reduced.matches || !document.startViewTransition) return enter()
    const pending = document.startViewTransition(() => {
      if (transition === pending) enter()
    })
    transition = pending
    // skipTransition rejects ready if another navigation wins before the
    // snapshot. The finished promise still reports failures in enter().
    pending.ready.catch(error => {
      if (error.name !== 'AbortError') console.warn('View transition unavailable', error)
    })
    pending.finished.finally(() => {
      if (transition === pending) transition = undefined
    })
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
    if (history.state?.office && route.page !== 'home') history.back()
    else home()
  }
  function start(dependencies) {
    services = dependencies
    const handlers = new AbortController()
    const options = { signal: handlers.signal }
    history.scrollRestoration = 'manual'
    addEventListener('popstate', () => navigate(fromURL(), '', 'pop'), options)
    addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return
      if (route.page !== 'home') back()
    }, options)
    return () => handlers.abort()
  }
  return {
    start, subscribe, getSnapshot: () => snapshot,
    home, flow, desk, files, back, projects, save, intent, dispatch,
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
