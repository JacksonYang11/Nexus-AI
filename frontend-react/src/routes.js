// Hash routes keep each desktop and document directly addressable on static hosts.
export function routeURL({ page, code, role, docKey }) {
  return '#' + [page, code, role, docKey]
    .filter(part => part !== '' && part != null)
    .map(encodeURIComponent)
    .join('/')
}

export function parseRoute(hash, projects) {
  const home = { page: 'home' }
  try {
    const [page, code, detail, docKey, extra] = hash.slice(1).split('/').map(decodeURIComponent)
    if (!Object.hasOwn(projects, code) || extra !== undefined) return home
    if (page === 'flow' && !detail && !docKey) return { page, code }
    if (page === 'files' && !docKey) return { page, code, docKey: detail || undefined }
    if (page === 'desk' && /^[0-3]$/.test(detail)) return { page, code, role: Number(detail), docKey }
  } catch {
    // Malformed percent escapes in a pasted link should not prevent opening the office.
  }
  return home
}
