"use strict";
const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2,"0");
const paths = {
  building:"M3 21h18M5 21V4l9-2v19M14 8h5v13M8 8h2m-2 4h2m-2 4h2m6-4h1m-1 4h1",
  upload:"M3 15v4q0 2 2 2h14q2 0 2-2v-4M12 16V3m-5 5 5-5 5 5",
  file:"M5 3h9l5 5v13H5ZM14 3v6h5M9 13h6m-6 4h4",
  chat:"M4 16a9 8 0 1 1 4 3.2L3 21z M8 10h8m-8 4h5",
  shield:"M12 2 4 5v6q0 6 8 11 8-5 8-11V5ZM8.5 11.5 11 14l5-5",
  publish:"M21 11v2a9 9 0 1 1-5-9M8 11l4 4L22 4",
  calendar:"M3 5h18v16H3zM3 10h18M8 3v4m8-4v4m-8 8h2m4 0h2",
  search:"M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Zm-2 5.5 5 5",
  calc:"M5 2h14v20H5ZM8 6h8v3H8zM8 13h.2m3.8 0h.2m3.8 0h.2M8 17h.2m3.8 0h.2m3.8 0h.2",
  archive:"M3 4h18v5H3zM5 9v11h14V9M9 13h6",
  compare:"M3 8h18l-5-5M21 16H3l5 5",
  hand:"M3 6h16l-3-3m3 3-3 3M21 18H5l3-3m-3 3 3 3",
  pointer:"m5 3 16 9-7 2-3 7Z",
  grid:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  right:"M4 12h16m-7-7 7 7-7 7", left:"M4 12h16M11 5l-7 7 7 7",
  jump:"M5 19 19 5M5 5h14v14", close:"M5 5l14 14M5 19 19 5",
  audio:"M3 11v2m4-6v10m5-14v18m5-14v10m4-6v2",
  fold:"m9 6 6 6-6 6"
};
const icon = key => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[key]}"/></svg>`;
const portrait = key => key==="lan" ? "../frontend/secretary-badge.webp" :
  deskTextures[{wen:0,gui:2,cai:3,shen:4}[key]].talk;
function face(key){
  return `<span class="face"><img src="${portrait(key)}" alt=""></span>`;
}

// Isometric drawing of the client offices. Kept inline to work offline.
function city(){
  const blocks = [[202,133,41,30,5],[439,119,39,28,6],[256,145,51,36,8],
    [368,130,59,44,11],[313,163,65,47,14],[394,172,46,47,6],[272,178,39,40,4]];
  function tower([x,y,w,d,n],i){
    const h = n*8;
    const front = i===4;
    function side(sign,width){
      let glass = "";
      const cols = Math.floor(width/8);
      for(let row=0;row<n;row++){
        for(let c=0;c<cols;c++){
          const bright = (c*13+row*7+i*5)%17<3;
          glass += `<rect x="${2+c*(width-3)/cols}" y="${4+row*8}" width="${(width-3)/cols-1.45}" height="5.1" fill="${bright?'#deeeaa':sign>0?'#647356':'#a4b987'}" opacity="${bright ? .94 : sign>0 ? .3 : .51}"/>`;
        }
      }
      return `<g transform="matrix(${sign} -.42 0 1 0 0)">
        <rect width="${width}" height="${h+2}" fill="${sign===1?'#171e1b':'#27322b'}" stroke="#aec391"/>
        ${glass}
        <rect width="${width}" height="${h+2}" fill="url(#shadow)"/>
        ${front && sign<0 ? '<rect x="4" y="3" width="57" height="22" fill="#28352a"/><path d="M22 7v13l16-13v13" stroke="#e4f9af" stroke-width="3" fill="none"/>':''}
      </g>`;
    }
    return `<g transform="translate(${x} ${y-h})" stroke-width=".7">
      <path d="M0 0l-${w} -${.42*w} ${d} -${.42*d} ${w} ${.42*w}Z" fill="#455445" stroke="#d2e0a9"/>
      <path d="M0 -4l-${w-9} -${.42*(w-9)} ${d-9} -${.42*(d-9)} ${w-9} ${.42*(w-9)}Z" fill="url(#dots)" stroke="#aabc8b"/>
      ${side(-1,w)}${side(1,d)}
    </g>`;
  }
  const lines=Array.from({length:23},(_,i)=>`<path d="M0 ${i*15-210}l600 252m-600 ${-252+290}l600 -252"/>`).join("");
  const trees=Array.from({length:21},(_,i)=>{
    const x = i<11?146+i*11:330+(i-11)*13, y = i<11?136+i*4.6:193-(i-11)*5.46;
    return `<g transform="translate(${x} ${y})"><path d="M0 0v-7" stroke="#bbcf94"/><ellipse cy="-10" rx="4" ry="${5+i%4}" stroke="#82986d" fill="#233128"/><ellipse cy="-10" rx="4" ry="${5+i%4}" fill="url(#dots)"/></g>`;
  }).join("");
  return `<svg viewBox="0 0 600 206" fill="none" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <pattern id="dots" width="3" height="3" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r=".7" fill="#e1efb7"/></pattern>
      <linearGradient id="shadow" x2="0" y2="1"><stop stop-color="#121816" stop-opacity="0"/><stop offset="1" stop-color="#121816" stop-opacity=".74"/></linearGradient>
    </defs>
    <g stroke="#acc191" stroke-opacity=".17" stroke-width=".65">${lines}</g>
    <path d="m37 185 166-70 113 48 185-78h79M86 90h30l217 92 164-69 87 36M102 61l186 78 142-60 122 51" stroke="#b6cf87" opacity=".65" stroke-width=".8" stroke-dasharray="3 4"/>
    <path d="M116 128 296 52l200 84-180 76Z" stroke="#99b076" fill="#161f1b" stroke-width=".8"/>
    <path d="M116 133 316 217l180-76" stroke="#99b076" opacity=".6"/>
    ${blocks.map(tower).join("")}${trees}
    <g fill="#d9f39f">${[[116,90],[102,61],[192,46],[501,85],[480,155],[430,79],[174,160]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="2.5"/><circle cx="${x}" cy="${y}" r="6" fill-opacity=".18"/>`).join("")}</g>
    <path d="M144 119v-29m-4 0h8m-4-4v8m342-26V50m-4 0h8m-4-4v8M238 47V31m-4 0h8m-4-4v8" stroke="#a9ba85" stroke-width=".8"/>
  </svg>`;
}

const A = window.PayrollRecords.A;
const price = n => n.toLocaleString("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2});
const dates = row => row.slice(6).flatMap((v,i)=>v==="夜"?[i+1]:[]);
let employee = "A-002";
let count = 4;
function sample(s) {
  if(s.widget==="queue"){
    return `<div class="queue">
      ${s.cases.map(item=>`<div class="queue-row">
        <b>${item.company} 公司</b><span>${item.pending}</span>
        <button aria-label="${item.company} 公司 · ${item.action}" aria-pressed="false">${item.action}</button>
      </div>`).join("")}
      <p class="result" id="queueResult" aria-live="polite"></p>
    </div>`;
  }
  if(s.widget==="compare") return `<div class="slider"><label for="count">夜班 <output id="n">${count}</output> 次</label>
    <input type="range" id="count" min="0" max="15" value="${count}"></div><div id="delta" aria-live="polite"></div>`;
  if(s.widget==="days"||s.widget==="pay") return `<div class="staff"><select id="employee" aria-label="选择员工">
    ${A.time.map(r=>`<option ${employee===r[1]?"selected":""}>${r[1]}</option>`).join("")}</select><b id="amount"></b></div>
    <div id="values" aria-live="polite"></div>`;
  const source=s.widget==="meals" ? `<table class="evidence" aria-label="用餐表摘录">
    <thead><tr><th>位置</th><th>归属</th><th>个人餐费</th></tr></thead>
    <tbody>${A.meals.filter(r=>r[1]==="A-011").map(r=>`<tr><td>G${r[0]}</td><td>${r[2]}</td><td>${price(r[6])} 元</td></tr>`).join("")}</tbody></table>`:"";
  return source+`<div class="options">${s.options.map(([name],i)=>`<button data-option="${i}" aria-pressed="false">${name}${icon("fold")}</button>`).join("")}</div>
    <p class="result" id="answer" aria-live="polite" hidden></p>`;
}
function updateStaff(s){
  const row = A.time.find(r=>r[1]===employee);
  const pay = A.salary.find(r=>r[1]===employee);
  const days = dates(row);
  $("amount").textContent = days.length+" 个夜班 × 15 元 = "+days.length*15+" 元";
  if(s.widget==="days"){
    $("values").innerHTML=`<div class="calendar">${row.slice(6).map((v,i)=>`<span class="${v==='夜'?'night':''}">${i+1}<small>${v}</small></span>`).join("")}</div>
      <small>8 月考勤第 ${row[0]} 行 · ${days.length?"夜班在 "+days.join("、")+" 日":"当天标记中没有夜班"}</small>`;
  }else{
    const parts=["基本工资","绩效","工作质量","安全","夜餐","质量扣款","休假扣减","年休核增"];
    $("values").innerHTML=`<p class="formula">${parts.map((p,i)=>(i?[5,6].includes(i)?" − ":" + ":"")+p+" "+pay[4+i]).join("")}</p>
      <div class="sum">模拟应发 <strong>¥${price(pay[3])}</strong></div>`;
  }
}
function activate(s){
  if(s.widget==="queue"){
    document.querySelectorAll(".queue-row").forEach((row,i)=>{
      const item=s.cases[i];
      const button=row.querySelector("button");
      button.onclick=()=>{
        const resume=button.getAttribute("aria-pressed")==="false";
        button.setAttribute("aria-pressed",String(resume));
        row.querySelector("span").textContent=resume ? item.next : item.pending;
        const message=resume ? item.detail : "已撤销本次模拟，恢复到「"+item.pending+"」。";
        $("queueResult").textContent=item.company+" 公司 · "+message;
        $("queueResult").scrollIntoView({block:"nearest"});
      };
    });
  }else if(s.widget==="compare"){
    const delta=()=>{
      count=Number($("count").value);
      $("n").value=count;
      $("delta").innerHTML=[15,18].map((rate,i)=>`
        <div class="delta"><span>${i?"新":"原"}价 ${rate} 元</span>
          <meter aria-label="${i?"新":"原"}补助金额" min="0" max="270" value="${count*rate}"></meter>
          <b>${rate*count} 元</b></div>`).join("")+
        `<p class="result">每班多 3 元 × ${count} 次，合计多 ${3*count} 元</p>`;
    };
    $("count").oninput=delta;
    delta();
  }else if(s.widget==="days"||s.widget==="pay"){
    $("employee").onchange=e=>{employee=e.target.value;updateStaff(s)};
    updateStaff(s);
  }else{
    const choices = document.querySelectorAll("[data-option]");
    choices.forEach((b,i)=>b.onclick=()=>{
      const expand=b.getAttribute("aria-pressed")!=="true";
      choices.forEach(other=>other.setAttribute("aria-pressed",expand && b===other));
      $("answer").hidden=!expand;
      $("answer").textContent=expand?s.options[i][1]:"";
      if(expand) $("answer").scrollIntoView({block:"nearest"});
    });
  }
}

const target=(f,i=0,spoken=false)=>"#"+f.key+"/"+(i+1)+(spoken?"/talk":"");
function transfer(s){
  return `<div class="transfer" aria-label="资料交接">${s.transfer.map(item=>`<span>${item}</span>`).join(icon("right"))}</div>`;
}
let flow,step,spoken;
function render(){
  const [key,num,method]=location.hash.slice(1).split("/");
  const f=flows.find(v=>v.key===key)||flows[0];
  const index=flows.indexOf(f), i=f.steps[Number(num)-1]?Number(num)-1:0;
  const useSpeech=Boolean(f.spokenSteps && method==="talk");
  const switching=spoken!==useSpeech;
  spoken=useSpeech;
  const steps=spoken ? [...f.spokenSteps,...f.steps.slice(f.spokenSteps.length)] : f.steps;
  const s=steps[i], batch=f.key==="batch", end=i===steps.length-1;
  const stepLink=n=>target(f,n,spoken);
  const change=flow!==f;
  flow=f;step=i;
  document.title=f.name+" · "+s.label+" | Nexus AI 流程指南";
  if(change){
    $("chapters").innerHTML=flows.map((item,n)=>`<a href="${target(item)}" ${f===item?'aria-current="page"':""}><span>${pad(n+1)}</span>${item.name}</a>`).join("");
    $("category").innerHTML=`<b>${batch?"辅助流程":"主流程"} ${pad(index+1)}</b><i></i>${["A 公司 · 初次合作","A 公司 · 2026 年 8 月","A 公司 · 假设调价","A、B、C 公司 · 2026 年 8 月"][index]}`;
    document.querySelector("h1").textContent=f.title;
    $("summary").textContent=f.summary;
    $("scope").textContent=f.scope;
  }
  $("methods").hidden=!f.spokenSteps;
  if(f.spokenSteps){
    const entry=i<f.spokenSteps.length ? i : 0;
    $("methods").innerHTML=`
      <a href="${target(f,entry)}" ${spoken?"":'aria-current="true"'}>${icon("upload")}导入规则文件</a>
      <a href="${target(f,entry,true)}" ${spoken?'aria-current="true"':""}>${icon("chat")}口头修改规则</a>`;
  }
  const [route,label]=s.link||f.link;
  $("prototype").href="../frontend/index.html#"+route;
  $("prototype").innerHTML=label+icon("jump");
  $("steps").innerHTML=steps.map((item,n)=>`<a href="${stepLink(n)}" ${n===i?'aria-current="step"':""} class="${n<i?'past':''}">
    <span class="node">${icon(item.icon)}</span>
    <b>${item.label}</b><small>${item.who}</small></a>`).join("");
  const [name,role]=team[s.agent];
  $("lesson").innerHTML=`<section class="conversation">
      <div class="avatar"><img src="${portrait(s.agent)}" alt=""></div>
      <div class="chat-label">${icon("chat")}示例对话</div>
      <div class="messages"><p class="ask"><b>你</b> ${s.ask}</p>
      <div class="speaker">${name}<small>${role}</small>${icon("audio")}</div>
      <p class="reply">${s.reply}</p></div>
    </section>
    <section class="explainer">
      <div class="section-title"><span>${pad(i+1)}<small> / ${pad(f.steps.length)}</small></span>
      <h2 id="heading" tabindex="-1">${s.title}</h2></div>
      <div class="row"><b>${icon("pointer")}你来做</b><p>${s.action}</p></div>
      <div class="row"><b>${icon("hand")}交接结果</b><p>${s.hand}</p></div>
      <div class="example"><h3>${s.example}</h3>${sample(s)}</div>
    </section>`;
  activate(s);
  const next=flows[(index+1)%flows.length];
  $("pager").innerHTML=`${i>0?`<a class="back" href="${stepLink(i-1)}">${icon("left")}上一步</a>`:""}
    <a class="primary" href="${end?target(next):stepLink(i+1)}">${end?(batch?"回到新建公司":"接着看 · "+next.name):"下一步 · "+steps[i+1].label}${icon("right")}</a>`;
  if(!change||location.hash){
    const active=$("steps").querySelector('[aria-current]');
    if(active) $("steps").scrollLeft=active.offsetLeft-($("steps").offsetWidth-active.offsetWidth)/2;
  }
  if(change||switching)window.scrollTo(0,0);
  else{
    $("heading").focus({preventScroll:true});
    const top=$("steps").getBoundingClientRect().top;
    if(top<0 || $("pager").getBoundingClientRect().bottom>innerHeight)window.scrollBy(0,top-12);
  }
}

const dialog=document.querySelector("dialog");
function teamList(){
  return Object.entries(team).map(([id,[name,title,use,give,question]])=>`<div class="person">${face(id)}<div>
    <h3>${name} <small>${title}</small></h3><strong>${use}</strong>
    <p>${give}</p><q>${question}</q></div></div>`).join("")+`
    <p><b>人来决定</b>　业务员核对资料、解决疑问并提交变更。经理批准或退回规则，授权人确认最终工资。</p>
    <p><b>系统负责交接</b>　可以在工作台办，也可以直接找任一专员。跨岗位工作由阿岚安排。系统按权限和步骤传递任务编号与资料引用，进度和待办回到原对话。切换工位无须重传文件。</p>`;
}
function breakdown(s){
  if(s.widget==="queue"){
    return s.cases.map(item=>`<p><b>${item.company} 公司 · ${item.pending} → ${item.next}</b>　${item.detail}</p>`).join("");
  }
  if(s.widget==="days")return "8 月考勤表第 3 行，A-002 在 3、7、11、14 日标记为夜班。";
  if(s.widget==="pay")return "A-002 的模拟应发 = 2,500 + 650 + 600 + 500 + 60 − 40 − 505.75 + 0 = 3,764.25 元。";
  if(s.widget==="compare")return "假设同样有 4 次夜班，15 × 4 = 60 元，18 × 4 = 72 元，相差 12 元。";
  return s.options.map(([name,answer])=>`<p><b>${name}</b>　${answer}</p>`).join("");
}
function overview(printing=false){
  function entry(f,s,i,talk=false){
    return `<section class="entry">
      <h3><a href="${target(f,i,talk)}">${i+1}. ${s.label} · ${s.who}${printing?"":icon("jump")}</a></h3>
      <div><b>${s.title}</b>${transfer(s)}<p>${s.action}</p><p>${s.hand}</p>
      ${printing?`<blockquote>你　${s.ask}<br>${team[s.agent][0]}　${s.reply}</blockquote><b>${s.example}</b>${breakdown(s)}`:""}
      </div></section>`;
  }
  return flows.map((f,n)=>{
    const rows=f.steps.map((s,i)=>entry(f,s,i));
    if(f.spokenSteps){
      const talkRows=f.spokenSteps.map((s,i)=>entry(f,s,i,true));
      rows.splice(f.spokenSteps.length,0,
        '<h3 class="branch">方式二 · 口头修改规则</h3>',...talkRows,
        '<h3 class="branch">两种方式从这里开始共用后续步骤</h3>');
      rows.unshift('<h3 class="branch">方式一 · 导入规则文件</h3>');
    }
    return `<section class="chapter"><h2>${pad(n+1)}　${f.title}</h2><p>${f.scope}</p>${rows.join("")}</section>`;
  }).join("");
}
function openPanel(mode){
  $("dialogTitle").textContent=mode==="team"?"这件事该找谁？":"全部流程与岗位交接";
  $("detail").innerHTML=mode==="team"?teamList():overview();
  $("print").textContent=mode==="team"?"打印分工":"打印完整指南";
  dialog.showModal();
  dialog.scrollTop=0;
  $("close").focus();
}
$("team").innerHTML=`<span class="faces">${Object.keys(team).map(face).join("")}</span>认识团队`;
$("team").onclick=()=>openPanel("team");
$("overview").innerHTML=icon("grid")+"查看全流程";
$("overview").onclick=()=>openPanel("overview");
$("close").innerHTML=icon("close");
$("close").onclick=()=>dialog.close();
dialog.onclick=e=>{if(e.target.closest("a")) dialog.close()};
$("print").onclick=()=>window.print();
window.addEventListener("beforeprint",()=>{
  const people=dialog.open && $("print").textContent==="打印分工";
  $("printout").innerHTML="<h1>Nexus AI · 算薪流程指南</h1>"+teamList()+(people?"":overview(true));
});
window.addEventListener("afterprint",()=>{$("printout").replaceChildren()});
document.addEventListener("keydown",e=>{
  if(dialog.open||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.target.matches("select,input"))return;
  const direction={ArrowLeft:-1,ArrowRight:1}[e.key];
  if(direction && flow.steps[step+direction]){
    e.preventDefault();
    location.hash=target(flow,step+direction,spoken);
  }
});
document.querySelector(".skip").onclick=e=>{
  e.preventDefault();
  $("lesson").focus();
};
history.scrollRestoration="manual";
window.addEventListener("hashchange",render);
$("drawing").innerHTML=city();
render();
