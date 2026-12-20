import { dataset } from "../localData.js";
export const RawAData = dataset.rawA;

// A transcribed screenshot can omit columns and full rows. Its coordinates
// come from the comparisons, independent of worksheet order.
const positions = new Map(RawAData.proofs.flatMap(doc => (doc.comparisons || []).map(item=>
  [doc.key+":"+item.rowIndex+":"+item.columnIndex,item.position])));
const letter = index => index<26 ? String.fromCharCode(65+index) : letter(Math.floor(index/26)-1)+letter(index%26);
export function originalAddress(doc,row,column) {
  return positions.get(doc.key+":"+row+":"+column) || letter(column)+(doc.lineNumbers?.[row] ?? row+1);
}

export function originalIssueValue(issue) {
  const doc = [...RawAData.sheets,...RawAData.base].find(item=>item.key===issue.target);
  const index = doc.lineNumbers.indexOf(Number(issue.cell.match(/\d+$/)[0]));
  const col = doc.headers.findIndex((_,j)=>originalAddress(doc,index,j)===issue.cell);
  return doc.rows[index]?.[col];
}
