import { accounts } from "../accounts.js";
import { deskTextures, secretaryGreeting } from "../shared/portraits.js";
import { useText } from "./Appearance.jsx";
import "../styles/rule-relay.css";

const manager = accounts.find(account => account.id === "manager").name;
const portraits = { "小规":deskTextures[2].talk, "阿岚":secretaryGreeting };

function Participant({name}) {
  const ui = useText();
  const photo = portraits[name];
  return <span className="relay-actor">
    <span className="relay-face" aria-hidden="true">
      {photo ? <img src={photo} alt="" data-lan={name==="阿岚" || undefined}/> : ui(name).slice(0,1)}
    </span>
    {ui(name)}
  </span>;
}

// Derive the latest handoff from the review receipt, never a separate timer or queue.
export default function RuleRelay({row}) {
  const draft = row.ruleDraft;
  const last = draft?.returns?.at(-1);
  const version = row.versions.at(-1);
  const submitted = draft?.stage === "review";
  const returned = draft?.stage === "returned" || (!submitted && last);
  const published = !draft && version?.submittedBy && version?.operator;
  if (!submitted && !returned && !published) return null;
  const step = submitted ? "review" : returned ? "returned" : "published";
  const start = submitted ? "小规" : returned ? last?.reviewer || draft.reviewer || manager : version.operator;
  const finish = submitted ? manager : returned ? "小规" : version.submittedBy;
  const stamp = submitted ? draft.submittedAt : returned ? last?.at || draft.at : version.at;
  return <span className="rule-relay" key={step+stamp} data-step={step}>
    <Participant name={start}/>
    <span className="relay-wire" aria-hidden="true"/>
    <Participant name="阿岚"/>
    <span className="relay-wire" aria-hidden="true"/>
    <Participant name={finish}/>
  </span>;
}
