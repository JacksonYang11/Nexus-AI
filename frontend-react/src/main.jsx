import { createRoot } from 'react-dom/client'
import { listenForReset } from './dataStore.js'
import './styles/index.css'

function restart() {
  history.replaceState(null, "", "#board")
  location.reload()
}
listenForReset(restart)
window.addEventListener("nexus:reset",restart)
const root = createRoot(document.getElementById('root'))
import('./App.jsx').then(({default:App})=>root.render(<App />)).catch(error=>{
  console.error(error)
  root.render(<main role="alert">暂时无法加载工作台。<button onClick={()=>location.reload()}>重新加载</button></main>)
})
