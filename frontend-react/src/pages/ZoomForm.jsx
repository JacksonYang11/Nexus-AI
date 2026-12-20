import { useText } from "./Appearance.jsx";
import { useLayoutEffect, useRef, useState } from "react";
import Icon from "../Icon.jsx";
import { bindFormZoom } from "../shared/form-zoom.js";
import "../styles/form-zoom.css";

export function ZoomForm({ children }) {
  const ui = useText();
  const panel = useRef(null);
  const modal = useRef(null);
  const trigger = useRef(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const zoom = bindFormZoom(panel.current, modal.current, trigger.current, setOpen);
    return zoom.dispose;
  }, []);

  return <>
    <div className="wb-co sd-panel" ref={panel}>
      <button type="button" className="sd-expand" ref={trigger} aria-expanded={open}
        aria-label={ui(open ? "收起表单" : "放大表单")}>
        <Icon name={open ? "close" : "expand"}/>{ui(open ? "收起" : "放大")}
      </button>
      {children}
    </div>
    <dialog className="sd-form-dialog" ref={modal} aria-label={ui("建档表单")}/>
  </>;
}
