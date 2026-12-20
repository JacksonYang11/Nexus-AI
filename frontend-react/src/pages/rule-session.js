import {tabStore} from "../dataStore.js";
import {getAccount} from "../accounts.js";

// Only conversation turns live here. The board is authoritative for all decisions.
const key=(code,revision,version)=>["nexus:conversation:v1:rules",getAccount().id,code,revision,version].join(":");
export function threadKey(row) {
  return key(row.code,row.setup?.revision,row.versions.length);
}
export function readThread(id) {
  try {return JSON.parse(tabStore.getItem(id)) || {turns:[]};}
  catch {return {turns:[]};}
}
export function saveThread(id,thread) {
  try {tabStore.setItem(id,JSON.stringify(thread));} catch { /* Draft data remains on the board. */ }
}
export function saveIntake(code,setup,draft,note) {
  saveThread(key(code,setup.revision,draft.version),{turns:[],intake:{
    note,files:setup.attachments,steps:[
      "已按"+setup.period+"整理 "+draft.items.length+" 条规则。",
      draft.scope+"，"+draft.effectiveDate+" 起生效。每月需要 "+draft.materials.length+" 类资料。",
      draft.validation.checks.length+" 项试算检查通过。",
      "草案已保存，等待确认送审。"
    ]
  }});
}

// Move an unsent message only to the next view of the same conversation.
// File objects stay in memory and are never serialized with the chat log.
let composer;
export function transferComposer(row,serial,message) {
  composer={id:threadKey(row),month:row.month,at:row.ruleDraft?.at,serial:serial+1,message};
}
export function takeComposer(row,serial) {
  const current=composer;
  composer=null;
  if(current && current.serial===serial && current.id===threadKey(row) &&
      current.month===row.month && current.at===row.ruleDraft?.at) return current.message;
}
