import { getAccount } from "../accounts.js";
import { Office } from "../runtime.js";
import { changeIntent } from "./rule-parse.js";

// One ephemeral hand-off. An instruction cannot be applied to another company
// or follow the next user after the editor consumes it.
let request;
export const pendingRuleRequest = code => request?.code === code ? request : null;
export function consumeRuleRequest(code) {
  const current = pendingRuleRequest(code);
  if (current) request = null;
  return current;
}

export function sendRuleRequest(row, text, origin = "小规对话") {
  const account = getAccount();
  if (account.id !== "sales") return "请由业务员起草规则，您可以核对已提交的版本。";
  if (row.ruleDraft?.stage === "review") return "本版已经提交，请先完成审核或退回修改。";
  if (!row.versions.length && !row.setup) return "请先让小文登记这家公司的资料。";
  request = {code:row.code, text, origin, at:Date.now()};
  const route = Office.getSnapshot();
  if (route.page === "setup" && route.role === 1 && route.code === row.code) {
    window.dispatchEvent(new Event("rule:request"));
  } else Office.setup(row.code, 1);
  return "";
}

export function routeChange(text, active, rows, origin) {
  if (!changeIntent(text)) return null;
  if (/少算|漏记|漏算|多记|多算/.test(text) && /夜班|考勤/.test(text))
    return {text:"这是考勤更正，请先让小文核实当月出勤，原单价不变。"};
  if (/(?:先别|暂不|不要|不用|取消|不必|别再).{0,8}(?:改|变更|调整)/.test(text))
    return {text:"保留现行规则。"};
  const target=requestCompany(text,active,rows);
  if (!target.row) return target;
  const {row}=target;
  const error = sendRuleRequest(row, text, origin);
  return {sent:!error, text:error || "已交给小规核对" + row.name + "的规则。"};
}

export function requestCompany(text, active, rows) {
  const plain = text.normalize("NFKC").replace(/\s/g, "").toUpperCase();
  const names = rows.filter(row => plain.includes(row.name.replace(/\s/g, "").toUpperCase()));
  const codes = names.length ? names.map(row => row.code) : Office.intent(text).codes;
  if (codes.length > 1) return {text:"这次先改哪家公司的规则？请一次指定一家公司和调整内容。"};
  if (!codes.length && /(?:[A-Z]+|[\u4e00-\u9fff]{2,8})公司/.test(plain) && !/本公司|这家公司|当前公司/.test(plain))
    return {text:"没找到这家公司，请选择客户后再告诉我调整内容。"};
  const row = rows.find(item => item.code === (codes[0] || active));
  if (!row) return {text:"请先选择一家有档案的公司。"};
  return {row};
}
