// Interface illustrations share one ink and highlight palette.
const lineArt = {
  folder:
    '<path d="M2 6q0-2 2-2h6l2 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2Z M3 10h18"/>',
  history: '<path d="M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v6l4 2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 7 0 0 1 16 0"/>',
  tune: '<path d="M3 7h4m5 0h9M3 17h10m5 0h3"/><circle cx="9" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>',
  play: '<path d="M8 4v16l12-8Z" fill="currentColor"/>',
  check: '<path d="m4 13 5 5L20 6" stroke-width="3"/>',
  skip: '<path d="M2 12h19m-8-8 8 8-8 8" stroke-width="2.5"/>',
  mark: '<path d="m10 0 3.3 9.3L23 10l-9.3 3.3L13 24 9.7 14.5 0 14l9.2-3.8Z" fill="currentColor" stroke="none"/>',
  go: '<path d="M3 21 21 3M3 3h18v18" stroke-width="1.7" stroke-linecap="butt" stroke-linejoin="miter"/>',
};
function pen(k, n = 20) {
  return `<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round">${lineArt[k]}</svg>`;
}
function masthead() {
  return `<header><div class="mast">${btn("home", '<img src="mask.svg" alt="">Revision', "logo")}
 <nav>${btn("home", t(home), page === "home" ? "here" : "")}${apiBase ? btn("w:library", t("Материалы|Материалдар|Materials"), page === "upload" ? "here" : "") : ""}${btn(apiBase ? "w:past" : "history", t("История|Тарих|History"), "")}${typeof pairsHTML === "function" ? btn("pair:home", t(pairLabel) + '<span class="pendingNum"></span>', page === "pairs" ? "here" : "") : ""}</nav>
 <div class="tools">${languages()}<button data-a="settings" aria-label="${t(settings)}">${pen("tune", 22)}</button>${accountButton()}<button class="burger" data-a="menu" aria-label="${t(menu)}">${ic("menu")}</button></div></div></header>`;
}
function studioHome() {
  const pending = pendingCourse(),
    due = dueCards(),
    cards = allCards();
  const descriptions = [
    !apiBase
      ? "Тройные интегралы · Демо|Үш еселі интегралдар · Демо|Triple integrals · Demo"
      : "5 вопросов по вашим материалам|Материалдардан 5 сұрақ|Five questions on your notes",
    "Диагностика, практика и пробник|Диагностика, практика және сынақ|Diagnostic, practice and mock exam",
  ];
  const methodsText = {
    recall:
      "Сначала ответьте по памяти. Затем сверьтесь с вариантами.|Алдымен еске түсіріңіз. Содан кейін жауаптарды ашыңыз.|Try from memory before looking at the choices.",
    teach:
      "Опишите идею своими словами и сравните с разбором.|Ойды өз сөзіңізбен түсіндіріп, талдаумен салыстырыңыз.|Explain the idea in your own words and compare.",
    mix: "Меняйте темы и подбирайте способ решения.|Шешім жолын табу үшін тақырыптарды ауыстырыңыз.|Switch topics and pick the right strategy each time.",
  };
  const last = pending || s;
  const timeToStudy = last || cards.length;
  const trail = last
    ? btn(
        pending ? "w:open:" + pending.id : "resume",
        "<span><small>" +
          t(resume) +
          "</small><strong>" +
          esc(pending?.title || t(labels[s.mode])) +
          "</strong></span>" +
          pen("skip"),
        "carry",
      )
    : "";
  return `<div class="page">
 ${timeToStudy ? `<aside>${trail}${cards.length ? btn("w:repeat", "<span><small>" + t("Повторение|Қайталау|Review") + "</small><strong>" + (due.length ? t("Карточек на сегодня|Бүгінгі карталар|Cards due today") + " · " + due.length : t("Следующий подход|Келесі кезең|Next round") + " · " + when(cards[0].due)) + "</strong></span>" + pen("history", 25), "carry") : ""}</aside>` : ""}
 <section class="cover"><div class="lead">
 <h1>${t("С чего <br>начнём?|Неден <br>бастаймыз?|Where to <br>start?")}</h1>
 <div class="routes">${labels.map((label, i) => btn("new" + i, '<span class="number">0' + (i + 1) + '</span><span class="routeText"><strong>' + t(label) + "</strong><small>" + t(descriptions[i]) + "</small></span>" + pen("go", 32), "route")).join("")}${typeof pairsHTML === "function" ? pairRoute() : ""}</div>
 </div><div class="scene"><div class="float"><img class="heroMask" src="mask.svg" alt="${t("Маска Revision|Revision маскасы|Revision mask")}"></div></div>
 </section>
 <section class="methods"><div class="methodline">
 <h2>${t("Метод <br>подготовки|Дайындық <br>әдісі|Study <br>method")}</h2>
 <div class="modeset">${Object.entries(methods)
   .map(
     ([k, m]) =>
       `<button data-a="w:method:${k}" aria-pressed="${method === k}"><i>${pen("mark", 22)}</i><span><strong>${t(m[0])}</strong><small>${t(methodsText[k])}</small></span></button>`,
   )
   .join("")}</div>
 </div></section></div>`;
}
function studioFoot() {
  return `<footer>${btn("menu", ic("menu", 18) + t(menu), "bottom")}${btn("history", t("История демо|Демо тарихы|Demo history"), "bottom")}<small>${me ? me.plan.toUpperCase() + " · " + me.files.length + " / " + me.cap + " " + t("файлов|файл|files") : t("Гостевой режим|Қонақ режимі|Guest mode")}</small></footer>`;
}

function switchIcon(value) {
  return `<span class="switch ${value ? "on" : ""}" role="img" aria-label="${value ? t("Включено|Қосулы|On") : t("Выключено|Өшірулі|Off")}"></span>`;
}

document.querySelector("main").addEventListener("pointermove", (e) => {
  if (
    e.pointerType !== "mouse" ||
    off ||
    matchMedia("(prefers-reduced-motion:reduce)").matches
  )
    return;
  const art = e.currentTarget.querySelector(".float");
  if (!art) return;
  art.style.setProperty("--dx", (e.clientX / innerWidth - 0.5) * 18 + "px");
  art.style.setProperty("--dy", (e.clientY / innerHeight - 0.5) * 12 + "px");
});
