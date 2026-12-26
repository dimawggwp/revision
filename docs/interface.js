function face(outcome) {
  const state = outcome === true ? "yes" : outcome === false ? "retry" : "calm";
  return `<span class="face ${state}"><img src="mask.svg" alt="">${state === "calm" ? "" : '<b aria-hidden="true">' + (outcome ? "✓" : "?") + "</b>"}</span>`;
}
function chapter() {
  const sheet = main.querySelector(".sheet");
  if (!sheet) return;
  const row = sheet.firstElementChild;
  const banner = document.createElement("section");
  banner.className = "banner";
  let ok;
  if (page === "course" && course.stage === "feedback") ok = course.rows[0].ok;
  if (page === "practice" && s.feedback) ok = s.attempts.at(-1).ok;
  const h = sheet.querySelector(
    ":scope > .heading h1,:scope > h1,:scope > .row:nth-child(2) h1,:scope > .row:nth-child(2) h2,:scope > h2",
  );
  banner.innerHTML =
    '<div class="byline"></div><div class="chapter"><div></div>' +
    face(ok) +
    "</div>";
  const head = banner.querySelector(".chapter div");
  banner.firstElementChild.append(row);
  if (h) {
    const parent = h.parentElement;
    head.append(h);
    if (parent.classList.contains("row")) {
      while (parent.firstChild) head.append(parent.firstChild);
      parent.remove();
    }
  }
  if (page === "course" && sheet.firstElementChild?.matches("small"))
    head.append(sheet.firstElementChild);
  if (ok !== undefined) {
    const k = document.createElement("strong");
    k.textContent = t(
      ok
        ? "Верно!|Дұрыс!|Correct!"
        : "Разберём ошибку|Қатені талдайық|Let’s review",
    );
    head.prepend(k);
  }
  sheet.before(banner);
}

// All movement is local. Navigation and form submission never wait for an effect.
const systemMotion = matchMedia("(prefers-reduced-motion: reduce)");
const canMove = () => !off && !systemMotion.matches;
const easeOut = "cubic-bezier(.18,.78,.2,1)";
function tween(node, frames, duration = 260, delay = 0) {
  if (!node?.animate || !canMove()) return;
  return node.animate(frames, {
    duration,
    delay,
    easing: easeOut,
    fill: "backwards",
  });
}
function quietUI() {
  if (!canMove()) {
    document.getAnimations?.().forEach((anim) => anim.cancel());
    document.querySelector(".float")?.removeAttribute("style");
  }
}
systemMotion.addEventListener?.("change", quietUI);

function toggleSetting(key, button) {
  let value;
  if (key === "motion") {
    off = !off;
    value = !off;
    save("rv.off", off);
    document.body.classList.toggle("off", off);
    quietUI();
  } else if (key === "sound") {
    value = sound = !sound;
    save("rv.sound", sound);
    if (!sound) silence();
  } else {
    value = effects = !effects;
    save("rv.fx", effects);
    if (effects) fx("win");
  }
  button.setAttribute("aria-checked", value);
  button.querySelector(".switch").classList.toggle("on", value);
}
function dialogEntrance() {
  dlg.querySelectorAll("button:has(.switch)").forEach((b) => {
    b.setAttribute("role", "switch");
    b.setAttribute(
      "aria-checked",
      b.querySelector(".switch").classList.contains("on"),
    );
    b.querySelector(".switch").setAttribute("aria-hidden", "true");
  });
  if (dlg.classList.contains("drawer"))
    stagger(dlg.querySelectorAll(".choice"));
}
function stagger(nodes) {
  Array.from(nodes)
    .slice(0, 8)
    .forEach((el, i) =>
      tween(
        el,
        [
          { opacity: 0, transform: "translateY(9px)" },
          { opacity: 1, transform: "none" },
        ],
        240,
        Math.min(i * 36, 170),
      ),
    );
}
function uiSnapshot() {
  return {
    screen: main.dataset.screen,
    question: main.querySelector("progress")?.value,
    fraction: main.querySelector("progress")?.position || 0,
    title: main.querySelector(".chapter")?.textContent,
  };
}
function animatePage(before) {
  const screen = page === "course" ? course.stage : page;
  const id = page + "/" + screen;
  main.dataset.screen = id;
  if (page === "home" || !canMove()) return;
  const changed = id !== before.screen;
  const meter = main.querySelector("progress");
  const newQuestion = meter && before.question !== meter.value;
  const heading = main.querySelector(".chapter");
  if (changed || heading?.textContent !== before.title) {
    tween(
      heading?.firstElementChild,
      [
        {
          opacity: 0.25,
          transform: "translateY(10px)",
          clipPath: "inset(0 0 50% 0)",
        },
        { opacity: 1, transform: "none", clipPath: "inset(0 0 0 0)" },
      ],
      330,
    );
    if (changed)
      tween(
        heading?.querySelector(".face.calm"),
        [
          { opacity: 0, transform: "rotate(-14deg) scale(.87)" },
          { opacity: 1, transform: "none" },
        ],
        380,
      );
  }
  if (meter && meter.position > 0) {
    // The native progress value always exposes the true position to assistive tech.
    const previous = changed ? 0 : Math.min(before.fraction, meter.position);
    const band = document.createElement("div");
    band.className = "meter";
    meter.before(band);
    band.append(meter);
    tween(
      meter,
      [
        { transform: "scaleX(" + previous / meter.position + ")" },
        { transform: "scaleX(1)" },
      ],
      370,
    );
  }
  if (changed || newQuestion) {
    tween(
      main.querySelector(".sheet"),
      [
        { opacity: 0.28, transform: "translateY(9px)" },
        { opacity: 1, transform: "none" },
      ],
      240,
    );
    stagger(
      main.querySelectorAll(
        ".sheet>.choice,.sheet>.doc,.sheet>.panel:not([open]),.sheet>.langs",
      ),
    );
  }
}
function unfold(el) {
  if (!el) return;
  tween(
    el,
    [
      {
        opacity: 0,
        clipPath: "inset(0 0 85% 0)",
        transform: "translateY(-5px)",
      },
      { opacity: 1, clipPath: "inset(0 0 0 0)", transform: "none" },
    ],
    320,
  );
}
function revealNotes() {
  const current = main.querySelector(".lesson");
  const trigger = current?.querySelector('[data-a="w:reveal"]');
  if (!trigger) return;
  const byKeyboard = trigger.matches(":focus-visible");
  deskStep++;
  const template = document.createElement("template");
  template.innerHTML = lesson(course);
  const nextStep = template.content.querySelector("article:last-of-type");
  if (!nextStep) {
    deskStep--;
    return;
  }
  const rest = document.createDocumentFragment();
  let node = nextStep;
  while (node) {
    const next = node.nextSibling;
    rest.append(node);
    node = next;
  }
  trigger.replaceWith(rest);
  const nextButton = current.querySelector(".action");
  unfold(nextStep);
  nextStep.setAttribute("tabindex", "-1");
  if (byKeyboard) nextStep.focus({ preventScroll: true });
  tween(
    nextButton,
    [
      { opacity: 0, translate: "0 6px" },
      { opacity: 1, translate: "0 0" },
    ],
    210,
    110,
  );
  requestAnimationFrame(() => {
    if (!nextStep.isConnected) return;
    const top = nextStep.getBoundingClientRect().top;
    const bottom = nextButton.getBoundingClientRect().bottom;
    if (bottom > innerHeight - 24)
      window.scrollBy({
        top: Math.max(0, Math.min(top - 24, bottom - innerHeight + 38)),
        behavior: canMove() ? "smooth" : "instant",
      });
  });
}
function moveStar(key) {
  const from = document.querySelector(".modeset [aria-pressed=true] i");
  const to = Array.from(document.querySelectorAll(".modeset button"))
    .find((b) => b.dataset.a === "w:method:" + key)
    ?.querySelector("i");
  if (!canMove() || !from || !to || from === to) return;
  const a = from.getBoundingClientRect(),
    b = to.getBoundingClientRect();
  tween(
    to.querySelector("svg"),
    [
      {
        transform: `translate(${a.x - b.x}px,${a.y - b.y}px) scale(1.3)`,
        opacity: 1,
      },
      {
        transform: `translate(${(a.x - b.x) * 0.45}px,${(a.y - b.y) * 0.45 - 16}px) rotate(105deg) scale(1.65)`,
        opacity: 1,
        offset: 0.54,
      },
      { transform: "rotate(180deg) scale(1.36)", opacity: 1 },
    ],
    420,
  );
}
let voiceButton, voiceOriginal;
function resetAudioControl() {
  if (voiceButton) {
    voiceButton.innerHTML = voiceOriginal;
    voiceButton.classList.remove("waiting", "speaking");
    voiceButton.removeAttribute("aria-pressed");
    voiceButton = null;
  }
}
function audioControl(button, state) {
  if (!button?.isConnected) return;
  if (!voiceButton) voiceOriginal = button.innerHTML;
  voiceButton = button;
  button.classList.remove("waiting", "speaking");
  button.classList.add(state);
  button.setAttribute("aria-pressed", "true");
  button.innerHTML =
    '<span class="levels" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' +
    t("Стоп|Тоқтату|Stop");
}
document.addEventListener(
  "toggle",
  (e) => {
    const d = e.target;
    if (d.tagName !== "DETAILS" || !d.open) return;
    stagger(d.querySelectorAll(":scope > button.choice"));
  },
  true,
);
document.addEventListener(
  "pointerdown",
  (e) => {
    const b = e.target.closest("button:not(:disabled),summary");
    if (!b || e.button !== 0 || !canMove()) return;
    const r = b.getBoundingClientRect();
    const x = e.clientX - r.left,
      y = e.clientY - r.top;
    b.style.setProperty("--touch-x", x + "px");
    b.style.setProperty("--touch-y", y + "px");
    tween(
      b,
      [
        { scale: "1" },
        { scale: r.width > 300 ? ".985" : ".945", offset: 0.29 },
        { scale: "1" },
      ],
      245,
    );
  },
  true,
);
document.addEventListener("pointerover", (e) => {
  const b = e.target.closest(".action,.account,.soft");
  if (!b || e.pointerType !== "mouse" || b.contains(e.relatedTarget)) return;
  const r = b.getBoundingClientRect();
  b.style.setProperty("--touch-x", e.clientX - r.left + "px");
  b.style.setProperty("--touch-y", e.clientY - r.top + "px");
});
document.addEventListener("input", (e) => {
  if (e.target.id === "grade")
    tween(
      document.querySelector("#goal"),
      [{ scale: 1.32 }, { scale: 1 }],
      240,
    );
});
document.addEventListener("dragenter", (e) =>
  e.target.closest(".drop")?.classList.add("dragging"),
);
document.addEventListener("dragleave", (e) => {
  const zone = e.target.closest(".drop");
  if (zone && !zone.contains(e.relatedTarget))
    zone.classList.remove("dragging");
});
document.addEventListener("drop", () =>
  document.querySelector(".dragging")?.classList.remove("dragging"),
);
