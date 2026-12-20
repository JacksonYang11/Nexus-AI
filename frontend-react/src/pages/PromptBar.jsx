import { useText } from "./Appearance.jsx";
import { useLayoutEffect, useRef, useState } from "react";
import Icon from "../Icon.jsx";
import "../styles/prompt-bar.css";

export default function PromptBar({items = [], onPick}) {
  const ui = useText();
  const track = useRef(null);
  const [edges, setEdges] = useState("");
  const key = items.map(item => item.label || item.text).join("\n");
  useLayoutEffect(() => {
    const el = track.current;
    if (!el) return;
    function measure() {
      const {scrollLeft, clientWidth, scrollWidth} = el;
      setEdges((scrollLeft > 1 ? "start " : "") +
        (scrollWidth - clientWidth - scrollLeft > 1 ? "end" : ""));
    }
    el.scrollLeft = 0;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener("scroll", measure);
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [key]);

  if (!items.length) return null;
  // A page starts with the first clipped suggestion, regardless of label length.
  function page(back) {
    const el = track.current;
    const buttons = Array.from(el.children);
    const {left, right} = el.getBoundingClientRect();
    const gap = 34;
    const next = back
      ? buttons.reverse().find(b => b.getBoundingClientRect().left < left + gap)
      : buttons.find(b => b.getBoundingClientRect().right > right - gap);
    if (!next) return;
    const rect = next.getBoundingClientRect();
    el.scrollBy({left:back ? rect.right - right + gap : rect.left - left - gap});
  }
  const arrow = side => {
    const back = side === "start";
    return <button type="button" className="prompt-scroll" data-side={side}
      aria-label={ui(back ? "上一组建议" : "下一组建议")} disabled={!edges.includes(side)}
      onClick={() => page(back)}>
      <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round"
        strokeLinejoin="round" strokeWidth="1.5"><path d={back ? "M10 4 6 8l4 4" : "M6 4l4 4-4 4"}/></svg>
    </button>;
  };
  return <div className="prompt-bar" role="group" aria-label={ui("对话建议")} data-edges={edges}
    onClick={e => e.stopPropagation()}>
    {arrow("start")}
    <div className="prompt-track" ref={track}>
      {items.map(({label, text, icon}) =>
        <button type="button" className="prompt-chip" key={text} title={ui(text)}
          onClick={() => onPick(text)}>
          <Icon name={icon || "chat"}/><span>{ui(label || text)}</span>
        </button>)}
    </div>
    {arrow("end")}
  </div>;
}
