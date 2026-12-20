import { Office } from "../runtime.js";
import { useText } from "./Appearance.jsx";
import NavIcon from "./NavIcon.jsx";
import "../styles/center-tabs.css";

export default function CenterTabs({ page }) {
  const ui = useText();
  const clients = page === "clients";
  return <div className="center-tabs" role="group" aria-label={ui("客户中心")}>
    <button type="button" aria-pressed={clients} onClick={() => !clients && Office.clients()}>
      <NavIcon name="clients"/>{ui("客户视图")}
    </button>
    <button type="button" aria-pressed={!clients} onClick={() => clients && Office.materials()}>
      <NavIcon name="files"/>{ui("资料视图")}
    </button>
  </div>;
}
