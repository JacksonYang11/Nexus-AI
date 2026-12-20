import test from "node:test";
import assert from "node:assert/strict";
import { preferences, storePreferences } from "../src/accounts.js";
import { english } from "../src/english.js";

test("settings keep existing notifications and isolate each account",()=>{
  const saved = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis,"localStorage");
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{
    getItem:key=>saved.get(key), setItem:(key,value)=>saved.set(key,value)
  }});
  try {
    const defaults = {autoOpen:true,badge:true,theme:"mist",language:"zh-CN"};
    assert.deepEqual(preferences("sales"),defaults);
    storePreferences("sales",{badge:false});
    assert.deepEqual(preferences("sales"),{...defaults,badge:false});
    for (const theme of ["cobalt","sage","mist"]) {
      storePreferences("sales",{...preferences("sales"),theme,language:"en"});
      assert.deepEqual(preferences("sales"),{...defaults,badge:false,theme,language:"en"});
      assert.deepEqual(preferences("manager"),defaults);
    }
    storePreferences("manager",{theme:"unknown",language:"xx"});
    assert.deepEqual(preferences("manager"),defaults);
  } finally {
    if (original) Object.defineProperty(globalThis,"localStorage",original);
    else delete globalThis.localStorage;
  }
});
test("UI translations leave identifiers, files and amounts alone",()=>{
  for(const value of ["A-002","A单位_2026-08_考勤.xlsx","¥1,204.81",0,null,undefined]) assert.equal(english(value),value);
  assert.equal(english("智能看板"),"Dashboard");
  assert.equal(english("界面语言"),"Language");
  assert.equal(english("2026 年 8 月"),"Aug 2026");
  assert.equal(english("客户公司 23"),"Client 23");
  assert.equal(english("A 公司 · 11 人"),"Company A · 11 staff");
  assert.equal(english("V1 · 已发布"),"V1 · Published");
});
