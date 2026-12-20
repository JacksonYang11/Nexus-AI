// Only a deliberate click on the reading surface opens the document.
// In particular, ignore clicks bubbling from the innermost open dialog.
function contentClick(event, pane) {
  const target = event.target;
  if (event.defaultPrevented || event.composedPath().some(node => node.tagName === "DIALOG") || event.button !== 0 ||
      event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  if (target.closest('dialog,button,a,input,label,select,option,textarea,summary,[role="button"],[role="link"],[contenteditable]')) return false;
  const selection = window.getSelection();
  return !selection || selection.isCollapsed || !pane.contains(selection.anchorNode);
}

// Capture before moving the live element. Animate only the presentation, so
// the controls, focus and pause leases switch synchronously on either route.
function zoomTransition(panel, opening) {
  if (!panel.animate || matchMedia("(prefers-reduced-motion:reduce)").matches) return () => {};
  const from = panel.getBoundingClientRect();
  return () => {
    const surface = opening ? panel.closest("dialog") || panel : panel;
    const to = surface.getBoundingClientRect();
    if (!from.width || !from.height || !to.width || !to.height) return;
    const transform = "translate(" + (from.x-to.x) + "px," + (from.y-to.y) + "px) scale(" +
      (from.width/to.width) + "," + (from.height/to.height) + ")";
    return surface.animate([{transformOrigin:"0 0", transform}, {transformOrigin:"0 0", transform:"none"}],
      { duration:opening ? 340 : 260, easing:"cubic-bezier(.2,.8,.22,1)" });
  };
}

// Expanding a pane can clamp a nonzero scroll position to zero. Remember
// that clamped value separately, and restore the original per unchanged
// axis only when the user is still looking at the same employee and step.
export function readerZoom(panel, selector, context = () => panel) {
  let original, expanded, key;
  const read = () => Array.from(panel.querySelectorAll(selector), node => ({
    node, top:node.scrollTop, left:node.scrollLeft,
  }));
  return opening => {
    const animate = zoomTransition(panel, opening);
    const before = read();
    if (opening) {
      key = context();
      original = before;
    }
    return () => {
      const same = !opening && key === context();
      read().forEach(({node}, i) => {
        const pos = before[i];
        if (!pos) return;
        const prior = same && original?.[i];
        node.scrollTop = prior && pos.top === expanded?.[i]?.top ? prior.top : pos.top;
        node.scrollLeft = prior && pos.left === expanded?.[i]?.left ? prior.left : pos.left;
      });
      expanded = opening ? read() : null;
      if (!opening) original = null;
      return animate();
    };
  };
}

export function bindFormZoom(pane, modal, trigger, onChange, openReader) {
  const workspace = pane.closest("#delivery");
  if (workspace) {
    // Keep the document mounted so the selected cell and live handoff survive resizing.
    const controller = new AbortController();
    const options = {signal:controller.signal};
    function toggle(expand) {
      workspace.toggleAttribute("data-reader", expand);
      onChange(expand);
      if (innerWidth <= 900) (expand ? pane : workspace).scrollIntoView({block:"nearest"});
    }
    pane.addEventListener("click", event => {
      if (!event.composedPath().includes(trigger) && contentClick(event, pane) && !event.target.closest("[data-source-host],.intake") &&
          !workspace.hasAttribute("data-reader")) toggle(true);
    },options);
    trigger.addEventListener("click", () => toggle(!workspace.hasAttribute("data-reader")),options);
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && workspace.hasAttribute("data-reader") && !document.querySelector("dialog:modal")) {
        event.preventDefault();
        toggle(false);
      }
    },options);
    return {dispose:()=>controller.abort()};
  }
  let scrollY, animation;
  const resize = readerZoom(pane, "article,nav,textarea,.co-panel,#sourceTable,.pd-scroll,.pd-origin,.intake-scroll",
    () => pane.querySelector(".pd-scroll tbody,.sd-steps [aria-current=step],.co-panel") || pane);
  function move(expanded, disposing = false) {
    if (expanded === modal.open) return;
    const finish = resize(expanded);
    animation?.cancel();
    if (expanded) {
      scrollY = window.scrollY;
      modal.append(pane);
      trigger.setAttribute("autofocus", "");
      modal.showModal();
      trigger.removeAttribute("autofocus");
    } else {
      modal.close();
      modal.before(pane);
      window.scrollTo({top:scrollY, behavior:"instant"});
    }
    if (disposing) return;
    onChange(expanded);
    trigger.focus({preventScroll:true});
    animation = finish();
  }
  function read(event) {
    if (!modal.open && contentClick(event, pane) && !openReader?.()) move(true);
  }
  function toggle() { move(!modal.open); }
  function cancel(event) { event.preventDefault(); move(false); }
  pane.addEventListener("click", read);
  trigger.addEventListener("click", toggle);
  modal.addEventListener("cancel", cancel);
  return {
    dispose() {
      pane.removeEventListener("click", read);
      trigger.removeEventListener("click", toggle);
      modal.removeEventListener("cancel", cancel);
      animation?.cancel();
      move(false, true);
    },
  };
}
