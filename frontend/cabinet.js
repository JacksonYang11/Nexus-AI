function mountCabinet(code, key) {
  const store = "nexus:cabinet:v1";
  let remembered = {};
  try {remembered=JSON.parse(sessionStorage.getItem(store)) || {};} catch {}
  key ||= remembered[code];
  main.innerHTML = `<section class="cabinet" aria-label="文件柜">
    <div class="cab-top">
      <button type="button" id="cabBack">${icon("back")} 返回</button>
      <h1>文件柜</h1><span>2026 年 8 月</span>
    </div>
    <div class="cab-body">
      <aside class="glass">
        <button type="button" id="cabCompanyToggle" aria-haspopup="listbox" aria-controls="cabCompanyList" aria-expanded="false">
          ${icon("folder")}<span></span>
          <svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        </button>
        <div class="cab-index"></div>
        <button type="button" id="cabProject">进入项目 ${icon("arrow")}</button>
      </aside>
      <div class="cab-document glass">
        <div class="cab-doc-title">
          <h2></h2>
          <button type="button" id="cabOwner"></button>
          <button type="button" id="cabZoom" aria-expanded="false">${icon("expand")}放大</button>
        </div>
        <div id="cabReadout" hidden><span></span><button aria-label="关闭金额依据">${icon("close")}</button></div>
        <div id="cabContents"></div>
      </div>
    </div>
    <div class="cab-company-menu" popover="manual" hidden>
      <label>
        <svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.8"/><path d="m16 16 5 5"/></svg>
        <input id="cabCompanySearch" role="combobox" aria-controls="cabCompanyList"
          aria-expanded="false" aria-autocomplete="list" aria-label="搜索公司名称或代码"
          placeholder="搜索公司名称或代码" autocomplete="off" spellcheck="false" />
      </label>
      <div id="cabCompanyList" role="listbox" aria-label="公司"></div>
      <p id="cabCompanyEmpty" hidden role="status">没有匹配的公司</p>
    </div>
    <dialog id="cabViewer" aria-label="展开文件"></dialog>
  </section>`;
  const toggle = byId("cabCompanyToggle");
  const menu = main.querySelector(".cab-company-menu");
  const search = byId("cabCompanySearch");
  const options = byId("cabCompanyList");
  const empty = byId("cabCompanyEmpty");
  const list = main.querySelector(".cab-index");
  const original = Intake.originalEntry("cabinet");
  list.before(original);
  const contents = byId("cabContents");
  const owner = byId("cabOwner");
  const zoom = byId("cabZoom");
  const viewer = byId("cabViewer");
  const sheet = main.querySelector(".cab-document");
  const home = sheet.parentElement;
  const readout = byId("cabReadout");
  function enlarge(expanded) {
    zoom.setAttribute("aria-expanded",expanded);
    const scroller=contents.querySelector(".pd-scroll");
    if(!scroller)return;
    const x=scroller.scrollLeft, y=scroller.scrollTop;
    if(expanded){
      viewer.append(sheet);
      viewer.showModal();
      zoom.innerHTML=icon("back")+"返回";
    } else {
      viewer.close();
      home.append(sheet);
      zoom.innerHTML=icon("expand")+"放大";
    }
    scroller.scrollTo(x,y);
    zoom.focus({preventScroll:true});
  }
  zoom.onclick=()=>enlarge(!viewer.open);
  viewer.oncancel=e=>{e.preventDefault();enlarge(false);};
  readout.querySelector("button").onclick=()=>{readout.hidden=true;};
  contents.addEventListener("docs:cell",({detail:d})=>{
    readout.hidden=false;
    readout.querySelector("span").textContent=
      d.id+"　"+d.field+"　"+money(d.value)+"　·　"+d.source+" / "+d.coordinate;
  });
  byId("cabBack").onclick = Office.back;
  byId("cabProject").onclick = () => Office.flow(code);
  function sync(next) {
    const doc = Docs.list(code).find(d => d.key === next);
    if (!doc) return;
    remembered[code] = key = next;
    try {sessionStorage.setItem(store,JSON.stringify(remembered));} catch {}
    readout.hidden=true;
    Office.replaceFile(code, key);
    main.querySelector(".cab-doc-title h2").textContent = Office.projects[code].name + " · " + doc.title;
    owner.innerHTML = roles[doc.role][1] + "工位 " + icon("arrow");
    owner.onclick = () => {
      if(viewer.open) enlarge(false);
      Office.desk(code, doc.role, key);
    };
    for (const button of list.children) button.setAttribute("aria-pressed", button.dataset.key === key);
  }
  function display(next, selectedKey) {
    code = next;
    original.hidden = code !== "A";
    const name=Office.projects[code]?.name || code;
    toggle.querySelector("span").textContent=name;
    toggle.title=name;
    toggle.setAttribute("aria-label","选择公司，当前为"+name);
    const docs = Docs.list(code);
    readout.hidden=true;
    readout.querySelector("span").textContent="";
    owner.hidden=zoom.hidden=!docs.length;
    byId("cabProject").disabled=!docs.length;
    if(!docs.length){
      key=undefined;
      list.replaceChildren();
      main.querySelector(".cab-doc-title h2").textContent=name;
      contents.innerHTML='<div class="cab-unavailable" role="status">'+icon("folder")+'暂无资料</div>';
      owner.onclick=null;
      Office.replaceFile(code,key);
      return;
    }
    const initial = docs.find(d => d.key === selectedKey) || docs[0];
    list.innerHTML = docs.map(doc =>
      `<button type="button" data-key="${safe(doc.key)}">${icon(({attendance:"calendar",salary:"sum",review:"check",meals:"compare",onsite:"person",deductions:"compare",rooms:"work"})[doc.key]||"list")}
        <span>${safe(doc.title)}<small>${safe(doc.summary)}</small></span>
      </button>`
    ).join("");
    for (const button of list.children) button.onclick = () => {
      sync(button.dataset.key);
      const file = docs.find(doc => doc.key === key);
      Docs.mount(contents, code, file.role, key);
    };
    sync(initial.key);
    Docs.mount(contents, code, initial.role, initial.key);
  }
  contents.addEventListener("docs:change", e => sync(e.detail.key));
  // The search field owns focus. Highlighting a match never navigates or
  // changes the remembered document until Enter or a pointer click confirms it.
  const normalize=text=>String(text??"").normalize("NFKC").replace(/\s+/g,"").toLowerCase();
  let companies=[], active=-1;
  function positionMenu(){
    if(menu.hidden)return;
    const anchor=toggle.getBoundingClientRect(), viewport=window.visualViewport;
    const left=viewport?.offsetLeft||0, top=viewport?.offsetTop||0;
    const width=viewport?.width||innerWidth, height=viewport?.height||innerHeight;
    const size=Math.min(width-24,Math.max(296,anchor.width));
    const below=top+height-anchor.bottom-18, above=anchor.top-top-18;
    const upwards=below<230&&above>below;
    menu.style.width=size+"px";
    menu.style.maxHeight=Math.min(390,Math.max(140,upwards?above:below))+"px";
    menu.style.left=Math.min(left+width-size-12,Math.max(left+12,anchor.left))+"px";
    const y=upwards?anchor.top-6-menu.offsetHeight:anchor.bottom+6;
    menu.style.top=Math.max(top+8,Math.min(top+height-menu.offsetHeight-8,y))+"px";
  }
  function highlight(n){
    const entries=options.children;
    entries[active]?.removeAttribute("data-active");
    active=n;
    const item=entries[n];
    if(!item){search.removeAttribute("aria-activedescendant");return;}
    item.dataset.active="";
    search.setAttribute("aria-activedescendant",item.id);
    const y=item.offsetTop;
    if(y<options.scrollTop)options.scrollTop=y;
    else if(y+item.offsetHeight>options.scrollTop+options.clientHeight)
      options.scrollTop=y+item.offsetHeight-options.clientHeight;
  }
  function filterCompanies(){
    const needle=normalize(search.value);
    const matches=companies.filter(p=>p.index.includes(needle));
    empty.hidden=matches.length>0;
    options.innerHTML=matches.map(({id,name,showCode},i)=>
      `<div role="option" id="cab-option-${i}" data-code="${safe(id)}"
         aria-selected="${id===code}" title="${safe(name)}">
        <span>${safe(name)}</span>${showCode?"<small>"+safe(id)+"</small>":""}
        <svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" fill="none"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>
      </div>`).join("");
    positionMenu();
    options.scrollTop=0;
    highlight(matches.length ? (needle?0:Math.max(0,matches.findIndex(p=>p.id===code))) : -1);
  }
  function closeMenu(refocus=false){
    if(menu.hidden)return;
    menu.hidePopover?.();
    menu.hidden=true;
    toggle.setAttribute("aria-expanded","false");
    search.setAttribute("aria-expanded","false");
    search.removeAttribute("aria-activedescendant");
    search.value="";
    options.replaceChildren();
    companies=[];
    active=-1;
    if(refocus)toggle.focus({preventScroll:true});
  }
  function openMenu(){
    if(!menu.hidden)return;
    companies=Object.entries(Office.projects).map(([id,p])=>{
      const name=p.name||id;
      const label=normalize(name), key=normalize(id);
      return {id,name,showCode:label!==key && label!==key+"公司",index:label+"\n"+key};
    });
    menu.hidden=false;
    menu.showPopover?.();
    toggle.setAttribute("aria-expanded","true");
    search.setAttribute("aria-expanded","true");
    filterCompanies();
    search.focus({preventScroll:true});
  }
  function choose(item){
    const next=item?.dataset.code;
    if(!next||!Object.hasOwn(Office.projects,next))return;
    closeMenu(true);
    if(next!==code)display(next,remembered[next]);
  }
  toggle.onclick=()=>menu.hidden?openMenu():closeMenu(true);
  toggle.onkeydown=e=>{
    if(["ArrowDown","ArrowUp"].includes(e.key)){
      e.preventDefault();openMenu();
    }
  };
  search.oninput=filterCompanies;
  menu.onkeydown=e=>{
    if(e.isComposing||e.keyCode===229)return;
    if(e.key==="Escape"){
      e.preventDefault();
      closeMenu(true);
    } else if(e.key==="Enter"){
      e.preventDefault();
      choose(options.children[active]);
    } else if(e.key==="ArrowDown"||e.key==="ArrowUp"){
      e.preventDefault();
      const n=options.children.length;
      if(n)highlight((active+(e.key==="ArrowDown"?1:-1)+n)%n);
    }
  };
  // Keep keyboard focus on the search input until its option click is delivered.
  options.onmousedown=e=>{if(e.target.closest("[role=option]"))e.preventDefault();};
  options.onclick=e=>choose(e.target.closest("[role=option]"));
  const controller=new AbortController();
  const signal=controller.signal;
  function outside(e){
    if(!menu.hidden&&!menu.contains(e.target)&&!toggle.contains(e.target))closeMenu();
  }
  document.addEventListener("pointerdown",outside,{capture:true,signal});
  document.addEventListener("focusin",outside,{signal});
  for(const target of [window,window.visualViewport]) {
    target?.addEventListener("resize",positionMenu,{signal,passive:true});
    target?.addEventListener("scroll",positionMenu,{signal,passive:true});
  }
  function refresh({detail}) {
    if(detail.code!==code) return;
    const docs=Docs.list(code);
    for(const button of list.children) {
      const doc=docs.find(d=>d.key===button.dataset.key);
      if(doc) button.querySelector("small").textContent=doc.summary;
    }
  }
  window.addEventListener("office:progress",refresh);
  display(code,key);
  return ()=>{
    if(code === "A") window.RawRecognition?.close();
    controller.abort();
    closeMenu();
    if(viewer.open) viewer.close();
    window.removeEventListener("office:progress",refresh);
  };
}
