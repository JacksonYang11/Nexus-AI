import { secretary, windowTeam, deskActors, reduced } from "./ui.js";
import { secretaryGreeting } from "./portraits.js";
import { createGuide } from "./guide.js";
import { EmployeeDesk } from "./secretary-desk.js";

// Adapt the studio's one-card album to the payroll team.
export function bindAlbum(defaultRoutes) {
  let routes = defaultRoutes;
  const controller = new AbortController();
  const $ = (id) => document.getElementById(id);
  const dialog = $("badges"),
    stage = $("albumStage"),
    pass = $("pass"),
    face = $("badgeFace");
  const roles = [...windowTeam(), secretary];
  const bios = [
    [
      "Data Intake",
      "我会对照花名册，逐人核对考勤。遇到姓名不清或对不上人的记录，我会标出原图和行号。",
    ],
    [
      "Pay Rules",
      "我把工资标准、假期折算和补贴写进计薪规则。有不明确的条款，我会请阿岚跟您确认。",
    ],
    [
      "Calculation",
      "我按岗位逐人核算工资，区分当期支付和延付，核对驻场人员有没有漏算。",
    ],
    [
      "Audit",
      "我核对休假扣减、同岗分摊和跨期餐费，逐笔检查差额，再交付结果。",
    ],
  ];
  bios.push([
    "Coordinator",
    "您告诉我先算哪家公司的工资，我来安排。需要您决定时，我会把差异和依据一起报给您。",
  ]);
  const pad = (n) => String(n).padStart(2, "0");
  const arc = $("albumArc");
  const lights = roles.map((_, i) => {
    const dot = document.createElementNS(arc.namespaceURI, "circle");
    const t =
      i < roles.length / 2
        ? 0.08 + i * 0.14
        : 0.92 - (roles.length - 1 - i) * 0.14;
    const point = arc.getPointAtLength(t * arc.getTotalLength());
    dot.setAttribute("cx", point.x);
    dot.setAttribute("cy", point.y);
    $("arcLights").append(dot);
    return dot;
  });
  let index = 0,
    borrowed,
    drag,
    transition,
    blockClick = false;

  function release() {
    if (!borrowed) return;
    const { a, marker, saved } = borrowed;
    Object.assign(a, saved);
    a.el.classList.remove("desk-ready");
    a.img.src = EmployeeDesk.src(a.id, a.state());
    a.fallbackPose = a.state();
    if (marker.isConnected) marker.replaceWith(a.el);
    else a.el.remove();
    borrowed = null;
  }
  // EmployeeDesk owns one canvas per employee. Move it back before changing roles.
  function portrait(i) {
    release();
    const [id, name] = roles[i];
    const a =
      deskActors.get(i) ||
      EmployeeDesk.make(id, { name, state: "talk" }, false);
    const marker = document.createComment("工牌");
    if (a.el.isConnected) a.el.replaceWith(marker);
    borrowed = {
      a,
      marker,
      saved: {
        chat: a.chat, near: a.near, parked: a.parked, hover: a.hover,
        from: a.from, to: a.to, progress: a.progress, began: a.began,
        waveAge: a.waveAge, press: a.press,
      },
    };
    Object.assign(a, {
      chat: true,
      near: false,
      parked: false,
      from: "talk",
      to: "talk",
      progress: 1,
      waveAge: 0,
      press: 0,
      hover: false,
    });
    a.img.src = id === 0 ? secretaryGreeting : EmployeeDesk.src(id, "talk");
    a.fallbackPose = "talk";
    a.el.classList.remove("desk-ready");
    face.append(a.el);
  }
  function populate(i) {
    index = (i + roles.length) % roles.length;
    const [, name, role, tone] = roles[index];
    const [dept, bio] = bios[index];
    portrait(index);
    dialog.style.setProperty("--tone", tone);
    $("archText").textContent = "PAYROLL   ·   " + dept.toUpperCase();
    $("badgeName").textContent = name;
    $("badgeRole").textContent = role;
    $("badgeID").textContent = "AO–" + pad(index === 4 ? 0 : index + 1);
    $("badgeBio").textContent = bio;
    $("enterDesk").setAttribute("aria-label", "进入" + name + "的工位");
    $("albumcount").textContent = pad(index + 1) + " / " + pad(roles.length);
    lights.forEach((dot, n) => {
      dot.classList.toggle("active", n === index);
      dot.setAttribute("r", n === index ? 4 : 2.5);
    });
  }
  function reveal() {
    if (reduced.matches) return;
    [
      $("badgeName").parentNode,
      $("badgeBio"),
      ...$("badgeTools").children,
    ].forEach((el, i) => {
      el.animate(
        [
          { opacity: 0, translate: "0 9px" },
          { opacity: 1, translate: "none" },
        ],
        {
          duration: 370,
          delay: 60 + i * 75,
          easing: "ease-out",
          fill: "backwards",
        },
      );
    });
  }
  const pose = (x) => {
    const t = x / pass.offsetWidth;
    return (
      "translate(" +
      x +
      "px," +
      Math.min(2, t * t) * pass.offsetWidth * 0.16 +
      "px) rotate(" +
      Math.max(-23, Math.min(23, t * 14)) +
      "deg)"
    );
  };
  function play(frames, duration, easing, done) {
    if (reduced.matches) {
      done?.();
      return;
    }
    transition = pass.animate(frames, { duration, easing });
    transition.onfinish = () => {
      transition = null;
      done?.();
    };
  }
  function slide(direction, x = 0) {
    if (transition || drag) return;
    const distance = Math.max(pass.offsetWidth * 1.4, Math.abs(x) + 80),
      end = -direction * distance;
    const from = pose(x);
    pass.style.transform = "";
    play(
      [
        { transform: from, opacity: 1 },
        { transform: pose(end), opacity: 0 },
      ],
      x ? 185 : 245,
      "cubic-bezier(.4,0,.82,.64)",
      () => {
        populate(index + direction);
        play(
          [
            { transform: pose(-end), opacity: 0 },
            { transform: pose(0), opacity: 1 },
          ],
          385,
          "cubic-bezier(.17,.81,.2,1)",
        );
        reveal();
      },
    );
  }
  stage.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0 || transition || drag) return;
    blockClick = false;
    drag = { id: e.pointerId, start: e.clientX, time: e.timeStamp, x: 0 };
  };
  stage.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.start;
    if (!blockClick && Math.abs(dx) < 5) return;
    if (!blockClick) {
      blockClick = true;
      stage.setPointerCapture(e.pointerId);
    }
    drag.x = dx;
    pass.style.transform = pose(dx);
  };
  function finish(e) {
    // Touch input implicitly captures the original child before capture moves to the stage.
    if (e.type === "lostpointercapture" && e.target !== stage) return;
    if (!drag || drag.id !== e.pointerId) return;
    const { time, x } = drag;
    drag = null;
    if (!blockClick) return;
    const distance = Math.abs(x);
    if (
      e.type === "pointerup" &&
      (distance > pass.offsetWidth * 0.22 ||
        (distance > 28 && distance / (e.timeStamp - time) > 0.48))
    ) {
      slide(-Math.sign(x), x);
    } else {
      pass.style.transform = "";
      play(
        [{ transform: pose(x) }, { transform: pose(0) }],
        320,
        "cubic-bezier(.18,.9,.25,1.14)",
      );
    }
  }
  stage.onpointerup =
    stage.onpointercancel =
    stage.onlostpointercapture =
      finish;
  // A pointer can leave the stage vertically before it has moved far enough to capture.
  stage.onpointerleave = (e) => {
    if (drag && !blockClick && drag.id === e.pointerId) drag = null;
  };
  $("previous").onclick = () => slide(-1);
  $("next").onclick = () => slide(1);
  let scrollX = 0,
    scrollEnd = 0,
    wheeled = false;
  stage.addEventListener(
    "wheel",
    (e) => {
      if (e.ctrlKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      clearTimeout(scrollEnd);
      scrollEnd = setTimeout(() => {
        scrollX = 0;
        wheeled = false;
      }, 160);
      if (transition || drag || wheeled) return;
      scrollX += e.deltaX;
      if (Math.abs(scrollX) > 34) {
        wheeled = true;
        slide(Math.sign(scrollX));
      }
    },
    { passive: false, signal: controller.signal },
  );
  const guide = $("guideSlot");
  function selectGuide(open) {
    dialog.toggleAttribute("data-guide", open);
    $("badgeCards").setAttribute("aria-pressed", String(!open));
    $("badgeGuide").setAttribute("aria-pressed", String(open));
    guide.hidden = !open;
    if (borrowed) borrowed.a.parked = open;
    if (open && !guide.firstChild) guide.append(createGuide(close, routes));
    else if (open) guide.firstChild.focus();
    dialog.scrollTop = 0;
  }
  $("badgeGuide").onclick = () => {
    // Do not leave an outgoing card measuring its width while the canvas is hidden.
    stopMotion();
    selectGuide(true);
  };
  $("badgeCards").onclick = () => {
    if (guide.hidden) return;
    selectGuide(false);
    reveal();
  };
  dialog.onkeydown = (e) => {
    if (!guide.hidden) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      slide(e.key === "ArrowRight" ? 1 : -1);
    }
  };

  function open(i, navigation = defaultRoutes) {
    if (dialog.open) return;
    routes = navigation;
    window.dispatchEvent(new Event("office:endIntro"));
    $("exitAlbum").textContent =
      ({ flow: "返回流转", desk: "返回工位", board: "返回工作台", home: "返回事务所" })[routes.page] || "返回上页";
    deskActors.forEach((a) => (a.parked = true));
    dialog.showModal();
    dialog.scrollTop = 0;
    populate(i);
    if (!reduced.matches)
      pass.animate(
        [
          { opacity: 0, transform: "translateY(30px) scale(.95)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 390, easing: "ease-out" },
      );
    reveal();
  }
  function stopMotion() {
    if (transition) {
      transition.onfinish = null;
      transition.cancel();
      transition = null;
    }
    drag = null;
    blockClick = false;
    pass.style.transform = "";
    clearTimeout(scrollEnd);
    scrollX = 0;
    wheeled = false;
    pass
      .getAnimations({ subtree: true })
      .forEach((animation) => animation.cancel());
  }
  function close() {
    stopMotion();
    release();
    selectGuide(false);
    guide.replaceChildren();
    dialog.close();
    deskActors.forEach((a) => (a.parked = false));
  }
  $("exitAlbum").onclick = $("albumBrand").onclick = close;
  dialog.oncancel = (e) => {
    e.preventDefault();
    close();
  };
  pass.onclick = (e) => {
    if (transition || drag || (e.detail && blockClick)) return;
    close();
    routes.enter(index);
  };
  return {
    open,
    destroy() {
      if (dialog.open) close();
      controller.abort();
      $("arcLights").replaceChildren();
    },
  };
}
