import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { preferences, storePreferences, verifyDemoCode, hasDemoCode, changeDemoCode, accounts, noticesFor, setAccount, useAccount, useSignedOut } from "../accounts.js";
import { readA } from "../aPayroll.js";
import { useBoard } from "../board.js";
import { Office } from "../runtime.js";
import Icon from "../Icon.jsx";
import "../styles/account-menu.css";

const timestamp = new Intl.DateTimeFormat("zh-CN", {
  month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hour12:false,
});
const readKey = id => "nexus:notice-read:v1:" + id;
function readIds(id) {
  try { return new Set(JSON.parse(localStorage.getItem(readKey(id))) || []); }
  catch { return new Set(); }
}

function Identity({ account }) {
  return <>
    <span className="am-avatar" data-id={account.id}>{account.name[0]}</span>
    <span className="am-id">{account.name}<small>{account.role}</small></span>
  </>;
}

function Bell() {
  return <svg width="20" height="20" aria-hidden="true" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10 20.7a2.6 2.6 0 0 0 4 0M5.5 10a6.5 6.5 0 0 1 13 0c0 2.5.2 3.7 1.45 5.35.87 1.15.23 2.65-1.19 2.65H5.24c-1.42 0-2.06-1.5-1.19-2.65C5.3 13.7 5.5 12.5 5.5 10ZM12 2v1.5"/>
  </svg>;
}

function DemoInput({ label, name }) {
  return <label>{label}
    <input type="password" inputMode="numeric" autoComplete="new-password" name={name}
      minLength={4} maxLength={6} placeholder="4 至 6 位数字" required/>
  </label>;
}

function CodeForm({account, complete}) {
  const [error, setError] = useState("");
  const [status, report] = useState("");
  const [busy, setBusy] = useState(false);
  const enabled = hasDemoCode(account.id);
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const {previous, pin, repeat} = form.elements;
    const remove = event.nativeEvent.submitter?.value === "remove";
    setError("");
    report("");
    if (busy) return;
    setBusy(true);
    try {
      if (complete) {
        await verifyDemoCode(account.id, previous.value);
        complete(account.id);
      } else {
        if (!remove && pin.value !== repeat.value) throw new Error("两次输入的口令不一致。");
        await changeDemoCode(account.id, previous?.value, remove ? null : pin.value);
        form.reset();
        report(remove ? "已恢复免口令登录" : "口令已更新，下次登录时生效");
      }
    } catch (err) {
      setError(err.message);
    } finally { setBusy(false); }
  }
  return <form className="am-form" onSubmit={submit}>
    {complete && <div className="am-owner"><Identity account={account}/></div>}
    <p>口令仅在此浏览器生效，请勿使用真实密码。</p>
    {(enabled || complete) && <DemoInput label={complete ? "口令" : "当前口令"} name="previous"/>}
    {!complete && <>
      <DemoInput label="新口令" name="pin"/>
      <DemoInput label="确认口令" name="repeat"/>
    </>}
    {error && <p role="alert">{error}</p>}
    {status && <p role="status">{status}</p>}
    <div className="am-actions">
      {enabled && !complete && <button type="submit" formNoValidate value="remove" disabled={busy}>移除口令</button>}
      <button type="submit" className="am-primary" disabled={busy}>{complete ? "登录" : "保存口令"}</button>
    </div>
  </form>;
}

function Settings({account, prefs, change}) {
  const [password, showPassword] = useState(false);
  if (password) return <>
    <button className="am-return" onClick={() => showPassword(false)}><Icon name="back"/>账号资料</button>
    <CodeForm account={account}/>
  </>;
  return <>
    <div className="am-owner"><Identity account={account}/><small>本机账号</small></div>
    <button className="am-setting" onClick={() => showPassword(true)}>设置登录口令
      <span>{hasDemoCode(account.id) ? "已设置口令" : "免口令登录"}</span><Icon name="arrow"/>
    </button>
    <h3>通知偏好</h3>
    <label className="am-setting">登录时自动打开未读通知
      <input type="checkbox" role="switch" checked={prefs.autoOpen} onChange={e => change({autoOpen:e.target.checked})}/>
    </label>
    <label className="am-setting">显示铃铛未读数
      <input type="checkbox" role="switch" checked={prefs.badge} onChange={e => change({badge:e.target.checked})}/>
    </label>
  </>;
}

export default function AccountMenu({accountHost}) {
  const account = useAccount();
  const signedOut = useSignedOut();
  const { rows, setMonth } = useBoard();
  const periods = ["2026-08","2026-09"].map(period => ({project:Office.projectAt(period),batch:readA(period).batch}));
  const [menu, setMenu] = useState(null);
  const popup = useRef(null);
  const [seen, setSeen] = useState(() => Object.fromEntries(accounts.map(a => [a.id,readIds(a.id)])));
  const read = seen[account.id];
  const notices = noticesFor(account, rows, Office.projects, periods);
  const count = notices.filter(item => !read.has(item.id)).length;
  const [challenge, setChallenge] = useState(null);
  const [config, setConfig] = useState(() => Object.fromEntries(accounts.map(a => [a.id,preferences(a.id)])));
  const [warning, setWarning] = useState("");
  const prefs = config[account.id];
  const pane = challenge ? "verify" : signedOut ? "login" : menu;
  const title = { verify:"验证口令", settings:"设置", login:"选择账号登录", accounts:"切换账号", notices:"审核通知" }[pane];

  useLayoutEffect(() => {
    function sync(event) {
      const target = accounts.find(a => readKey(a.id) === event.key);
      if (target) setSeen(prev => ({...prev,[target.id]:readIds(target.id)}));
    }
    const openAccounts = () => setMenu("accounts");
    window.addEventListener("nexus:open-accounts", openAccounts);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("nexus:open-accounts", openAccounts);
      window.removeEventListener("storage", sync);
    };
  }, []);
  useLayoutEffect(() => {
    const dialog = popup.current;
    if (!pane) return;
    dialog.showModal();
    return () => dialog.close();
  }, [pane]);

  function dismiss() {
    if (challenge) setChallenge(null);
    else if (!signedOut) setMenu(null);
  }
  function change(patch) {
    const next = {...prefs,...patch};
    setWarning("");
    try { storePreferences(account.id, next); }
    catch { setWarning("浏览器未允许保存偏好，本次设置仅在页面内生效。"); }
    setConfig(prev => ({...prev,[account.id]:next}));
  }
  function login(id) {
    const next = setAccount(id);
    const unread = noticesFor(next,rows,Office.projects,periods).some(item => !seen[id].has(item.id));
    setChallenge(null);
    setMenu(unread && config[id].autoOpen ? "notices" : null);
    document.querySelector(".sn-modal[open]")?.requestClose?.();
  }
  function mark(items) {
    const next = new Set(read);
    for (const item of items) next.add(item.id);
    setSeen(prev => ({ ...prev, [account.id]: next }));
    try { localStorage.setItem(readKey(account.id), JSON.stringify([...next])); } catch {}
  }
  function visit(item) {
    mark([item]);
    dismiss();
    if (item.period) setMonth(item.period);
    Office.company(item.code, item.destination, item.focus);
  }

  const trigger = <button className="am-account" type="button" aria-haspopup="dialog"
      aria-label={account.name + "，" + account.role + "，切换账号"} aria-expanded={pane === "accounts"}
      onClick={() => setMenu("accounts")}>
      <Identity account={account}/>
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
        strokeWidth="1.35" strokeLinecap="round"><path d="m4 6 4 4 4-4"/></svg>
    </button>;

  return <div className="am-tools">
    <button className="am-bell" type="button" aria-label={"审核通知，" + count + " 条未读"}
      aria-haspopup="dialog" aria-expanded={pane === "notices"} onClick={() => setMenu("notices")}>
      <Bell/>{prefs.badge && count > 0 && <b aria-hidden="true">{count > 99 ? "99+" : count}</b>}
    </button>
    {accountHost ? createPortal(trigger,accountHost) : trigger}
    <dialog ref={popup} className="am-dialog" data-side={!!accountHost} data-pane={pane} aria-labelledby="am-title"
      onClick={e => { if (e.target === popup.current) dismiss(); }}
      onCancel={e => {e.preventDefault();dismiss();}}>
      <div className="am-inner">
        {signedOut && <img src="./Nexus-AI-nav.svg" width="142" alt="Nexus-AI"/>}
        <div className="am-heading">
          <h2 id="am-title">{title}</h2>
          {pane === "notices" && count > 0 && <button className="am-all" type="button" onClick={() => mark(notices)}>全部已读</button>}
          {(!signedOut || challenge) && <button className="am-close" type="button" aria-label="关闭" onClick={dismiss}><Icon name="close"/></button>}
        </div>
        {challenge ? <CodeForm account={challenge} complete={login}/> :
        pane === "settings" ? <>
          <Settings account={account} prefs={prefs} change={change}/>
          {warning && <p role="alert">{warning}</p>}
        </> : pane === "notices" ? <>
          <p className="am-context">{account.name} · {account.role}　{count} 条未读</p>
          <div className="am-notices">
            {!notices.length && <p className="am-empty"><Bell/>暂无审核通知</p>}
            {notices.map(item => <button key={item.id} type="button" className="am-item"
              data-unread={!read.has(item.id)} onClick={() => visit(item)}>
              <span>{item.company}</span>{item.at && <time>{timestamp.format(item.at)}</time>}
              <strong>{item.title}</strong><Icon name="arrow"/>
              {item.detail && <small>{item.detail}</small>}
            </button>)}
          </div>
        </> : pane && <>
          {accounts.map(a => <button key={a.id} type="button" className="am-option"
            onClick={() => hasDemoCode(a.id) ? setChallenge(a) : login(a.id)} disabled={!signedOut && account.id === a.id}>
            <Identity account={a}/>
            <Icon name={!signedOut && account.id === a.id ? "check" : "arrow"}/>
          </button>)}
          {!signedOut && <div className="am-actions">
            <button type="button" onClick={() => setMenu("settings")}>设置</button>
            <button type="button" onClick={() => { setMenu(null); setAccount("out"); }}>退出登录</button>
          </div>}
        </>}
      </div>
    </dialog>
  </div>;
}
