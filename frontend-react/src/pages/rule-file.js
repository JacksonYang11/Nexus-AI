import {IntakeData} from "../runtime.js";
import {ruleRows} from "./rule-parse.js";

export async function extract(file) {
  if (file.size > 5 * 1024 * 1024) throw new Error("规则文件请控制在 5 MB 以内。");
  let rows;
  if (/\.(?:xlsx?|csv|tsv)$/i.test(file.name)) {
    const doc = await IntakeData.read(file);
    rows = doc.sheets.flatMap(sheet => ruleRows(sheet.name, IntakeData.previewRows(sheet)));
  } else {
    const input = await IntakeData.readRuleText(file);
    rows = input.split(/\r?\n/).map((text,i) => ({text:text.trim(),place:"第 " + (i+1) + " " + (/\.docx$/i.test(file.name) ? "段" : "行")})).filter(r => r.text);
  }
  const text = rows.map(r => r.text).join("\n");
  if (!text || text.includes("\0")) throw new Error("没有读到条款，请检查原文。");
  if (text.length > 30000) throw new Error("文件超过 3 万字，请只保留薪资条款。");
  return {name:file.name, rows, text};
}
