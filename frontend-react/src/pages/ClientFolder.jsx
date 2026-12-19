import { useId } from "react";
import { IntakeData } from "../shared/intake-data.js";
import "../styles/client-folder.css";

const sheetLabels = {
  meals:"用餐", deductions:"扣款", rooms:"指标", onsite:"驻场",
  review:"费用", salary:"标准", missing:"补漏",
};
const flap = "M15 42Q14 34 23 34H56C66 34 64 43 75 43H128Q137 43 136 52L131 98Q130 107 121 107H31Q22 107 21 98Z";

function Paper({ label, sheet, position, count }) {
  const offset = position - (count - 1) / 2;
  const turn = offset * (count === 4 ? 20 : 27);
  const shade = position % 2 === 0;
  const columns = Math.min(sheet.headers.length, 5);
  return <g className="cf-paper" style={{
    "--turn": turn + "deg", "--spread": turn * 1.18 + "deg",
    "--drop": position === 0 ? "-2px" : (Math.abs(offset) * 6) + "px",
  }} fill={shade ? "#acb59d" : "#daddd5"}>
    <rect x="52" y="2" width="47" height="75" rx="3.5" fill={shade ? "#2c322a" : "#434843"}
      stroke="currentColor" strokeOpacity=".6" strokeWidth=".9"/>
    <text x="56" y="14" fontSize="10.5" fontWeight="600">{label}</text>
    <rect x="84" y="7" width="10" height="6" rx="1.4" opacity=".65"/>
    <rect x="56" y="18" width="39" height="5" opacity=".67"/>
    <g stroke={shade ? "#acb59d" : "#daddd5"} strokeWidth="1">
      {Array.from({ length:columns+1 }, (_, i) =>
        <path key={i} d={"M" + (56+i*39/columns) + " 19v40"} opacity=".56"/>)}
      {sheet.rows.slice(0,6).map((_,i) =>
        <path key={i} d={"M56 " + (23+i*7) + "h39"} opacity=".78"/>)}
    </g>
  </g>;
}

export default function ClientFolder({ row }) {
  const id = useId();
  const sheets = row.project && row.configured ? IntakeData.sample(row.code).sheets : [];
  const labels = sheets.map(s => s.key === "attendance" ? (row.code === "B" ? "薪资" : "考勤") : sheetLabels[s.key] || s.name);
  const title = sheets.length ? sheets.length + " 张原表 · " + labels.join("、") : "暂无当期原表";
  return <span className="client-folder" aria-hidden="true" title={title}>
    <svg viewBox="0 0 150 112" fill="none">
      <defs>
        <linearGradient id={id+"-glass"} x2=".25" y2="1">
          <stop stopColor="#aab4a1" stopOpacity=".23"/>
          <stop offset=".51" stopColor="#232820" stopOpacity=".86"/>
          <stop offset=".8" stopColor="#161815" stopOpacity=".97"/>
          <stop offset="1" stopColor="#292c27" stopOpacity=".95"/>
        </linearGradient>
        <linearGradient id={id+"-edge"} x2=".4" y2="1">
          <stop stopColor="#ffffff" stopOpacity=".42"/>
          <stop offset=".63" stopColor="#d1d7cc" stopOpacity=".07"/>
          <stop offset="1" stopColor="#d1d7cc" stopOpacity=".2"/>
        </linearGradient>
        <clipPath id={id+"-mask"} clipPathUnits="objectBoundingBox">
          <path d={flap} transform="scale(.00666667 .00892857)"/>
        </clipPath>
      </defs>
      <rect x="19" y="27" width="113" height="74" rx="10" fill="#141714" stroke="#ffffff26"/>
      {sheets.map((s,i) => <Paper key={s.key} sheet={s} label={labels[i]} position={i} count={sheets.length}/>)}
    </svg>
    <span className="cf-frost" style={{ clipPath:"url(#" + id + "-mask)" }}/>
    <svg viewBox="0 0 150 112" fill="none">
      <path d={flap} fill={"url(#" + id + "-glass)"} stroke={"url(#" + id + "-edge)"}/>
      <text x="76" y="79" fill="#e1e6da" fontSize="19" fontWeight="400" textAnchor="middle">
        {sheets.length ? sheets.length + " 张表" : "暂无"}
      </text>
      <path d="M36 92H116M37 97H115" stroke="#e5eadf" strokeOpacity=".09" strokeLinecap="round"/>
    </svg>
  </span>;
}
