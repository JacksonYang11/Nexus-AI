import { english } from "./english.js";

// These controllers populate their hosts after React has mounted them. Translate
// only their rendered labels, never the underlying sheet, form values or messages.
const defaultHosts = "#sourceTable,#evidence,#evidenceDetail,#sourceModal,#cabContents,#cabViewer,[data-raw-a],#badges,#lanConversation,#intakeDialog,#intakeOriginal,.intake,#toggleIntake,#uploadIntake";
const defaultSkip = "script,style,textarea,option:not([value]),[contenteditable=true],[translate=no],.lan-turn.mine,.pay-doc tbody td:not(.pd-issue)";
const attributes = ["aria-label","placeholder","title","alt"];
export function localizeWidgets({hosts=defaultHosts, skip=defaultSkip, text=english}={}) {
  const originals = new WeakMap();
  function translate(node,attr,restore) {
    const value = attr ? node.getAttribute(attr) : node.data;
    if (value == null || (!value && !restore)) return;
    const saved = originals.get(node);
    let next;
    if (restore) {
      if (saved?.[attr]?.display !== value) return;
      next = saved[attr].source;
    } else {
      next = text(value);
      if (next === value) return;
      const record = saved || {};
      record[attr] = {source:value,display:next};
      originals.set(node,record);
    }
    if (attr) node.setAttribute(attr,next);
    else node.data = next;
  }
  function visit(root,restore=false) {
    if (root.nodeType === Node.TEXT_NODE) {
      if (!root.parentElement?.closest(skip) && root.parentElement?.tagName!=="TEXTAREA") translate(root,"",restore);
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE || root.closest(skip)) return;
    for (const attr of attributes) if (root.hasAttribute(attr)) translate(root,attr,restore);
    for (const child of root.childNodes) visit(child,restore);
  }
  function scan(root,restore=false) {
    root.querySelectorAll(hosts).forEach(node => visit(node,restore));
  }
  scan(document);
  const observer = new MutationObserver(records => {
    for (const record of records) {
      const {target,type} = record;
      if (!target.isConnected) continue;
      const el = target.nodeType === Node.TEXT_NODE ? target.parentElement : target;
      const inside = el.closest(hosts);
      if (type === "childList") {
        for (const child of record.addedNodes) {
          if (!child.isConnected) continue;
          if (inside || child.matches?.(hosts)) visit(child);
          else if (child.childElementCount) scan(child);
        }
      } else if (inside && !el.closest(skip) && (type!=="characterData" || el.tagName!=="TEXTAREA")) translate(target,record.attributeName || "",false);
    }
  });
  observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributeFilter:attributes});
  return () => {
    observer.disconnect();
    scan(document,true);
  };
}
