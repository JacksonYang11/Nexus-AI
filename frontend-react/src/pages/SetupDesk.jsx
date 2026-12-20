import {useBoard} from "../board.js";
import {useAccount} from "../accounts.js";
import {Office} from "../runtime.js";
import CompanyChat from "./CompanyChat.jsx";
import RuleChat from "./RuleChat.jsx";
import {useState} from "react";

export default function SetupDesk({code,role,request}) {
  const account=useAccount();
  const {rows}=useBoard();
  const row=rows.find(item=>item.code===code);
  const [replace,setReplace]=useState(false);
  if(!row && (code!=="new" || account.id!=="sales")) return <section className="co-panel">
    <p>{code==="new"?"请由业务员发起建档。":"该客户已删除或已停用。"}</p>
    <button className="co-link" onClick={Office.clients}>返回客户列表</button>
  </section>;
  const intake=account.id==="sales" && row?.ruleDraft?.stage!=="review" &&
    (!row || (!row.setup && !row.versions.length) || replace);
  if(intake) return <CompanyChat row={row} request={request}/>;
  return <RuleChat key={account.id+code} row={row} profile={role===0} onReplace={()=>setReplace(true)}/>;
}
