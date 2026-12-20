import { useLayoutEffect, useRef, useState } from "react";
import { useText } from "./Appearance.jsx";
import Icon from "../Icon.jsx";
import { deskActors } from "../shared/ui.js";
import { animateChat, followConversation } from "../shared/chat-zoom.js";
import "../styles/chat-zoom.css";

// Move the live side into the browser's top layer. The original input keeps
// its value, selection and handlers, and the portrait keeps its WebGL canvas.
export function useChatZoom(name, context) {
  const ui = useText();
  const side = useRef(null);
  const dialog = useRef(null);
  const session = useRef(null);
  const [expanded, setExpanded] = useState(false);

  useLayoutEffect(() => () => session.current?.restore(true), []);

  function open(source) {
    if (session.current) return;
    const modal = dialog.current, panel = side.current;
    const field = panel.querySelector("form input");
    const inputRect = source.getBoundingClientRect();
    const slot = document.createElement("div");
    slot.style.height = panel.getBoundingClientRect().height + "px";
    slot.setAttribute("aria-hidden", "true");
    const log = panel.querySelector('[role="log"]');
    const fromBottom = () => Math.max(0, log.scrollHeight-log.scrollTop-log.clientHeight);
    const offset = fromBottom(), y = window.scrollY;
    const start = field.selectionStart, end = field.selectionEnd;
    const previous = document.activeElement;
    panel.before(slot);
    modal.append(panel);
    field.autofocus = true;
    modal.showModal();
    const profile=panel.querySelector(".work-profile");
    const stopPortrait=followConversation(profile,log,deskActors.get(Number(profile.dataset.actor)));
    field.autofocus = false;
    field.focus({preventScroll:true});
    field.setSelectionRange(start,end);
    log.scrollTop = log.scrollHeight-log.clientHeight-offset;
    setExpanded(true);
    let animation = animateChat(modal, inputRect);
    function restore(dispose = false) {
      animation?.cancel();
      const distance = fromBottom();
      stopPortrait();
      modal.close();
      slot.replaceWith(panel);
      session.current = null;
      if (dispose) return;
      setExpanded(false);
      log.scrollTop = log.scrollHeight-log.clientHeight-distance;
      window.scrollTo({ top:y, behavior:"instant" });
      if (previous === field || previous?.matches(".work-profile")) previous.focus({preventScroll:true});
    }
    let closing = false;
    session.current = {
      restore,
      close() {
        if (closing) return;
        closing = true;
        animation?.cancel();
        animation = animateChat(modal, inputRect, true);
        if (animation) animation.onfinish = () => restore();
        else restore();
      },
    };
  }
  function toggle(event) {
    if (session.current) session.current.close();
    else open(event.currentTarget);
  }
  const panel = {
    ref:side,
    onClick(event) {
      if (event.target.matches("#workInput input, #workInput, .sd-composer input, .sd-composer")) {
        open(event.target.closest("form"));
      }
    },
  };
  const modal = <dialog id="deskChat" className="chat-zoom" ref={dialog} aria-label={ui(name + "的岗位对话")}
    onCancel={event => {event.preventDefault();session.current?.close();}}>
    <div className="chat-head">
      <span>{ui(context)}</span>
      <button type="button" id="foldDeskChat" onClick={toggle}><Icon name="back"/>{ui("返回工位")}</button>
    </div>
  </dialog>;
  return { panel, modal, expanded, toggle };
}
