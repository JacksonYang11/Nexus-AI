import { tabStore } from "../dataStore.js";
import { animateChat, followConversation } from "./chat-zoom.js";
import { accounts, getAccount } from "../accounts.js";
import { deskActors, reduced } from "./ui.js";
import { secretaryTexture } from "./portraits.js";
import { Office } from "./office.js";

// The same form handles typed messages and a single complete utterance.
// Voice mode exists only in the current, visible conversation.
export const Conversation =  (() => {
  const sessions = new Map();
  // This ticket is single-use, never persisted, and only issued during the
  // synchronous navigation caused by a home voice submission.
  let voiceSubmit, transfer;
  function navigate(next) {
    transfer=null;
    if (voiceSubmit?.b.context==="home" && next.page==="flow" && Office.projects[next.code]?.started && !document.hidden) {
      transfer={source:voiceSubmit.b, code:next.code, before:voiceSubmit.before[next.code],
        expires:performance.now()+4500};
    }
  }
  document.addEventListener("visibilitychange",()=>{if(document.hidden)transfer=null;});
  window.addEventListener("pagehide",()=>{transfer=null;});
  const topic = b => b.topic || ((b.context === "home" ? "home" : b.code) + (b.period === "2026-09" ? ":09" : ""));
  const key = b => "nexus:conversation:v1:" + topic(b);
  const now = () => new Date().toLocaleTimeString("zh-CN", {
    hour: "2-digit", minute: "2-digit", hour12: false,
  });
  function save(b) {
    try { tabStore.setItem(key(b), JSON.stringify(b.data)); } catch {}
  }
  function historyFor(b) {
    let data = sessions.get(topic(b));
    if (!data) {
      try { data = JSON.parse(tabStore.getItem(key(b))); } catch {}
      if (!Array.isArray(data?.turns)) data = { turns: [], draft: "", seen: 0 };
      sessions.set(topic(b), data);
    }
    return data;
  }
  function add(b, from, text, time = now(), basis) {
    if (!text) return;
    b.data.turns.push({ from, text, time, basis });
    b.data.turns = b.data.turns.slice(-120);
    save(b);
    b.view?.render(from === "阿岚");
  }
  function readPanel(b, initial = false) {
    if (!b.panel.isConnected) return;
    // Keep the link attached to its own turn, without reading its label aloud.
    const link = b.reply.querySelector(".chat-basis");
    const basis = link && JSON.parse(link.dataset.basis);
    const body = [...b.reply.childNodes].map(n => n.textContent.trim()).filter(Boolean).join("\n");
    const text = link ? body.slice(0,-link.textContent.length).trimEnd() : body;
    if (b.context === "project") {
      const messages = Office.projects[b.code].messages;
      if (messages.length < b.data.seen) {
        b.data.turns.length = 0;
        b.data.seen = 0;
      }
      for (const m of messages.slice(b.data.seen)) {
        b.data.seen++;
        add(b, m.from, m.text, m.time || (initial ? "" : now()), m.basis || (m.text === text && basis));
      }
      // Inline step explanations are transient. Handoffs, questions and
      // replies arrive via the project messages above and are read once.
      if (!b.reply.hasAttribute("data-progress") && text && text !== b.last && b.data.turns.at(-1)?.text !== text)
        add(b, "阿岚", text, now(), basis);
    } else if (text) {
      const {notice, task, receipt} = b.reply.dataset;
      // Rotating the project rail must not deliver the same handoff twice.
      const delivered = b.data.delivered ||= {};
      const incoming = notice === "reply" || notice === "waiting";
      const delivery = receipt || text;
      const fresh = b.sent || (incoming && delivered[task] !== delivery);
      if (fresh || (!b.data.turns.length && !b.reply.hasAttribute("data-progress"))) {
        if (incoming) delivered[task] = delivery;
        if (fresh && !b.view?.isExpanded()) {
          b.data.unread = (b.data.unread || 0) + 1;
          b.setUnread?.(b.data.unread);
        }
        add(b, "阿岚", text, now(), basis);
      }
    }
    // A session saved before inline sources were available can still be open.
    const last = b.data.turns.at(-1);
    if (basis && last?.from === "阿岚" && last.text === text && !last.basis) {
      last.basis = basis;
      save(b);
    }
    b.sent = false;
    b.last = text;
    b.view?.options();
  }

  // Use the reader's own close action so its follow lock and the zoom label
  // are restored together, including when a conversation is already open.
  function restoreChatPane(b) {
    b.inlineHost?.closest("#delivery[data-reader]")?.querySelector("#expandSource")?.click();
  }

  function bind(b) {
    b.period = Office.projects[b.code]?.period || "2026-08";
    const { panel, input, form, reply, choices } = b;
    // Keep the original demo account's existing home history and drafts.
    if (getAccount().id !== "sales") b.topic = topic(b) + ":" + getAccount().id;
    b.data = historyFor(b);
    b.setUnread?.(b.data.unread || 0);
    input.value = b.data.draft || input.value;
    const name = panel.querySelector("h1, .task-line > b");
    const node = b.context === "project" ? document.getElementById("secretaryNode") : null;
    const targets = [name, node].filter(Boolean);
    const mic = form.querySelector(".lan-toggle");
    mic.innerHTML = micPath;
    const open = event => {
      if (!panel.isConnected) return;
      if (b.view?.isExpanded()) {
        if (node?.contains(event.target) && (event.type==="click" || ["Enter"," "].includes(event.key))) {
          event.preventDefault();
          restoreChatPane(b);
          b.inlineHost?.querySelector("textarea")?.focus();
        }
        return;
      }
      if (event.target === input || event.target === form || event.target.closest(".lan-inbox") || mic.contains(event.target)) {
        b.view = expand(b, targets, true);
        if (mic.contains(event.target)) b.view.startVoice();
        return;
      }
      if (event.type==="keydown") {
        if (!["Enter", " "].includes(event.key)) return;
        event.preventDefault();
      } else if (event.target.closest("form,button,select,a,input,textarea,label") ||
          window.getSelection()?.toString()) return;
      const trigger = targets.find(el=>el.contains(event.target)) || name;
      trigger.focus({preventScroll:true});
      b.view = expand(b, targets);
    };
    for (const target of targets) {
      target.tabIndex = 0;
      target.setAttribute("role","button");
      target.setAttribute("aria-haspopup","dialog");
      target.setAttribute("aria-expanded","false");
      target.setAttribute("aria-label","阿岚，总秘书，进入对话");
      target.addEventListener("keydown",open);
    }
    node?.addEventListener("click",open);
    const sync = () => {
      b.data.draft = input.value;
      save(b);
      b.view?.sync();
    };
    const send = () => {
      const q = input.value.trim();
      if (!q) return;
      if (voiceSubmit?.b!==b) {
        b.data.draft = "";
        b.view?.stop();
      }
      if (b.context === "home") {
        b.sent = true;
        add(b, getAccount().name, q);
      }
      save(b);
      queueMicrotask(() => {
        if (panel.isConnected) sync();
      });
    };
    // Submit a complete suggestion independently of any unfinished draft.
    b.prompts.sender.current = text => {
      if (!panel.isConnected) return;
      const previous = input.value;
      const started = Office.projects[b.code]?.started;
      try {
        input.value = text;
        form.requestSubmit();
      } finally {
        input.value = previous;
        sync();
      }
      if (b.context === "project" && !started && Office.projects[b.code].started)
        b.view?.close();
    };
    const watch = new MutationObserver(() => readPanel(b));
    watch.observe(reply, {childList:true,subtree:true,characterData:true,attributeFilter:["data-notice","data-receipt","data-task"]});
    watch.observe(choices, {childList:true,subtree:true});
    panel.addEventListener("click", open);
    input.addEventListener("input", sync);
    form.addEventListener("submit", send, true);
    readPanel(b, true);
    if (transfer && b.context==="project" && b.code===transfer.code) {
      const handoff=transfer;
      transfer=null;
      if(!document.hidden && performance.now()<handoff.expires) {
        panel.style.viewTransitionName="lan-dispatch";
        b.view=expand(b, targets);
        b.view.startVoice(handoff);
      }
    }
    return () => {
      b.prompts.sender.current = null;
      watch.disconnect();
      panel.removeEventListener("click", open);
      input.removeEventListener("input", sync);
      form.removeEventListener("submit", send, true);
      b.view?.destroy(true);
      for(const target of targets) target.removeEventListener("keydown",open);
      node?.removeEventListener("click",open);
    };
  }

  // Same 24-unit grid and fine strokes as the Office Hours conversation panel.
  const paths = {
    mic: "M8.6 5.85a3.4 3.4 0 1 1 6.8 0v5.5a3.4 3.4 0 1 1-6.8 0ZM5.2 11.4a6.8 6.8 0 0 0 13.6 0M12 18.2v3.35",
    send: "M3.26 10.26 20.44 3a.48.48 0 0 1 .63.63l-7.18 17.15a.46.46 0 0 1-.86-.03l-2.64-7.1-7.12-2.53a.46.46 0 0 1-.01-.86ZM10.39 13.65 20.8 3.3",
    auto: "M3 10a1 1 0 0 1 1-1h3l5-4.4v14.8L7 15H4a1 1 0 0 1-1-1ZM15.6 8.65a5.1 5.1 0 0 1 0 6.7M18.25 6a8.7 8.7 0 0 1 0 12",
    back: "M10 5 3 12l7 7M3.5 12H21",
    play: "M7 5.2q0-1.65 1.5-.8l11 6.7q1.35.9 0 1.8l-11 6.7q-1.5.85-1.5-.8Z",
    replay:"M4 10a8.3 8.3 0 1 1 .95 6.1M4 4.5V10h5.5",
    stop: "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M9.8 8.5v7m4.4-7v7",
    cancel: "M5 5l14 14M19 5 5 19",
  };
  const glyph = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
  const micPath = glyph("mic"), stopIcon = glyph("stop");
  function expand(b, targets, fromComposer=false) {
    const dialog = document.createElement("dialog");
    dialog.id = "lanConversation";
    dialog.setAttribute("aria-labelledby","lanName");
    dialog.innerHTML = `<div class="lan-shell">
      <button type="button" class="lan-fold" aria-label="收起对话" title="返回原页面">${glyph("back")}返回</button>
      <div class="lan-portrait">
        <div class="lan-face"></div>
        <div class="lan-info"><h2 id="lanName">阿岚 <small>总秘书</small></h2>
          <div class="lan-mode"><i></i><span>与你对话</span></div>
        </div>
      </div>
      <div class="lan-room">
        <div class="lan-head">
          <span></span>
          <button type="button" class="lan-auto" aria-pressed="false" aria-label="自动朗读" title="自动朗读阿岚的回复">${glyph("auto")}自动朗读</button>

        </div>
        <div class="lan-log" role="log" aria-label="与阿岚的对话" tabindex="0"></div>
        <div class="lan-actions"></div>
        <div class="lan-capture" hidden>
          <div class="lan-wave" aria-hidden="true">${"<i></i>".repeat(7)}</div>
          <span role="status"></span>
          <button type="button" class="lan-cancel" title="结束语音" aria-label="结束语音">${glyph("cancel")}结束语音</button>
        </div>
        <div class="lan-prompts"></div>
        <form class="lan-write">
          <button class="lan-mic" type="button" aria-label="语音输入" title="语音输入" aria-describedby="lanPrivacy">${micPath}</button>
          <textarea rows="1" aria-label="给阿岚发消息" placeholder="给阿岚发消息…" maxlength="${b.input.maxLength>0 ? b.input.maxLength : 180}"></textarea>
          <button type="submit" class="lan-send" aria-label="发送给阿岚" title="发送给阿岚">${glyph("send")}</button>
        </form>
        <div class="lan-hint" role="status" id="lanPrivacy"></div>
      </div></div>`;
    const find = s => dialog.querySelector(s);
    find(".lan-head span").textContent = b.title || (b.context === "home" ? "事务所" : b.code + " 公司") + "　/　" + b.period.replace("-",".");
    const log = find(".lan-log"), draft = find("textarea"), send = find(".lan-send");
    const actions = find(".lan-actions"), fold = find(".lan-fold"), mic = find(".lan-mic");
    const auto = find(".lan-auto"), cap = find(".lan-capture"), hint = find(".lan-hint");
    const note = "点麦克风连续对话，说完自动发送并朗读回复。识别可能使用浏览器在线服务。";
    const transcript=cap.querySelector("span");
    const queued=[];
    let running=false, silence=0, resumeTimer, answerTimer, listenTimer;
    const actor = deskActors.get(4);
    const project=b.context==="project";
    let wasChatting, stopPortrait;
    const slot = document.createComment("secretary");
    function movePortrait() {
      if(actor?.el.isConnected) {
        wasChatting=actor.chat;
        actor.el.before(slot);
        find(".lan-face").append(actor.el);
        actor.chat = true;
        actor.hover = false;
      } else if (!find(".lan-face").childElementCount) {
        const photo = new Image();
        photo.alt = "";
        photo.src = secretaryTexture;
        find(".lan-face").append(photo);
      }
    }
    function restorePortrait() {
      if(slot.parentNode){
        actor.chat=project ? !!(Office.projects[b.code].waiting || Office.projects[b.code].dispatching) : wasChatting;
        slot.replaceWith(actor.el);
      }
    }
    let disposed = false, leaving = false, speech, capture, autoRead = false, animation;
    const played = new Set();
    function status(text = note, error = false) {
      hint.textContent = text;
      hint.classList.toggle("warning",error);
    }
    function sync() {
      if (b.input.value !== draft.value) draft.value = b.input.value;
      draft.style.height="auto";
      draft.style.height=Math.min(draft.scrollHeight,104)+"px";
      send.disabled = !draft.value.trim();
    }
    function update(text) {
      b.input.value = text;
      b.input.dispatchEvent(new Event("input",{bubbles:true}));
      sync();
    }
    function mode() {
      if (actor) actor.speaking=!!speech;
      dialog.dataset.voice = capture ? "listening" : speech ? "reading" : "quiet";
      find(".lan-mode span").textContent = capture ? "正在聆听" : speech ? "正在朗读" : "与你对话";
      cap.hidden = !running;
      dialog.dataset.continuous=String(running);
      auto.disabled=running;
      auto.setAttribute("aria-pressed",running || autoRead);
      mic.innerHTML = running ? stopIcon : micPath;
      mic.title = running ? "结束连续语音" : "开始连续语音";
      mic.setAttribute("aria-pressed",running);
      mic.setAttribute("aria-label",mic.title);
      mic.classList.toggle("recording",running);
      sync();
      for (const btn of log.querySelectorAll(".lan-play")) {
        const turn=b.data.turns[Number(btn.dataset.turn)];
        const active=speech?.turn===turn;
        const label=active ? "停止朗读" : played.has(turn) ? "重播" : "朗读";
        btn.title=label;
        btn.setAttribute("aria-label",label);
        btn.innerHTML=(active ? stopIcon : glyph(played.has(turn)?"replay":"play"))+label;
        btn.disabled=running && !active;
      }
    }
    function canContinue() {
      return running && !disposed && !leaving && !document.hidden &&
        dialog.open && b.panel.isConnected;
    }
    function stopSpeech() {
      if (!speech) return;
      clearTimeout(speech.watchdog);
      speech = null;
      try { window.speechSynthesis.cancel(); } catch {}
      mode();
    }
    function endVoice(text=note, error=false) {
      running=false;
      if (transfer?.source===b) transfer=null;
      clearTimeout(resumeTimer);
      clearTimeout(answerTimer);
      clearTimeout(listenTimer);
      queued.length=0;
      const pending=capture;
      capture=null;
      // Clear ownership first. Chrome can deliver abort/error/end synchronously.
      try { pending?.abort(); } catch {}
      stopSpeech();
      mode();
      status(text,error);
    }
    function fail(text) {
      endVoice(text+" 已停止语音，仍可打字。", true);
    }
    function play(turn) {
      if (running && speech?.turn===turn) return endVoice();
      if (speech?.turn===turn) return stopSpeech();
      if (capture || !turn || disposed || leaving || document.hidden) return;
      stopSpeech();
      if (!window.speechSynthesis || !window.SpeechSynthesisUtterance)
        return fail("当前浏览器不支持朗读。");
      try {
        const utterance = new SpeechSynthesisUtterance(turn.text);
        const inEnglish = document.documentElement.lang === "en" && !/\p{Script=Han}/u.test(turn.text);
        utterance.lang = inEnglish ? "en-US" : "zh-CN";
        const voice = speechSynthesis.getVoices?.().find(v=>inEnglish ? /^en[-_]/i.test(v.lang) : /^zh[-_](CN|Hans)/i.test(v.lang));
        if (voice) utterance.voice=voice;
        const watchdog=setTimeout(()=>{
          if(speech?.utterance===utterance) fail("朗读响应超时。");
        }, Math.max(30000, turn.text.length*650));
        speech={turn,utterance,watchdog};
        utterance.onstart=()=>{if(speech?.utterance===utterance) played.add(turn);};
        utterance.onend=()=>{
          if (speech?.utterance!==utterance) return;
          clearTimeout(watchdog);
          played.add(turn);
          speech=null;
          mode();
          if(canContinue()) pump();
        };
        utterance.onerror=()=>{
          if (speech?.utterance===utterance) fail("朗读失败，请检查中文语音和播放权限。");
        };
        mode();
        if(running) transcript.textContent="阿岚正在自动播报…";
        else status();
        speechSynthesis.speak(utterance);
      } catch { fail("当前设备无法朗读。"); }
    }
    auto.onclick=()=>{
      if(running) return;
      if (!window.speechSynthesis || !window.SpeechSynthesisUtterance)
        return status("当前浏览器不支持朗读，仍可使用文字聊天。",true);
      autoRead=!autoRead;
      auto.setAttribute("aria-pressed",autoRead);
      if (autoRead) play(b.data.turns.findLast(t=>t.from==="阿岚"));
      else stopSpeech();
    };
    // One speech engine at a time. Progress reports wait until the speaker
    // finishes. A short gap after playback prevents the mic hearing the tail.
    function pump(delay=260) {
      clearTimeout(resumeTimer);
      if(!canContinue() || speech || capture) return;
      if(queued.length) return play(queued.shift());
      transcript.textContent="我在听…";
      resumeTimer=setTimeout(listen,delay);
    }
    function enqueue(turn) {
      if(!canContinue()) return;
      clearTimeout(answerTimer);
      queued.push(turn);
      if(!capture) return pump();
      // If someone is speaking, finish their utterance before reading work
      // updates. Otherwise release the mic, awaiting its end event.
      if(!capture.hasSpeech && capture.ready) drain(capture);
    }
    function render(fresh=false) {
      if (fresh && !running) stopSpeech();
      const fragment=document.createDocumentFragment();
      b.data.turns.forEach((turn,i)=>{
        const row=document.createElement("div");
        const mine=accounts.some(a=>a.name===turn.from) || /^(我|张总|总经理(?: · 我)?)$/.test(turn.from);
        row.className="lan-turn"+(mine?" mine":"");
        const name=document.createElement("div");
        name.className="lan-author";
        name.textContent=turn.from + (turn.time ? "　"+turn.time : "");
        const message=document.createElement("p");
        message.textContent=turn.text;
        if (!mine) row.append(name);
        row.append(message);
        if (!mine && turn.basis) {
          const link=document.createElement("button");
          link.type="button";
          link.className="chat-basis";
          link.textContent="查看依据";
          link.onclick=()=>{
            close();
            b.reveal(turn.basis);
          };
          message.append(link);
        }
        if(turn.from==="阿岚") {
          const button=document.createElement("button");
          button.type="button";
          button.className="lan-play";
          button.dataset.turn=i;
          button.onclick=()=>play(turn);
          name.append(button);
        }
        fragment.append(row);
      });
      log.replaceChildren(fragment);
      mode();
      log.scrollTop=log.scrollHeight;
      if(fresh && running) enqueue(b.data.turns.at(-1));
      else if(fresh && autoRead && !document.hidden) play(b.data.turns.at(-1));
    }
    function options() {
      actions.replaceChildren();
      for (const source of b.choices.querySelectorAll("button")) {
        const button=document.createElement("button");
        button.type="button";
        button.textContent=source.textContent;
        button.disabled=source.disabled;
        button.onclick=()=>{
          if(!source.isConnected) return;
          endVoice();
          if(b.context==="home") add(b,getAccount().name,source.textContent);
          source.click();
          if(document.querySelector("dialog[open]:not(#lanConversation)") || /查看|资料|记录|view|files|records/i.test(source.textContent)) close();
        };
        actions.append(button);
      }
    }
    function submitSpoken(text) {
      if(!canContinue()) return;
      if(/^(?:请|帮我)?(?:结束|关闭|停止|退出)(?:连续)?(?:语音|通话|对话|语音通话|语音对话|语音聊天|麦克风)[。！!，,\s]*$/.test(text))
        return endVoice();
      if(text.length>b.input.maxLength && b.input.maxLength>0)
        return fail("这句话太长，没有发送，请分开说。");
      const previous=b.input.value;
      const before=Object.fromEntries(Object.entries(Office.projects).map(([c,p])=>[c,p.messages.length]));
      transcript.textContent="阿岚正在回复…";
      mode();
      clearTimeout(answerTimer);
      answerTimer=setTimeout(()=>{
        if(canContinue()) fail("我还没收到回复，请查看项目进度。");
      },12000);
      if(!project) dialog.style.viewTransitionName="lan-dispatch";
      voiceSubmit={b,before};
      try {
        // Do not concatenate a typed draft with a voice instruction. The
        // ordinary form sees only this final transcript for the current turn.
        b.input.value=text;
        b.form.requestSubmit();
      } finally {
        voiceSubmit=null;
        b.input.value=previous;
        b.data.draft=previous;
        save(b);
        if(!disposed) sync();
      }
    }
    function drain(r) {
      if(capture!==r || r.stopping) return;
      r.stopping=true;
      clearTimeout(listenTimer);
      listenTimer=setTimeout(()=>{
        if(capture===r) fail("这次语音识别未完成，请重新说一遍。");
      },3500);
      try {r.stop();} catch { /* A natural end may already be pending. */ }
    }
    function listen(){
      if(!canContinue() || capture || speech) return;
      if(queued.length) return pump();
      const Recognizer=window.SpeechRecognition || window.webkitSpeechRecognition;
      let r;
      try{r=new Recognizer();}catch{return fail("语音服务暂时无法启动，您可以打字回复。");}
      capture=r;
      r.lang="zh-CN";
      r.continuous=false;
      r.interimResults=true;
      let finalText="";
      transcript.textContent="正在开启麦克风…";
      mode();
      const valid=()=>capture===r && canContinue();
      r.onstart=()=>{
        if(!valid()) return;
        r.ready=true;
        transcript.textContent="我在听，请讲…";
        if(queued.length && !r.hasSpeech) drain(r);
      };
      r.onspeechstart=()=>{
        if(valid()) r.hasSpeech=true;
      };
      r.onresult=e=>{
        if(!valid()) return;
        r.hasSpeech=true;
        let complete="",part="";
        for(const item of Array.from(e.results)) {
          if(item.isFinal) complete+=item[0].transcript;
          else part+=item[0].transcript;
        }
        transcript.textContent=complete+part;
        if(complete.trim() && !part) {
          finalText=complete.trim();
          drain(r);
        }
      };
      r.onerror=e=>{
        if(!valid()) return;
        if(e.error==="no-speech") {
          finalText="";
          // Chrome follows this event with onend. Never retry from both.
          return;
        }
        const reason={"not-allowed":"麦克风权限被拒绝，请在浏览器中允许访问。","service-not-allowed":"浏览器不允许使用语音服务。","audio-capture":"未找到可用麦克风。","network":"语音服务连接失败。","language-not-supported":"浏览器不支持中文语音识别。"};
        fail(reason[e.error]||"语音识别未完成。");
      };
      r.onend=()=>{
        if(!valid()) return;
        clearTimeout(listenTimer);
        capture=null;
        mode();
        if(finalText){
          silence=0;
          submitSpoken(finalText);
        } else if(queued.length) {
          pump();
        } else if(++silence<2) {
          pump(650);
          transcript.textContent="没有听清，请再说一次…";
        } else endVoice("未听到完整话语，已结束语音。点击麦克风可重新开始。");
      };
      listenTimer=setTimeout(()=>{
        if(valid()) fail("长时间没有收到识别结果。");
      },45000);
      try{r.start();}catch{fail("无法开始语音识别，请检查麦克风权限。");}
    }
    function startVoice(handoff=false){
      if(disposed || leaving || document.hidden || running) return;
      stopSpeech();
      if(!(window.SpeechRecognition || window.webkitSpeechRecognition))
        return status("当前浏览器不支持连续语音识别，仍可打字。",true);
      if(!window.isSecureContext)
        return status("语音对话需要安全页面，请使用本机访问或 HTTPS。",true);
      if(!window.speechSynthesis || !window.SpeechSynthesisUtterance)
        return status("当前设备不支持语音回复，仍可打字。",true);
      silence=0;
      running=true;
      mode();
      status("说完自动发送，阿岚读完会接着听。点麦克风或说“结束语音”停止。");
      if(handoff){
        const fresh=Office.projects[b.code].messages.length-handoff.before;
        const turns=fresh>0 ? b.data.turns.slice(-fresh) : b.data.turns.slice(-1);
        queued.push(...turns.filter(t=>t.from==="阿岚"));
        pump();
      } else listen();
    }
    mic.onclick=()=>running ? endVoice() : startVoice();
    find(".lan-cancel").onclick=()=>endVoice();
    draft.oninput=()=>update(draft.value.replace(/\n/g," "));
    draft.onkeydown=e=>{
      if(e.key==="Enter" && !e.isComposing && e.keyCode!==229){
        e.preventDefault();
        if(!send.disabled)find("form").requestSubmit();
      }
    };
    find("form").onsubmit=e=>{
      e.preventDefault();
      if(!draft.value.trim()||!b.form.isConnected)return;
      endVoice();
      const wasStarted=Office.projects[b.code]?.started;
      b.form.requestSubmit();
      if (project && !wasStarted && Office.projects[b.code]?.started) return close();
      sync();
      draft.focus();
    };
    const suspend=()=>{if(document.hidden)endVoice();};
    function escapeInline(event) {
      if(event.defaultPrevented || event.key !== "Escape" || document.querySelector("dialog:modal")) return;
      event.preventDefault();
      close();
    }
    function destroy(routeChange=false){
      if(disposed)return;
      disposed=true;
      b.prompts.setHost(null);
      animation?.cancel();
      if(routeChange===true && transfer?.source===b) transfer.source=null;
      endVoice();
      document.removeEventListener("visibilitychange",suspend);
      window.removeEventListener("pagehide",destroy);
      targets.forEach(el=>el.setAttribute("aria-expanded","false"));
      document.removeEventListener("keydown",escapeInline);
      stopPortrait?.();
      if (!b.inlineHost) restorePortrait();
      dialog.close();
      dialog.remove();
      b.view=null;
    }
    function zoom(out){
      if (b.inlineHost) {
        animation=dialog.animate([{opacity:0,transform:"translateY(12px)"},{opacity:1,transform:"none"}],
          {direction:out?"reverse":"normal",duration:out?160:260,easing:"ease-out"});
        return;
      }
      if (fromComposer) {
        animation = animateChat(dialog, b.form.getBoundingClientRect(), out);
        return;
      }
      const from=b.panel.getBoundingClientRect(),to=dialog.getBoundingClientRect();
      const radius = " round 20px";
      const start = {
        opacity:.55,
        clipPath:"inset("+[from.top, to.width-from.right, to.height-from.bottom, from.left].map(v=>v+"px").join(" ")+radius+")",
        transform:"scale(.96)",
      };
      animation=dialog.animate([start,{opacity:1,clipPath:"inset(0px 0px 0px 0px round 0px)",transform:"scale(1)"}],{
        direction:out?"reverse":"normal",duration:out?250:410,easing:"cubic-bezier(.22,.78,.18,1)"
      });
    }
    function collapse() {
      destroy();
      if (fromComposer && b.input.hidden) {
        b.form.querySelector(".lan-inbox")?.focus({preventScroll:true});
      } else if (fromComposer && b.input.isConnected) {
        b.input.focus({preventScroll:true});
        b.input.setSelectionRange(draft.selectionStart, draft.selectionEnd);
      }
      leaving=false;
    }
    function close(){
      if(leaving||disposed || !dialog.open)return;
      leaving=true;
      endVoice();
      if(reduced.matches || !dialog.animate)return collapse();
      animation?.cancel();
      zoom(true);
      if (animation) animation.onfinish=collapse;
      else collapse();
    }
    fold.onclick=close;
    dialog.oncancel=e=>{e.preventDefault();close();};
    dialog.onclose=()=>{if(!disposed)destroy();};
    dialog.onclick=e=>{if(e.target===dialog)close();};
    document.addEventListener("visibilitychange",suspend);
    window.addEventListener("pagehide",destroy);
    function show(){
      if (!b.inlineHost) movePortrait();
      targets.forEach(el=>el.setAttribute("aria-expanded","true"));
      if (b.inlineHost) {
        restoreChatPane(b);
        b.inlineHost.append(dialog);
        dialog.show();
        document.addEventListener("keydown",escapeInline);
        if (matchMedia("(max-width:900px)").matches)
          b.inlineHost.scrollIntoView({block:"nearest"});
      } else {
        document.body.append(dialog);
        dialog.showModal();
      }
      if (b.setUnread && b.data.unread) {
        b.data.unread = 0;
        b.setUnread(0);
        save(b);
      }
      b.prompts.setHost(find(".lan-prompts"));
      render();options();status();sync();
      if (!b.inlineHost) stopPortrait=followConversation(find(".lan-portrait"),log,actor);
      if(!reduced.matches && dialog.animate)zoom(false);
      if(fromComposer || innerWidth>680)draft.focus({preventScroll:true});
      if(fromComposer)draft.setSelectionRange(b.input.selectionStart, b.input.selectionEnd);
    }
    show();
    return {sync,destroy,render,options,startVoice,close,isExpanded:()=>dialog.open,stop:()=>{if(running)endVoice();}};
  }
  return {bind,navigate};
})();
