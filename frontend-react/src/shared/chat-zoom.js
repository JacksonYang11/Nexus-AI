import { deskTextures, secretaryTexture, secretaryGreeting } from "./portraits.js";

// Use the visible composer as the aperture. Clipping the full-size surface
// keeps glyphs and portraits proportional even on very narrow screens.
export function animateChat(dialog, source, closing = false) {
  if (!dialog.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = dialog.getBoundingClientRect();
  if (!box.width || !source.width) return;
  const x = Math.max(box.left, source.left), y = Math.max(box.top, source.top);
  const right = Math.min(box.right, source.right), bottom = Math.min(box.bottom, source.bottom);
  if (right <= x || bottom <= y) return;
  const clip = [y-box.top, box.right-right, box.bottom-bottom, x-box.left].map(n => n + "px").join(" ");
  const origin = (x+(right-x)/2-box.left) + "px " + (y+(bottom-y)/2-box.top) + "px";
  return dialog.animate([
    {opacity:.65, clipPath:"inset(" + clip + " round 18px)", transformOrigin:origin, transform:"scale(.92)"},
    {opacity:1, clipPath:"inset(0px 0px 0px 0px round 0px)", transformOrigin:origin, transform:"scale(1)"},
  ], {direction:closing ? "reverse" : "normal", duration:closing ? 240 : 390, easing:"cubic-bezier(.22,.78,.18,1)"});
}

// Reserve the combined silhouette so a raised hand stays clear during transitions.
function maskTrails(profile, rain, actor) {
  const art=actor.el;
  const label=profile.querySelector(".lan-info, :scope > div:not(.art,.lan-face)");
  const sources=actor.id===0 ? [secretaryTexture,secretaryGreeting] : Object.values(deskTextures[actor.id-1]);
  const images=sources.map(src=>Object.assign(new Image(),{src}));
  const canvas=document.createElement("canvas");
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  function layout() {
    if (!rain.isConnected) return;
    const box=rain.getBoundingClientRect(), face=art.getBoundingClientRect();
    if (!box.width || !face.width) return;
    const w=canvas.width=Math.ceil(box.width/3), h=canvas.height=Math.ceil(box.height/3);
    const size=Math.min(face.width/396,face.height/411)*400/3;
    const x=(face.left-box.left+face.width/2)/3-size/2;
    const y=(face.top-box.top+face.height/2)/3-size/2;
    const pose=art.dataset.state;
    const selected=pose==="talk" ? 1 : pose==="idle" && actor.id!==0 ? 2 : 0;
    // WebGL uses brightness as opacity for these black-backed portraits.
    ctx.globalCompositeOperation="lighten";
    for (const img of (actor.progress<1 ? images : [images[selected]])) ctx.drawImage(img,x,y,size,size);
    const pixels=ctx.getImageData(0,0,w,h).data;
    ctx.globalCompositeOperation="source-over";
    ctx.fillRect(0,0,w,h);
    for(let row=0;row<h;row++) {
      let left=w,right=-1;
      for(let col=0;col<w;col++) {
        if(pixels[(row*w+col)*4]<9) continue;
        left=Math.min(left,col);
        right=col;
      }
      if(right>=left) ctx.clearRect(left-4,row-4,right-left+9,9);
    }
    if(label) {
      const r=label.getBoundingClientRect();
      ctx.clearRect((r.left-box.left)/3-5,(r.top-box.top)/3-5,r.width/3+10,r.height/3+10);
    }
    const fade=ctx.createLinearGradient(0,0,0,h);
    fade.addColorStop(0,"transparent");
    fade.addColorStop(.19,"black");
    fade.addColorStop(.54,"#000c");
    fade.addColorStop(.87,"transparent");
    ctx.globalCompositeOperation="destination-in";
    ctx.fillStyle=fade;
    ctx.fillRect(0,0,w,h);
    rain.style.maskImage="url("+canvas.toDataURL()+")";
    rain.style.visibility="visible";
  }
  const resize=new ResizeObserver(layout);
  let settle;
  const changes=new MutationObserver(()=>{
    layout();
    clearTimeout(settle);
    settle=setTimeout(layout,650);
  });
  Promise.all(images.map(img=>img.decode())).then(()=>{
    if(!rain.isConnected) return;
    changes.observe(art,{attributes:true,attributeFilter:["data-state"]});
    settle=setTimeout(layout,700);
    for(const el of [rain,art,label]) if(el) resize.observe(el);
  }).catch(()=>rain.remove());
  return ()=>{resize.disconnect();changes.disconnect();clearTimeout(settle);};
}

// Keep the zoomed portrait independent of the underlying workstation's state.
export function portraitTrails(profile, actor) {
  const rain = document.createElement("i");
  rain.className = "chat-digits";
  rain.setAttribute("aria-hidden","true");
  for (let i=0;i<13;i++) {
    const track = document.createElement("i");
    const run = Array.from({length:64},(_,j)=> (i+j*7)%11<3 ? " " : (j*j+7*i+j*i)%10).join("\n");
    track.dataset.run = run;
    track.style.animationDuration = (23+i*7%19)+"s";
    track.style.animationDelay = (-i*3.7)+"s";
    track.style.opacity = .23+(i*3%7)*.06;
    rain.append(track);
  }
  profile.append(rain);
  if (!actor) return () => rain.remove();
  const stopMask=maskTrails(profile,rain,actor);
  return () => { stopMask(); rain.remove(); };
}

export function followConversation(profile, log, actor) {
  const removeTrails=portraitTrails(profile,actor);
  if (!actor) return removeTrails;
  const greetingEnd = performance.now()+1800;
  actor.waveAge=0;
  actor.chatPose="talk";
  let timer, last;
  function update() {
    const row=log.lastElementChild;
    const text=(row?.querySelector("p:last-of-type") || row)?.textContent.trim() || "";
    const outgoing=row?.matches(".mine,.outgoing,.sd-question");
    const pose=outgoing ? "work"
      : /[?？]|请确认|待确认|请您|请补充|是否|需要你|please confirm/i.test(text) ? "talk"
      : /已完成|已归档|待命|暂停|已保留进度|暂无|休息|谢谢|completed|paused|on hold/i.test(text) ? "idle"
      : /正在|处理中|核算中|计算中|核对中|生成中|派单|稍等|正在处理|processing|working on|calculating/i.test(text) ? "work"
      : text ? "talk" : "idle";
    const key=pose+"|"+text;
    if (last===key) return;
    last=key;
    clearTimeout(timer);
    const delay=greetingEnd-performance.now();
    if (delay>0) timer=setTimeout(()=>actor.chatPose=pose,delay);
    else actor.chatPose=pose;
  }
  const observer=new MutationObserver(update);
  observer.observe(log,{childList:true,subtree:true,characterData:true});
  update();
  return () => {
    removeTrails();
    observer.disconnect();
    clearTimeout(timer);
    delete actor.chatPose;
  };
}
