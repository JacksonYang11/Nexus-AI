// Personal local preview. Only this launcher enables role switching without a login form.
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { createServer } from 'vite'

const host = '127.0.0.1'
const employees=process.argv.includes('--employees')
const team=employees||process.argv.includes('--team')
const port = employees?19947:team?19967:19837
const backendPort = port+1
const temporary=team?mkdtempSync(resolve(tmpdir(),'nexus-team-')):null
const credentials = {clerk: randomBytes(32).toString('hex'), manager: randomBytes(32).toString('hex')}
const accounts = {'张宁':['clerk',credentials.clerk], '刘经理':['manager',credentials.manager]}
const previews = team ? {ling:randomBytes(32).toString('hex'),zhou:randomBytes(32).toString('hex')} : {}
if(team){
  delete accounts['刘经理']
  Object.assign(accounts,{'刘总':['manager',credentials.manager],'张玲':['clerk',previews.ling],'周凯':['clerk',previews.zhou]})
}
const api = 'http://' + host + ':' + backendPort
const origin = 'http://' + host + ':' + port
const python = resolve('../backend/.venv/bin/python')
// Do not inherit model credentials, API endpoints or database settings from other projects.
const localEnv = Object.fromEntries(['PATH','HOME','TMPDIR','LANG','LC_ALL','USER'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
const backend = spawn(python, ['-B','-m','uvicorn','backend.api:app','--host',host,'--port',String(backendPort),'--no-access-log'], {
  cwd:resolve('..'), stdio:'inherit',
  env:{...localEnv, NEXUS_ACCOUNTS:JSON.stringify(accounts),
    NEXUS_DB:team?resolve(temporary,'team.sqlite3'):resolve('../.local/personal.sqlite3')}
})
let server
async function stop() {
  backend.kill()
  await server?.close()
}
backend.on('error',()=>{console.error('请先安装本项目的 backend/.venv'); process.exitCode=1})
backend.on('exit',code=>{if(code)process.exitCode=code;server?.close()})
process.once('SIGINT',stop)
process.once('SIGTERM',stop)
try {
  // Start the preview only after the isolated backend accepts requests.
  let ready=false
  for(let i=0;i<80 && backend.exitCode===null && backend.pid;i++){
    try {
      const me=await fetch(api+'/v1/me',{headers:{authorization:'Bearer '+credentials.clerk}})
      if(me.ok){ready=true;break}
    } catch {}
    await new Promise(resolve=>setTimeout(resolve,125))
  }
  if(!ready)throw Error(`个人版后端未就绪，请检查 ${backendPort} 端口和 Python 依赖。`)
  if(team){
    const {seedTeam}=await import('./teamPreview.mjs')
    await seedTeam(api,{...credentials,...previews},employees)
  }
  server=await createServer({
    ...(team?{cacheDir:resolve(temporary,'vite')}:{}),
    define:{'import.meta.env.NEXUS_LOCAL_DEMO':'true','import.meta.env.NEXUS_TEAM_PREVIEW':JSON.stringify(team)},
    server:{host,port,strictPort:true,cors:false,proxy:{'/v1':{target:api}}},
    plugins:[{
      name:'local-demo-roles',
      configureServer(vite){
        vite.middlewares.use((req,res,next)=>{
          if(!req.url.startsWith('/v1/'))return next()
          const role=req.headers['x-nexus-demo-role']
          if(req.headers.host!==host+':'+port || (req.headers.origin && req.headers.origin!==origin) ||
            req.headers['sec-fetch-site']!=='same-origin' || !Object.hasOwn(credentials,role)){
            res.writeHead(403).end()
            return
          }
          req.headers.authorization='Bearer '+credentials[role]
          delete req.headers['x-nexus-demo-role']
          next()
        })
      },
    }],
  })
  await server.listen()
  server.printUrls()
  console.log('纯前端视觉版  ' + origin + '/prototype.html#board')
  if (process.argv.includes('--open')) spawn('open', employees?['-a','Safari',origin+'/?view=employees']:[origin], {stdio:'ignore'}).unref()
} catch(error) {
  await stop()
  throw error
}
