import { deskTextures, secretaryTexture, secretaryGreeting } from "./portraits.js";

// Fixed-camera particle choreography. Coordinates are in a 400-unit portrait.
export const EmployeeDesk=(()=>{
 const morphSeconds=.5;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const mix=(a,b,t)=>a+(b-a)*t;
 const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
 const smooth=(a,b,v)=>{const t=clamp((v-a)/(b-a));return t*t*(3-2*t);};
 // Knuckles and key contacts are registered to the same portrait, in 400 units.
 const fingers=[[64,362,62,377],[75,354,74,378],[89,350,86,378],[105,358,102,374],
  [162,354,146,377],[172,353,154,379],[181,354,161,380],[196,360,176,379]];
 function fingerBinding(x,y){
  // The visible cap directly below the fingertip travels slightly on contact.
  if(y>=380&&y<383){
   const index=fingers.findIndex(([, ,tx])=>Math.abs(x-tx)<4.4);
   if(index>=0)return [index+9,1];
  }
  let id=0,weight=0;
  if(y>=342&&y<380&&x>=53&&x<=205){
   fingers.forEach(([kx,ky,tx,ty],i)=>{
    const dx=tx-kx,dy=ty-ky,t=clamp(((x-kx)*dx+(y-ky)*dy)/(dx*dx+dy*dy));
    const distance=Math.hypot(x-kx-t*dx,y-ky-t*dy);
    const w=smooth(8,2,distance)*smooth(0,.84,t);
    if(w>weight){id=i+1;weight=w;}
   });
  }
  return [id,weight];
 }
 function makeGrid(){
  const vertices=[],indices=[],side=161;
  for(let r=0;r<side;r++)for(let c=0;c<side;c++){
   const x=400*c/(side-1),y=400*r/(side-1);
   vertices.push(x,y,...fingerBinding(x,y));
   if(r&&c){const i=r*side+c;indices.push(i-side-1,i-side,i,i-side-1,i,i-1);}
  }
  return {vertices:new Float32Array(vertices),indices:new Uint16Array(indices)};
 }
 const viewTransform=`
 uniform vec2 viewport;
 uniform float scale;
 vec4 project(vec2 p){vec2 xy=(p-200.)*scale;return vec4(2.*xy.x/viewport.x,-2.*xy.y/viewport.y,0.,1.);}
 `;
 const portraitVertex=viewTransform+`
 attribute vec4 surface;
 uniform float greeting,time,typing,nap,wave,voiceLevel;
 uniform vec2 mouth;
 uniform vec4 leftPress,rightPress;
 uniform vec2 palm;
 uniform vec4 hands;
 uniform float customHands;
 varying vec2 uv;
 void main(){
  vec2 p=surface.xy;uv=p/400.;
  float kind=surface.z;
  if(greeting<.5){
   if(customHands>.5) {
    vec2 left=(p-hands.xy)/vec2(32.,10.),right=(p-hands.zw)/vec2(30.,10.);
    p.y-=typing*(2.7*exp(-dot(left,left))*(.5+.5*sin(time*18.))
                +2.4*exp(-dot(right,right))*(.5+.5*sin(time*21.+1.)));
   }else if(kind>.5){
    float id=mod(kind-1.,8.);vec4 presses=id<4.?leftPress:rightPress;
    float f=mod(id,4.);float press=f<.5?presses.x:f<1.5?presses.y:f<2.5?presses.z:presses.w;
    if(kind>8.5)p.y+=.75*press;
    else p.y-=surface.w*(typing-press)*3.5;
   }
   // A resting employee settles as a whole through the shoulders.
   p.y+=1.9*nap*(1.-smoothstep(190.,358.,p.y))*smoothstep(50.,120.,p.x);
  }else{
   // Only the lower lip and chin move with the recorded speech envelope.
   vec2 localLip=(p-mouth)/vec2(12.,6.);
   p.y+=1.65*voiceLevel*exp(-dot(localLip,localLip));
   vec2 offset=p-palm;
   float wrist=(1.-smoothstep(21.,40.,abs(offset.x)))*(1.-smoothstep(-20.,10.,offset.y))*smoothstep(-120.,-90.,offset.y);
   vec2 local=offset;float angle=wave*wrist;
   p+=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*local-local;
  }
  p.y+=sin(time*1.48)*.45*(1.-smoothstep(282.,348.,p.y))*smoothstep(55.,92.,p.x);
  gl_Position=project(p);
 }`;
 const portraitFragment=`precision mediump float;
 uniform sampler2D image;
 uniform float opacity,accentDigits;
 uniform sampler2D digits;
 varying vec2 uv;
 void main(){
  vec3 ink=min(texture2D(image,uv).rgb*1.16,vec3(1.));
  // The garment carries a second, faint thread of digits following its folds.
  vec2 cloth=vec2(uv.x*104.+2.1*sin(uv.y*9.+uv.x*7.),uv.y*89.+1.8*sin(uv.x*13.));
  float glyph=mod(floor(cloth.x)*7.+floor(cloth.y)*3.,10.);
  float mark=texture2D(digits,vec2((glyph+fract(cloth.x))*.1,fract(cloth.y))).a;
  float weight=smoothstep(.48,.67,uv.y)*(1.-smoothstep(.81,.89,uv.y))*smoothstep(.05,.22,ink.r);
  ink+=vec3(mark*weight*accentDigits);
  gl_FragColor=vec4(ink,max(ink.r,max(ink.g,ink.b)))*opacity;
 }`;

 // Sample actual light from both portraits. Pair nearby regions in Morton
 // (Z-curve) order; every grain keeps its own two destinations on reversal.
 function spreadBits(x){
  x=(x|(x<<8))&0x00ff00ff;x=(x|(x<<4))&0x0f0f0f0f;
  x=(x|(x<<2))&0x33333333;return (x|(x<<1))&0x55555555;
 }
 function samplePortrait(image,count,random){
  const size=512,cv=document.createElement('canvas');cv.width=cv.height=size;
  const ctx=cv.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,size,size);
  const pixels=ctx.getImageData(0,0,size,size).data;
  const sums=new Float32Array(size*size);let total=0;
  for(let i=0;i<sums.length;i++){
   const k=4*i,l=(pixels[k]*.213+pixels[k+1]*.715+pixels[k+2]*.072)/255;
   total+=l>.014?l:0;sums[i]=total;
  }
  const points=[];let pixel=0;
  for(let i=0;i<count;i++){
   const threshold=total*(i+random())/count;
   while(pixel<sums.length-1&&sums[pixel]<=threshold)pixel++;
   const x=pixel%size,y=Math.floor(pixel/size),k=pixel*4;
   const peak=Math.max(1,pixels[k],pixels[k+1],pixels[k+2]);
   points.push({order:spreadBits(x)|(spreadBits(y)<<1),
    x:(x+random())*400/size,y:(y+random())*400/size,
    rgb:[pixels[k]/peak,pixels[k+1]/peak,pixels[k+2]/peak]});
  }
  points.sort((a,b)=>a.order-b.order);
  return {points,energy:total*400*400/(size*size*count)};
 }
 const dustVertex=viewTransform+`
 attribute vec2 start,end;
 attribute vec4 seeds;
 attribute vec3 workColor,greetColor;
 uniform float progress,dpr,opacity;
 uniform vec2 energy;
 varying vec4 ink;
 void main(){
  float t=clamp((progress-.025*seeds.x)/(1.-.025*(seeds.x+seeds.y)),0.,1.);
  float travel=smoothstep(.23,.82,t);
  vec2 p=mix(start,end,travel);
  float burst=sin(3.14159*t);
  float angle=6.28318*seeds.z;
  vec2 ray=normalize(p-vec2(197.,214.)+vec2(.07,.03));
  vec2 curve=vec2(-ray.y,ray.x);
  vec2 direction=vec2(cos(angle),sin(angle));
  vec2 drift=ray*(12.+47.*seeds.y)+direction*(23.+71.*seeds.x)
    +curve*(27.*sin(6.28318*t+angle)+11.);
  // Constrain the furthest grains gently before the edges of the portrait.
  vec2 room=max(mix(p,400.-p,step(vec2(0.),drift)),vec2(1.));
  p+=burst*drift*room/(room+.8*abs(drift));
  gl_Position=project(p);
  float diameter=(1.05+.95*seeds.w+.48*burst)*scale*dpr;
  gl_PointSize=max(1.,diameter);
  float flux=mix(energy.x,energy.y,travel)*pow(scale*dpr/gl_PointSize,2.);
  float light=clamp(3.8*flux,.0,.94)*opacity*(1.+.24*burst);
  ink=vec4(mix(workColor,greetColor,travel)*light,light);
 }`;
 const dustFragment=`precision mediump float;
 varying vec4 ink;
 void main(){
  vec2 q=gl_PointCoord*2.-1.;
  gl_FragColor=ink*(1.-smoothstep(.04,1.,dot(q,q)));
 }`;
 function program(gl,vertex,fragment){
  const id=gl.createProgram();
  for(const [type,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
   const shader=gl.createShader(type);gl.shaderSource(shader,src);gl.compileShader(shader);
   if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
   gl.attachShader(id,shader);gl.deleteShader(shader);
  }
  gl.linkProgram(id);if(!gl.getProgramParameter(id,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(id));
  const u={};for(let i=0;i<gl.getProgramParameter(id,gl.ACTIVE_UNIFORMS);i++){
   const {name}=gl.getActiveUniform(id,i);u[name]=gl.getUniformLocation(id,name);
  }
  return {id,u};
 }
 const grid=makeGrid();
 function painter(canvas,role){
  const gl=canvas.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:false});
  if(!gl)return null;
  const portrait=program(gl,portraitVertex,portraitFragment),dust=program(gl,dustVertex,dustFragment);
  function buffer(type,data){const b=gl.createBuffer();gl.bindBuffer(type,b);gl.bufferData(type,data,gl.STATIC_DRAW);return b;}
  const body=buffer(gl.ARRAY_BUFFER,grid.vertices),indices=buffer(gl.ELEMENT_ARRAY_BUFFER,grid.indices);
  const surface=gl.getAttribLocation(portrait.id,'surface');
  const attrs=Object.fromEntries(['start','end','workColor','greetColor','seeds'].map(k=>[k,gl.getAttribLocation(dust.id,k)]));
  const poses={},count=role===0?36000:25000;
  let seed=73997;
  function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
  const seeds=buffer(gl.ARRAY_BUFFER,Float32Array.from({length:count*4},random));
  function texture(image){
   const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
   for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE);
   const pot=n=>(n&(n-1))===0,mips=pot(image.width)&&pot(image.height);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,mips?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR);
   if(mips)gl.generateMipmap(gl.TEXTURE_2D);return tex;
  }
  const font=document.createElement('canvas');font.width=200;font.height=28;
  const pen=font.getContext('2d');pen.font='22px monospace';pen.fillStyle='white';pen.textAlign='center';
  for(let i=0;i<10;i++)pen.fillText(i,20*i+10,22);
  const digits=texture(font);
  const sources=role===0?{work:secretaryTexture,talk:secretaryGreeting}:deskTextures[role-1];
  for(const [pose,src] of Object.entries(sources)){
   const im=new Image();im.src=src;
   im.decode().then(()=>{
    gl.activeTexture(gl.TEXTURE0);
    poses[pose]={tex:texture(im),image:im};
    if(role===0&&pose==='work')poses.idle=poses.work;
   }).catch(()=>{canvas.dataset.fallback='true';});
  }
  // Steady workstations need only the portrait. Build the point buffers once
  // the operator actually changes this employee's pose.
  function prepareDust(pose){
   if(pose.vbo)return;
   const sample=samplePortrait(pose.image,count,random),points=new Float32Array(count*5);
   sample.points.forEach((p,i)=>points.set([p.x,p.y,...p.rgb],i*5));
   pose.vbo=buffer(gl.ARRAY_BUFFER,points);pose.energy=sample.energy;pose.image=null;
  }
  function view(pass,w,h,scale){
   gl.useProgram(pass.id);gl.uniform2f(pass.u.viewport,w,h);gl.uniform1f(pass.u.scale,scale);
  }
  gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.ONE,gl.ONE,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  return (w,h,scale,params)=>{
   const from=poses[params.from],to=poses[params.to];if(!from||!to)return false;
   gl.viewport(0,0,canvas.width,canvas.height);gl.clear(gl.COLOR_BUFFER_BIT);
   const t=params.progress,end=t>.5,shown=end?params.to:params.from;
   const scatter=smooth(0,.10,t)*(1-smooth(.9,1,t));
   if(scatter<1){
    view(portrait,w,h,scale);const u=portrait.u;
    gl.bindBuffer(gl.ARRAY_BUFFER,body);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indices);
    gl.enableVertexAttribArray(surface);gl.vertexAttribPointer(surface,4,gl.FLOAT,false,16,0);
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,digits);gl.uniform1i(u.digits,1);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,end?to.tex:from.tex);gl.uniform1i(u.image,0);
    gl.uniform1f(u.accentDigits,role===0?.10:.045);
    gl.uniform2fv(u.mouth,rigs[role].mouth);gl.uniform1f(u.customHands,role===0?0:1);gl.uniform2fv(u.palm,rigs[role].palm);gl.uniform4fv(u.hands,rigs[role].hands);
    gl.uniform1f(u.greeting,+(shown==='talk'));gl.uniform1f(u.opacity,1-scatter);
    for(const key of ['time','typing','nap','voiceLevel','wave'])gl.uniform1f(u[key],params[key]);
    gl.uniform4fv(u.leftPress,params.leftPress);gl.uniform4fv(u.rightPress,params.rightPress);
    gl.drawElements(gl.TRIANGLES,grid.indices.length,gl.UNSIGNED_SHORT,0);gl.disableVertexAttribArray(surface);
   }
   if(scatter>0){
    prepareDust(from);prepareDust(to);
    view(dust,w,h,scale);const u=dust.u;
    const attr=(loc,b,n,stride,offset)=>{gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,n,gl.FLOAT,false,stride,offset);};
    attr(attrs.start,from.vbo,2,20,0);attr(attrs.workColor,from.vbo,3,20,8);
    attr(attrs.end,to.vbo,2,20,0);attr(attrs.greetColor,to.vbo,3,20,8);attr(attrs.seeds,seeds,4,16,0);
    gl.uniform1f(u.dpr,canvas.width/w);gl.uniform2f(u.energy,from.energy,to.energy);
    gl.uniform1f(u.progress,t);gl.uniform1f(u.opacity,scatter);
    gl.drawArrays(gl.POINTS,0,count);Object.values(attrs).forEach(attr=>gl.disableVertexAttribArray(attr));
   }
   return true;
  };
 }
 const rigs=[
  {hands:[0,0,0,0],palm:[88,271],mouth:[207,126]},
  {hands:[74,372,166,372],palm:[97,244],mouth:[213,130]},
  {hands:[75,372,173,375],palm:[82,209],mouth:[217,135]},
  {hands:[77,368,165,372],palm:[103,221],mouth:[206,129]},
  {hands:[78,369,172,370],palm:[115,252],mouth:[200,139]},
  {hands:[77,371,174,369],palm:[98,233],mouth:[197,127]},
  {hands:[78,370,167,371],palm:[119,310],mouth:[205,140]},
  {hands:[76,371,165,370],palm:[95,221],mouth:[198,130]}
 ];
 const pool=[],live=new Set(),stations=new WeakMap();
 const visibility=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries){
   const a=stations.get(target);if(a)a.visible=isIntersecting;
  }
 },{rootMargin:'80px'}):null;
 let audio=null,sound=false,raf=0,last=0;
 function toggleSound(){
  if(sound){sound=false;return false;}
  try{const AudioCtor=window.AudioContext||window.webkitAudioContext;audio??=new AudioCtor();audio.resume().catch(()=>{});sound=true;}catch{sound=false;}
  return sound;
 }
 function keyClick(){
  if(!sound||audio?.state!=='running')return;
  const t=audio.currentTime,o=audio.createOscillator(),g=audio.createGain();
  o.type='triangle';o.frequency.setValueAtTime(560,t);o.frequency.exponentialRampToValueAtTime(145,t+.026);
  g.gain.setValueAtTime(.024,t);g.gain.exponentialRampToValueAtTime(.0001,t+.032);
  o.connect(g);g.connect(audio.destination);o.start(t);o.stop(t+.034);o.onended=()=>{o.disconnect();g.disconnect();};
 }
 function advance(a,target,ms){
  if(reduced.matches){a.from=a.to=target;a.progress=1;return;}
  const p=clamp((ms-a.began)/(1000*morphSeconds));
  if(p>=1)a.from=a.to;
  if(target!==a.to){
   if(target===a.from&&a.from!==a.to){
    [a.from,a.to]=[a.to,a.from];a.began=ms-(1-p)*1000*morphSeconds;
   }else{
    a.from=p<.5?a.from:a.to;a.to=target;a.began=ms;
   }
  }
  a.progress=a.from===a.to?1:clamp((ms-a.began)/(1000*morphSeconds));
 }
 function paint(a,ms,elapsed){
  const dt=Math.min(.09,elapsed);a.t+=dt;
  const state=a.state(),greet=state==='talk',working=state==='work';
  advance(a,a.badge?'talk':state,ms);
  if(a.el.dataset.state!==state){
   a.el.dataset.state=state;a.onState?.(state);
  }
  a.waveAge=greet&&a.progress===1?a.waveAge+dt:0;
  const beat=clamp(a.waveAge/.85);
  const wave=reduced.matches?0:.044*Math.sin(beat*2*Math.PI)*Math.sin(beat*Math.PI);
  a.nap=state==='idle'&&!reduced.matches?.4+.3*Math.sin(a.t*1.05):0;
  a.press=mix(a.press,+working,1-Math.exp(-12*dt));
  const step=a.t/.192,stroke=Math.floor(step),cycle=[3,4,1,6,2,-1,5,0,4,2,7,-1,-1];
  const finger=cycle[stroke%cycle.length],u=step-stroke,presses=Array(8).fill(0);
  if(finger>=0&&!reduced.matches)presses[finger]=a.press*smooth(.04,.43,u)*smooth(.97,.52,u);
  if(working&&a.near&&finger>=0&&u>=.43&&stroke!==a.strike){
   keyClick();a.strike=stroke;
  }
  const params={time:reduced.matches?0:a.t,from:a.from,to:a.to,progress:a.progress,wave,typing:reduced.matches?0:a.press,leftPress:presses.slice(0,4),rightPress:presses.slice(4),nap:a.nap,voiceLevel:reduced.matches?0:a.level};
  const w=a.el.clientWidth,h=a.el.clientHeight,pr=Math.min(2,devicePixelRatio||1);
  const {cv,draw}=pool[a.id];
  if(cv.parentElement!==a.el)return;
  if(w&&h&&draw){
   if(cv.width!==Math.round(w*pr)||cv.height!==Math.round(h*pr)){cv.width=Math.round(w*pr);cv.height=Math.round(h*pr);}
   const sc=Math.min(w/396,h/411)*(a.near?.98:1);
   if(draw(w,h,sc,params))a.el.classList.add('desk-ready');
  }
  if(!a.el.classList.contains('desk-ready')&&a.fallbackPose!==a.to){
   a.fallbackPose=a.to;
   a.img.src=src(a.id,a.to);
  }
  a.el.dataset.motion=greet?'greeting':working?'typing':'idle';
 }
 function frame(ms){
  raf=0;if(document.hidden)return;
  if(ms-last>=32){
   for(const a of live){
    if(!a.el.isConnected){visibility?.unobserve(a.el);live.delete(a);continue;}
    if(a.parked||(a.holdPose&&a.progress===1))continue;
    if(a.near||a.visible||!a.el.classList.contains('desk-ready'))paint(a,ms,(ms-last)/1000);
   }
   last=ms;
  }
  if(live.size)raf=requestAnimationFrame(frame);
 }
 function start(){if(!raf&&!document.hidden){last=performance.now();raf=requestAnimationFrame(frame);}}
 document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelAnimationFrame(raf);raf=0;}else start();});
 function src(id,state){
  if(id===0)return state==='talk'?secretaryGreeting:secretaryTexture;
  return deskTextures[id-1][state];
 }
 function make(id,person,near){
  const el=document.createElement('div');el.className='art secretary-desk';el.dataset.employee=id;
  const img=new Image();img.src=src(id,person.state);img.alt=person.name+'的数字工位';el.append(img);
  if(!pool[id]){
   const cv=document.createElement('canvas');cv.setAttribute('aria-hidden','true');cv.className='desk-render';
   pool[id]={cv,draw:painter(cv,id)};
   cv.addEventListener('webglcontextlost',event=>{
    event.preventDefault();pool[id].draw=null;cv.parentElement?.classList.remove('desk-ready');
   });
   cv.addEventListener('webglcontextrestored',()=>{pool[id].draw=painter(cv,id)});
  }
  pool[id].cv.parentElement?.classList.remove('desk-ready');
  el.append(pool[id].cv);
  const a={id,el,img,near,person,hover:false,chat:false,speaking:false,until:0,level:0,t:0,waveAge:0,
   from:person.state,to:person.state,progress:1,began:-1000,press:0,strike:-1,
   state(){if(this.chatPose)return this.speaking?"talk":this.chatPose;return this.hover||this.chat||this.speaking||performance.now()<this.until?'talk':this.person.state;}};
  a.visible=true;stations.set(el,a);visibility?.observe(el);live.add(a);start();return a;
 }
 return {make,src,toggleSound};
})();
