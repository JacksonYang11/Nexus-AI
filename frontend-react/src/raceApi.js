// One authenticated transport for agent tools, read-only views and trace streams.
export function service(token, expired) {
  async function request(path, body, method = body === undefined ? 'GET' : 'POST') {
    const headers = import.meta.env.NEXUS_LOCAL_DEMO ? { 'X-Nexus-Demo-Role': token } : { Authorization: 'Bearer ' + token }
    if (body !== undefined && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(body)
    }
    const response = await fetch('/v1' + path, { method, headers, body, cache: 'no-store' })
    if (!response.ok || response.headers.get('content-type')?.includes('text/html')) {
      const detail = (await response.json().catch(() => ({}))).detail
      if (response.status === 401) expired?.()
      const error = new Error(typeof detail === 'string' ? detail : detail?.map?.(i => i.loc.slice(1).join('.')+' '+i.msg).join('，') || '算薪服务连接失败，请检查后端是否启动。')
      error.status = response.status
      throw error
    }
    return response
  }
  async function api(...args) { return (await request(...args)).json() }
  api.file = async path => (await request(path)).blob()
  async function download(path, filename) {
    const url = URL.createObjectURL(await api.file(path))
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
  async function trace(base, report) {
    let cursor = 0, result
    function receive(event) {
      if (event.error) throw new Error(event.error)
      if (event.seq <= cursor) return
      cursor = event.seq
      report(event)
      if (event.message) result = event.message
    }
    try {
      const response = await request(base + '/stream')
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
      let pending = ''
      while (!result) {
        const {done, value} = await reader.read()
        if (done) break
        const lines = (pending + value).split('\n')
        pending = lines.pop()
        for (const line of lines) if (line.startsWith('data:')) receive(JSON.parse(line.slice(5)))
      }
      await reader.cancel()
    } catch (e) {
      if (e.status) throw e
    }
    // A disconnected stream must never resend a write.
    while (!result) {
      const page = await api(base + '/trace?after=' + cursor)
      page.events.forEach(receive)
      if (!result && !['queued','running'].includes(page.status)) result = await api(base)
      if (!result) await new Promise(resolve => setTimeout(resolve, 750))
    }
    if (result.status === 'failed' || result.status === 'interrupted') {
      throw new Error(result.error || '处理已中断，请先查看进度，再决定是否重新提交。')
    }
    return result
  }
  return {api, download, trace}
}
