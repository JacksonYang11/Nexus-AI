function compact(text) {
  // Voice transcripts may use Chinese numerals for a date or a price.
  return text.normalize("NFKC").replace(/\s+/g, "").replace(/[零〇一二三四五六七八九十]+(?=[年月日号元条])/g, token => {
    const digits = token.replace(/[零〇一二三四五六七八九]/g, ch => String("零一二三四五六七八九".indexOf(ch.replace("〇","零"))));
    if (!digits.includes("十")) return digits;
    const [tens,ones] = digits.split("十");
    return (tens || "1") + (ones || "0");
  });
}
export const nightClause = /夜餐|夜班(?:津贴|补助|补贴|数)/;
export const nightScope = "原有夜餐补助资格人员";
export const nightMaterial = "逐日考勤 · 工号、日期、班次、夜班数 · 有夜班人员时必交";
const changeVerb = /改|变更|修改|调整|上调|下调|涨到|提至|调至|调为|每班.{0,6}\d+元|修订/;
export function changeIntent(input) {
  const text = compact(input);
  return (/夜班|考勤/.test(text) && /少算|漏记|漏算|多记|多算/.test(text)) ||
    (changeVerb.test(text) && /条款|规则|制度|标准|小规|补助|津贴|补贴|元|夜餐|每班|单价|第\d+条/.test(text));
}

function dateIn(text, year) {
  // A month-only answer to the agent's follow-up starts on its first day.
  const month=text.match(/^(?:(\d{4})年)?(\d{1,2})月(?:份)?[。！!]?$/);
  if(month && +month[2]>=1 && +month[2]<=12)
    return (month[1] || year)+"-"+month[2].padStart(2,"0")+"-01";
  const dates = [...text.matchAll(/(?<!\d)(?:(\d{4})[年./-])?(\d{1,2})[月./-](\d{1,2})(?:日|号|(?![\d元]))/g)];
  const values = dates.map(([, y, m, d]) => [y || year, m.padStart(2,"0"), d.padStart(2,"0")].join("-"));
  if (new Set(values).size !== 1) return "";
  const date = new Date(values[0]);
  return Number.isFinite(+date) && date.toISOString().startsWith(values[0]) ? values[0] : "";
}

// Prefer explicit new unit rates. Never treat a year, a clause number or a
// "before" column as the new rate.
export function nightRate(input) {
  const text = compact(input);
  const amounts = pattern => [...new Set([...text.matchAll(pattern)].map(match => Number(match[1])))];
  if (/每月|每天|每人每月|每小时/.test(text) && !/每班|每个夜班|元\/班/.test(text)) return "";
  const target = amounts(/(?:改发|改为|改成|调整为|调整至|调整后(?:单价)?|调为|调至|涨到|提高到|上调至|下调至|更正为|提至)(?:每(?:个)?(?:夜)?班)?[：:]?(\d+(?:\.\d{1,2})?)元/g);
  const rates = target.length ? target : amounts(/(?:每(?:个)?(?:符合条件的)?(?:夜)?班(?:补助|补贴|发放|发|按|标准|为|计)*|夜班数[×*])(\d+(?:\.\d{1,2})?)元/g);
  if (!target.length && /调整前|原来是|原价|旧标准|原为|原单价/.test(text)) return "";
  const other = amounts(/(\d+(?:\.\d{1,2})?)元(?:\/(?:夜)?班)?/g);
  if (other.length > 1 && (!target.length || /冲突|正文|附件|另有|或者|还是/.test(text))) return "";
  if (rates.length === 1) return String(rates[0]);
  return other.length === 1 ? String(other[0]) : "";
}

export function readChange(input, base, month, file = false) {
  const lines = base.split(/\r?\n/).filter(Boolean);
  const turns = input.split("\n补充答复　");
  const text = compact(input);
  const candidates = lines.filter(line => nightClause.test(line));
  const nightIndex = candidates.length === 1 ? lines.indexOf(candidates[0]) : -1;
  const night = nightClause.test(text) || (nightIndex >= 0 && /第[7七]条/.test(text) && /第7条/.test(compact(lines[nightIndex])));
  const article = text.match(/第(\d+)条/)?.[0];
  const index = night ? nightIndex : lines.findIndex(line =>
    (article && compact(line).includes(article)) || (line.split("　")[1]?.length > 1 && text.includes(line.split("　")[1])));
  const kind = !base || /整套替换|全文替换|完整新版制度|全面修订|旧版作废|全套规则/.test(text) ? "full" :
    !file || /局部|其他条款不变|其余不变|仅调整|只改|仅改|调整通知|调整前.*调整后/.test(text) ? "part" : "";
  const answers = turns.reverse().map(compact);
  const scope = answers.map(text => {
    let scope = "";
    if (/全体员工|所有员工|全员/.test(text)) scope = "全体员工";
    if (/原(?:来|有|先)?(?:享受|享有|符合|适用|有|具备)|沿用(?:原|现)|范围不变|原有资格/.test(text))
      scope = scope ? "" : night ? nightScope : "原有资格人员";
    return scope;
  }).find(Boolean) || "";
  return {kind, index, night, rate: night ? answers.map(nightRate).find(Boolean) || "" : "", scope,
    effectiveDate: answers.map(turn => dateIn(turn,month.slice(0,4))).find(Boolean) || "", lines};
}

export function replaceRate(line, value) {
  if (!line || !nightClause.test(line) || !/^\d+(?:\.\d{1,2})?$/.test(value) || !Number(value)) return "";
  const matches = [...line.matchAll(/(\d+(?:\.\d+)?)\s*元/g)];
  if (matches.length !== 1) return "";
  return line.slice(0,matches[0].index) + value + line.slice(matches[0].index + matches[0][1].length);
}

export function mergeClause(lines, index, revised) {
  if (index < 0 || index > lines.length || !revised.trim()) return "";
  const next = [...lines];
  next[index] = revised.trim();
  return next.join("\n");
}

// Keep the worksheet coordinates even when the heading is not the first row.
export function ruleRows(name, matrix) {
  const heading = matrix.findIndex(row => row.some(v => /调整后|新标准|新单价/.test(v)));
  const col = heading < 0 ? -1 : matrix[heading].findIndex(v => /调整后|新标准|新单价/.test(v));
  return matrix.flatMap((row,i) => {
    const text = row.filter(v => String(v ?? "").trim()).join("　");
    if (!text) return [];
    const entry = {text, place:name + " · 第 " + (i+1) + " 行"};
    if (col >= 0 && i > heading && nightClause.test(text)) {
      const value = compact(String(row[col] ?? ""));
      entry.newRate = value.match(/^(?:每(?:夜)?班)?(\d+(?:\.\d{1,2})?)(?:元(?:\/班)?)?$/)?.[1] || "";
    }
    return [entry];
  });
}
