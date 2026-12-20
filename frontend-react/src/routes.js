// Hash routes keep each desktop and document directly addressable on static hosts.
export function routeURL({ page, code, role, docKey, section }) {
  return '#' + [page, code, role ?? section, docKey]
    .filter(part => part !== '' && part != null)
    .map(encodeURIComponent)
    .join('/')
}

export function parseRoute(hash, projects, profiles = []) {
  const fallback = { page: 'board' }
  try {
    const [page, code, detail, docKey, extra] = hash.slice(1).split('/').map(decodeURIComponent)
    if (['home', 'board', 'clients', 'payroll', 'todos'].includes(page) && code === undefined) return { page }
    if (page === 'materials' && detail === undefined) {
      if (code === undefined) return { page }
      if (Object.hasOwn(projects, code) || profiles.some(item => item.code === code)) return { page, code }
      return fallback
    }
    if (page === 'setup' && docKey === undefined && /^[01]$/.test(detail) &&
        ((code === 'new' && detail === '0') || (detail === '1' && Object.hasOwn(projects, code)) || profiles.some(item => item.code === code)))
      return { page, code, role: Number(detail) }
    if (page === 'company' && docKey === undefined &&
        (Object.hasOwn(projects, code) || profiles.some(item => item.code === code))) {
      if (detail === undefined) return { page, code }
      if (['rules', 'payroll', 'people', 'templates', 'history'].includes(detail))
        return { page, code, section: detail }
    }
    if (!Object.hasOwn(projects, code) || extra !== undefined) return fallback
    if (page === 'flow' && !detail && !docKey) return { page, code }
    if (page === 'files' && !docKey) return { page, code, docKey: detail || undefined }
    if (page === 'desk' && /^[0-3]$/.test(detail)) return { page, code, role: Number(detail), docKey }
  } catch {
    // Malformed percent escapes in a pasted link should not prevent opening the office.
  }
  return fallback
}
