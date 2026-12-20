import { createContext, useContext, useLayoutEffect, useState } from "react";
import { accounts, preferences, storePreferences, useAccount } from "../accounts.js";
import { localizeWidgets } from "../widgetLanguage.js";
import { english } from "../english.js";
import Icon from "../Icon.jsx";
import "../styles/palettes.css";

const themes = {sage:"原版绿", cobalt:"钴蓝", mist:"雾粉灰青"};
const languages = {"zh-CN":"简体中文", en:"English"};
const Preferences = createContext(null);
const original = value => value;
const Language = createContext(original);
export const useText = () => useContext(Language);
export const usePreferences = () => useContext(Preferences);

export function AppearanceProvider({children}) {
  const {id} = useAccount();
  const [config,setConfig] = useState(() => Object.fromEntries(accounts.map(a => [a.id,preferences(a.id)])));
  const [failed,setFailed] = useState(null);
  const prefs = config[id];
  const {theme,language} = prefs;

  function change(patch) {
    const next = {...prefs,...patch};
    try {
      storePreferences(id,next);
      setFailed(null);
    } catch { setFailed(id); }
    setConfig(prev => ({...prev,[id]:next}));
  }

  useLayoutEffect(() => {
    const root = document.documentElement;
    if (theme === "sage") delete root.dataset.palette;
    else root.dataset.palette = theme;
    root.dataset.signal = theme === "sage" ? "glow" : "line";
    root.lang = language;
    document.title = language === "en" ? "Nexus-AI · Payroll" : "Nexus-AI · 薪酬结算";
  },[theme,language]);

  useLayoutEffect(() => {
    if (language === "en") return localizeWidgets();
  },[language]);

  return <Preferences.Provider value={{config,prefs,change,failed:failed === id}}>
    <Language.Provider value={language === "en" ? english : original}>{children}</Language.Provider>
  </Preferences.Provider>;
}

export function Appearance() {
  const {prefs,change} = usePreferences();
  const text = useText();
  return <section className="am-appearance">
    <h3 id="am-theme">{text("主题颜色")}</h3>
    <div className="am-themes" role="group" aria-labelledby="am-theme">
      {Object.entries(themes).map(([key,label]) => <button key={key} type="button" data-theme={key}
        onClick={()=>change({theme:key})} aria-pressed={prefs.theme===key}>
        <span aria-hidden="true">{prefs.theme===key && <Icon name="check"/>}</span>{text(label)}
      </button>)}
    </div>
    <div className="am-language">
      <span id="am-language">{text("界面语言")}</span>
      <div role="group" aria-labelledby="am-language">
        {Object.entries(languages).map(([key,label]) => <button key={key} type="button" lang={key}
          onClick={()=>change({language:key})} aria-pressed={prefs.language===key}>{label}</button>)}
      </div>
    </div>
  </section>;
}
