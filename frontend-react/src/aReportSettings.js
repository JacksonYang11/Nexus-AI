import { sharedStore } from "./dataStore.js";
// Keep only the sheet layout, never the original client workbook or example rows.
const key = code => "nexus:report-templates:v1:" + code;

export function reportTemplates(code) {
  try { return JSON.parse(sharedStore.getItem(key(code))) || {}; }
  catch { return {}; }
}

export function saveTemplate(code, kind, template) {
  const latest = { ...reportTemplates(code), [kind]:template };
  sharedStore.setItem(key(code), JSON.stringify(latest));
  return latest;
}
