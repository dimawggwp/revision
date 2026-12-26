const main = document.querySelector("main"),
  dlg = document.querySelector("dialog");
const read = (key, def) => {
  try {
    return JSON.parse(localStorage.getItem(projectPath + key)) ?? def;
  } catch {
    return def;
  }
};
const save = (key, value) => {
  try {
    localStorage.setItem(projectPath + key, JSON.stringify(value));
  } catch {
    console.warn("Storage unavailable");
  }
};
let s = read("rv.session", null),
  hist = read("rv.history", []),
  l = read("rv.language", 0),
  off = read("rv.off", false),
  sound = read("rv.sound", false),
  page = "home",
  timer,
  version = 0;
const t = (str) => str.split("|")[l] || str.split("|")[0],
  esc = (v) =>
    String(v)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
const math = (x, displayMode = false) =>
  katex.renderToString(x, { displayMode, throwOnError: false });
const icons = {
  menu: '<path d="M3 5h18M3 12h18M3 19h18"/>',
  arrow: '<path d="M3 12h17m-7-7 7 7-7 7"/>',
  back: '<path d="M21 12H4m7-7-7 7 7 7"/>',
  settings:
    '<path d="m10 2 4 0 .8 2.6 2 .9 2.5-1.2 2.2 3.6-2 2.1v4l2 2.1-2.2 3.6-2.5-1.2-2 .9L14 22h-4l-.8-2.6-2-.9-2.5 1.2-2.2-3.6 2-2.1v-4l-2-2.1 2.2-3.6 2.5 1.2 2-.9Z"/><circle cx="12" cy="12" r="3.4"/>',
  upload: '<path d="M12 16V2M5 9l7-7 7 7M3 15v6h18v-6"/>',
};
const ic = (key, n = 22) =>
  `<svg width="${n}" height="${n}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="${n >= 32 ? 1.4 : 2.3}" fill="none" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${icons[key]}</svg>`;
const btn = (a, label, c = "soft") =>
    `<button class="${c}" data-a="${a}">${label}</button>`,
  act = (a, label) => btn(a, t(label) + ic("arrow"), "action");
const labels = [
    "Быстрое повторение|Жылдам қайталау|Quick review",
    "Подготовка к экзамену|Емтиханға дайындық|Exam prep",
  ],
  grades = ["C−", "C", "B−", "B", "A−", "A"];
const menu = "Меню|Мәзір|Menu",
  settings = "Настройки|Баптаулар|Settings",
  home = "Главная|Басты бет|Home",
  historyLabel = "История занятий|Сабақ тарихы|Study history",
  next = "Дальше|Келесі|Next",
  resume = "Продолжить занятие|Сабақты жалғастыру|Resume session";
const languages = () =>
  `<select class="lang" aria-label="Язык / Тіл / Language" onchange="changeLang(+this.value)">${["RU", "ҚАЗ", "EN"].map((a, i) => `<option value="${i}" ${i === l ? "selected" : ""}>${a}</option>`).join("")}</select>`;
function changeLang(i) {
  l = i;
  save("rv.language", l);
  render();
}
function go(p) {
  page = p;
  if (s && p !== "home" && p !== "pairs") {
    s.page = p;
    save("rv.session", s);
  }
  render();
  scrollTo(0, 0);
}
function popup(title, body, drawer = false) {
  dlg.className = drawer ? "drawer" : "";
  dlg.innerHTML = `<div class="row"><h2>${t(title)}</h2>${btn("close", "✕")}</div>${body}`;
  dlg.showModal();
  dialogEntrance();
}
dlg.onclose = () => {
  if (!dlg.open) dlg.replaceChildren();
};
dlg.onclick = (e) => {
  if (e.target === dlg) dlg.close();
};
function render() {
  const before = uiSnapshot();
  silence();
  clearInterval(timer);
  version++;
  dlg.close();
  window.speechSynthesis?.cancel();
  document.documentElement.lang = ["ru", "kk", "en"][l];
  document.body.className = page + (off ? " off" : "");
  if (page === "quote") {
    main.innerHTML =
      "<h1>" +
      t(
        "Большую задачу начни с маленького шага.|Күрделі есептер бір қадамнан басталады.|One step at a time solves a hard problem.",
      ) +
      "</h1>" +
      btn("finish", t("Пропустить|Өткізу|Skip"), "");
    timer = setTimeout(finish, 9000);
    return;
  }
  if (page === "pairs") {
    main.innerHTML = masthead() + pairsHTML() + studioFoot();
    initPairs();
    return;
  }
  let start = page === "home";
  main.innerHTML =
    masthead() +
    (start
      ? studioHome()
      : `<section class="sheet ${["practice", "mock", "review"].includes(page) ? "wide" : ""}"><div class="row">${btn("back", ic("back") + t("Назад|Артқа|Back"), "")}<span class="tag">${page === "course" ? t(labels[course.mode]) : t(labels[s.mode])}</span></div>${screens[page]()}</section>`) +
    studioFoot();
  if (!start) chapter();
  animatePage(before);
  if (page === "mock") clock();
  if (page === "course") afterCourse();
  if (page === "practice" && s.feedback && sound) speak();
}
function begin(mode) {
  s = {
    mode,
    method,
    grade: 2,
    date: "",
    format: 0,
    files: [],
    answers: [],
    q: 0,
    attempts: [],
    mock: [],
    draft: "",
    hint: false,
  };
  go("setup");
}
const today = () =>
  new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
function setup() {
  const preset = s.method || "recall";
  const stage = t("План занятия|Сабақ жоспары|Session setup");
  return `<div class="heading"><h1>${stage}</h1></div>
 <label>${t("Язык занятия|Сабақ тілі|Study language")}</label>
 <div class="langs">${["Русский", "Қазақша", "English"].map((a, i) => btn("lang" + i, a, "soft " + (i === l ? "selected" : ""))).join("")}</div>
 <label for="way">${t("Метод|Әдіс|Method")}</label>
 <div class="way"><div><select id="way" onchange="s.method=method=this.value;save('rv.method',method);save('rv.session',s);render()">${Object.entries(
   methods,
 )
   .map(
     ([key, v]) =>
       `<option value="${key}" ${key === preset ? "selected" : ""}>${t(v[0])}</option>`,
   )
   .join("")}</select><small>${t(methods[preset][1])}</small></div></div>
 ${
   s.mode
     ? `<label for="grade">${t("Целевая оценка|Мақсатты баға|Target grade")} <b id="goal">${grades[s.grade]}</b></label>
 <input id="grade" type="range" min="0" max="5" value="${s.grade}" oninput="s.grade=+this.value;document.getElementById('goal').textContent=grades[s.grade];save('rv.session',s)">
 <div class="row">${grades.map((g) => "<b>" + g + "</b>").join("")}</div>
 <div class="plan-fields"><div><label for="date">${t("Дата экзамена|Емтихан күні|Exam date")}</label><input type="date" id="date" min="${today()}" value="${s.date}" onchange="s.date=this.value;save('rv.session',s)"></div><div><label for="format">${t("Формат пробника|Сынақ түрі|Mock exam format")}</label><select id="format" onchange="s.format=+this.value;save('rv.session',s)"><option>${t("Короткий ответ|Қысқа жауап|Short answer")}</option><option ${s.format ? "selected" : ""}>${t("Выбор варианта|Таңдау|Multiple choice")}</option></select></div></div>`
     : "<p>" +
       t(
         "Загрузите конспект или выберите материал из библиотеки.|Конспект жүктеңіз немесе кітапханадан таңдаңыз.|Upload notes or pick something from your library.",
       ) +
       "</p>"
 }
 <div class="advance">${act("upload", "К материалам|Материалдарға өту|Materials")}</div>`;
}
const qs = [
  [
    "Что даёт интеграл единицы по телу E?|E денесі бойынша бірліктің интегралы нені береді?|What does integrating 1 over E give?",
    ["Площадь|Аудан|Area", "Объём|Көлем|Volume", "Периметр|Периметр|Perimeter"],
    1,
    "∭ 1 dV",
  ],
  [
    "Какая переменная внутренняя?|Ішкі айнымалы қайсы?|Which variable is innermost?",
    ["x", "y", "z"],
    2,
    "dz dy dx",
  ],
  [
    "Найдите верхний предел по z при x, y, z ≥ 0.|x, y, z ≥ 0 болса, z жоғарғы шегін табыңыз.|Find the upper bound for z with x, y, z ≥ 0.",
    ["3 − x − y", "3 − x", "3"],
    0,
    "x + y + z ≤ 3",
  ],
  [
    "Какое сечение получается при z = 0 в первом октанте?|Бірінші октантта z = 0 қимасы қандай?|Which shape is the section at z = 0 in the first octant?",
    [
      "Круг|Дөңгелек|Disk",
      "Квадрат|Шаршы|Square",
      "Треугольник|Үшбұрыш|Triangle",
    ],
    2,
    "x + y + z ≤ 2",
  ],
  [
    "Чему равен внутренний интеграл?|Ішкі интеграл неге тең?|Evaluate the inner integral.",
    ["1", "2", "4"],
    1,
    "∫₀² 1 dz",
  ],
];
const topics = [
  "Объём|Көлем|Volume",
  "Порядок|Реті|Order",
  "Пределы z|z шектері|Bounds of z",
  "Проекция|Проекция|Projection",
  "Вычисление|Есептеу|Evaluation",
];
function diag() {
  let [q, opts, correct, eq] = qs[s.answers.length];
  return `<h2>${t("Диагностика|Диагностика|Diagnostic")} · ${s.answers.length + 1}/5</h2><progress value="${s.answers.length}" max="5"></progress><h1>${t(q)}</h1><h2>${eq}</h2>${opts.map((a, i) => btn("ans" + i, t(a), "choice")).join("")}`;
}
const weak = () => topics.filter((_, i) => s.answers[i] !== qs[i][2]);
const days = () =>
  Math.max(
    1,
    Math.round((Date.parse(s.date) - Date.parse(today())) / 86400000) || 3,
  );
function plan() {
  return `<h1>${t("План подготовки|Дайындық жоспары|Study plan")} · ${grades[s.grade]}</h1><h2>${t("Диагностика|Диагностика|Diagnostic")} · ${5 - weak().length}/5</h2>${qs.map(([q, opts, c], i) => "<p>" + (s.answers[i] === c ? "✓ " : "↻ ") + t(topics[i]) + " · " + (s.answers[i] !== c ? esc(t(opts[s.answers[i]])) + " → " : "") + t(opts[c]) + "</p>").join("")}<div class="panel">${t("Сегодня — теория и практика|Бүгін — теория және практика|Today — theory and practice")} · ${(weak().length ? weak() : topics).map(t).join(", ")}<br>${t("День |Күн |Day ") + Math.ceil(days() / 2)} — ${t("повторить ошибки|қателерді қайталау|review errors")}<br>${t("День |Күн |Day ") + days()} — ${t("пробник|сынақ|mock exam")}</div>${act("review", "Изучить теорию|Теорияны оқу|Study theory")}`;
}
function graph(a, show = true) {
  return `<svg viewBox="0 0 340 260" class="graph" role="img" aria-label="${t("Тетраэдр в первом октанте|Бірінші октанттағы тетраэдр|First octant tetrahedron")}">
<g stroke="#1a1816" stroke-width="2" fill="none"><path d="M119 162 119 15m-5 9 5-9 5 9M119 162 320 185l-10-6m10 6-10 4M119 162 19 242l13-4m-13 4 5-12"/>
<path d="M119 44 42 224 282 181Z" fill="#f94331" fill-opacity=".42" stroke="#291c19"/>
<path d="M119 162 42 224 282 181Z" fill="#e32f1e" fill-opacity=".26" stroke="#291c19"/>
<path stroke-dasharray="5 4" d="M119 162V44"/></g>
${show ? '<path d="M153 184V121m-7 11 7-11 7 11" fill="none" stroke="#bb1100" stroke-width="4"/><circle cx="153" cy="184" r="4" fill="#bb1100"/><text x="165" y="155" fill="#a50e00">dz</text>' : ""}
<g font-family="M, sans-serif" font-size="16" font-weight="800"><text x="132" y="19">z</text><text x="315" y="207">y</text><text x="8" y="224">x</text><text x="97" y="48">${a}</text><text x="279" y="168">${a}</text><text x="47" y="243">${a}</text><text x="99" y="159">0</text></g></svg>`;
}
const title = "Тройной интеграл|Үш еселі интеграл|Triple integral";
function region(a) {
  return math("x,y,z \\ge 0,\\quad x+y+z\\le " + a, true);
}
function integral(a) {
  return math(
    `\\int_0^{${a}}\\!\\int_0^{${a}-x}\\!\\int_0^{${a}-x-y} 1\\,dz\\,dy\\,dx`,
    true,
  );
}
function explain(a) {
  return `<p>${t("Зафиксируйте x и y. По стрелке поднимаемся от основания z = 0 до наклонной грани.|x пен y мәндерін бекітіңіз. Көрсеткі бойымен z = 0 табанынан көлбеу жаққа көтеріліңіз.|Fix x and y. Follow the arrow from z = 0 up to the sloping face.")}</p>${math("0 \\le z \\le " + a + "-x-y", true)}${integral(a)}<p>${t("После интегрирования по z остаётся высота. Интеграл по y даёт площадь сечения.|z бойынша интегралдан соң биіктік қалады. y бойынша интеграл қима ауданын береді.|Integrating over z gives the height. Integrating over y gives the cross-sectional area.")}</p>${math("\\int_0^{" + a + "}\\frac{(" + a + "-x)^2}{2}dx=\\frac{" + a + "^3}{6}=" + fraction(a), true)}`;
}
function review() {
  return `<h1>${t(title)}</h1><div class="grid"><div>${graph(2)}${region(2)}</div><div><h2>${t("Вспомните, как найти объём|Көлемді қалай табамыз?|Recall how to find the volume")}</h2>${s.reveal ? '<div class="step">' + explain(2) + "</div>" + act("practice", "К практике|Практикаға өту|Practice") : act("reveal", "Показать решение|Шешімін көрсету|Reveal solution")}</div></div>`;
}
function fraction(a) {
  let n = a ** 3,
    d = 6;
  for (let i of [2, 3])
    if (n % i === 0) {
      n /= i;
      d /= i;
    }
  return d === 1 ? String(n) : n + "/" + d;
}
const number = () =>
  page === "mock"
    ? 5 + s.mock.length + (s.grade >= 4 ? 2 : 0)
    : [3, 4][s.attempts.length - (s.feedback ? 1 : 0)];
function task() {
  const mock = page === "mock",
    a = number(),
    idx = mock ? s.mock.length : s.attempts.length - (s.feedback ? 1 : 0),
    r = s.attempts.at(-1);
  return `<div class="row"><h2>${t(mock ? "Пробник|Сынақ|Mock exam" : "Практика|Практика|Practice")} · ${idx + 1}/2</h2>${mock ? '<b id="clock"></b>' : ""}</div><progress max="2" value="${idx}"></progress><div class="grid"><div>${graph(a, !mock)}${region(a)}</div><div><h1>${t("Найдите объём тела|Дененің көлемін табыңыз|Find the volume")}</h1>${
    s.feedback
      ? `<div id="feedback" class="panel ${r.ok ? "good" : "bad"}"><b>${t(r.ok ? "Верно!|Дұрыс!|Correct!" : "Проверим решение|Шешімді тексерейік|Check the solution")} · ${esc(r.value)}</b>${!r.ok ? "<p>" + reason(r) + "</p>" : ""}${explain(a)}</div>${act("continue", idx ? (s.mode ? "К пробнику|Сынаққа өту|Mock exam" : "Итог|Қорытынды|Results") : "Следующая задача|Келесі есеп|Next problem")}`
      : `<p>${t("Вычислите|Есептеңіз|Evaluate")} ${math("\\iiint_E 1\\,dV")}</p>${
          mock && s.format
            ? [a * a, fraction(a), a ** 3]
                .sort((x, y) => parseFloat(x) - parseFloat(y))
                .map((v) => btn("choice" + v, v, "choice"))
                .join("")
            : `<form onsubmit="event.preventDefault();submitAnswer()"><label for="value">${t("Ответ числом или дробью|Сан немесе бөлшек|Number or fraction")}</label><input id="value" autocomplete="off" required maxlength="50" value="${esc(s.draft)}" oninput="s.draft=this.value;save('rv.session',s);this.setCustomValidity('')"><button class="action">${t(mock ? "Сдать ответ|Жауап беру|Submit" : "Проверить|Тексеру|Check")}</button></form>`
        }${!mock && !idx ? (s.hint ? '<div class="panel">' + t("Выразите z из уравнения плоскости. Порядок интегрирования показан ниже.|Жазықтық теңдеуінен z табыңыз. Интегралдау реті төменде.|Solve for z on the plane. Use this order of integration.") + integral(a) + "</div>" : btn("hint", t("Подсказка|Көмек|Hint"))) : ""}`
  }</div></div>`;
}
function reason(r) {
  return t(
    !r.value
      ? "Время вышло.|Уақыт аяқталды.|Time ran out."
      : +r.value === r.a ** 3
        ? "Это объём куба. Плоскость отсекает тетраэдр, занимающий одну шестую куба.|Бұл куб көлемі. Тетраэдр оның алтыдан бірін алады.|That is the cube volume. The tetrahedron occupies one sixth of it."
        : +r.value === (r.a * r.a) / 2
          ? "Это площадь основания. Для объёма умножьте её на треть высоты.|Бұл табан ауданы. Оны биіктіктің үштен біріне көбейтіңіз.|That is the base area. Multiply it by one third of the height."
          : "Ответ отличается от объёма. Сверьте верхний предел по z и вычисления ниже.|Жауап көлемге сәйкес келмейді. z жоғарғы шегін және есептеуді тексеріңіз.|The volume differs. Check the upper z bound and arithmetic below.",
  );
}
function submitAnswer(value = document.querySelector("#value").value.trim()) {
  let mock = page === "mock",
    a = number();
  if (mock && Date.now() >= s.end) return clock();
  let [n, d = 1] = value.replace(",", ".").split("/").map(Number);
  if (!/^\d+(?:[.,]\d+)?(?:\/\d+(?:[.,]\d+)?)?$/.test(value) || !d) {
    const el = document.querySelector("#value");
    el.setCustomValidity(
      t(
        "Введите число или дробь, например 2/3|Сан немесе бөлшек енгізіңіз, мысалы 2/3|Enter a number or fraction, e.g. 2/3",
      ),
    );
    el.reportValidity();
    return;
  }
  let record = {
    a,
    value,
    ok: Math.abs(n / d - a ** 3 / 6) < 0.00051,
    hint: !mock && s.hint,
  };
  s.draft = "";
  if (mock) {
    s.mock.push(record);
    if (s.mock.length === 2) return complete();
  } else {
    s.attempts.push(record);
    s.feedback = true;
  }
  go(page);
}
function clock() {
  let left = Math.ceil((s.end - Date.now()) / 1000);
  if (left <= 0) {
    while (s.mock.length < 2)
      s.mock.push({ a: number(), ok: false, value: "" });
    complete();
    return;
  }
  document.querySelector("#clock").textContent =
    Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0");
  clearInterval(timer);
  timer = setInterval(clock, 500);
}
function complete() {
  const rows = s.mode ? s.mock : s.attempts;
  s.score = rows.filter((r) => r.ok).length;
  hist.unshift({
    date: today(),
    mode: s.mode,
    score: s.score,
    rows: [...s.attempts, ...s.mock],
  });
  save("rv.history", hist);
  go("result");
}
function report(rows) {
  return rows
    .map(
      (r) =>
        `<details class="panel ${r.ok ? "good" : "bad"}"><summary>${r.ok ? "✓" : "×"} &nbsp; x + y + z ≤ ${r.a} · ${esc(r.value || "—")} → ${fraction(r.a)} ${r.hint ? t("(с подсказкой)|(көмекпен)|(assisted)") : ""}</summary>${!r.ok ? reason(r) : ""}${graph(r.a)}${explain(r.a)}</details>`,
    )
    .join("");
}
function result() {
  return `<h1>${t(s.mode ? "Пробник|Сынақ|Mock exam" : "Повторение|Қайталау|Review")} · ${s.score}/2</h1><p>${t("Без подсказок|Көмексіз|Unassisted")} · ${[...s.attempts, ...s.mock].filter((x) => x.ok && !x.hint).length}/${s.mode ? 4 : 2}</p><h2>${t("Практика|Практика|Practice")}</h2>${report(s.attempts)}${s.mode ? "<h2>" + t("Пробник|Сынақ|Mock exam") + "</h2>" + report(s.mock) : ""}<p>${t(s.score === 2 ? "Завтра попробуйте изменить порядок интегрирования на dx dy dz.|Ертең интегралдау ретін dx dy dz етіп өзгертіңіз.|Tomorrow try reversing the order to dx dy dz." : "Завтра повторите пределы по z и решите две задачи без помощи.|Ертең z шектерін қайталап, екі есепті көмексіз шешіңіз.|Tomorrow review z bounds and solve two problems unassisted.")}</p>${act("finish", home)}${btn("quote", t("Цитата дня|Күн сөзі|Daily quote"))}`;
}
const screens = {
  setup,
  upload,
  diag,
  plan,
  review,
  practice: task,
  mock: task,
  result,
  ready: () =>
    "<h1>" +
    t("Пробник|Сынақ|Mock exam") +
    "</h1><p>" +
    t(
      "Две задачи • 5 минут • Без подсказок. Таймер идёт и при выходе. Разбор после сдачи.|Екі есеп • 5 минут • Көмексіз. Шыққанда уақыт тоқтамайды. Талдау соңында.|Two problems • 5 minutes • No hints. The clock keeps running if you leave. Review after submission.",
    ) +
    "</p>" +
    act("start", "Начать|Бастау|Start"),
};
function speak() {
  playText(document.querySelector("#feedback")?.innerText || "");
}
function finish() {
  s = null;
  save("rv.session", null);
  go("home");
}
function back() {
  if (page === "diag" && s.answers.length) {
    s.answers.pop();
    return go(page);
  }
  if (page === "plan") s.answers.pop();
  if (
    (page === "practice" && (s.attempts.length || s.hint || s.draft)) ||
    ["mock", "result", "ready"].includes(page)
  )
    return go("home");
  if (page === "review" && s.reveal) {
    s.reveal = false;
    return go(page);
  }
  go(
    {
      setup: "home",
      upload: "setup",
      diag: "upload",
      plan: "diag",
      review: s.mode ? "plan" : "upload",
      practice: "review",
    }[page],
  );
}
document.addEventListener("click", (e) => {
  let a = e.target.closest("[data-a]")?.dataset.a;
  if (!a) return;
  fx("tap");
  if (["motion", "sound", "w:fx"].includes(a))
    return toggleSetting(a, e.target.closest("button"));
  if (a.startsWith("pair:")) return pairCommand(...a.split(":").slice(1));
  if (a.startsWith("w:")) return webAction(a.split(":").slice(1));
  if (page === "course" && a === "back") return go("home");

  dlg.close();
  if (a === "close") return;
  if (a === "menu")
    return popup(
      menu,
      btn("home", t(home), "choice") +
        (s ? btn("resume", t(resume), "choice") : "") +
        (typeof pairsHTML === "function"
          ? btn("pair:home", t(pairLabel), "choice")
          : "") +
        (apiBase
          ? btn("w:library", t("Мои файлы|Файлдарым|My files"), "choice") +
            btn("w:past", t(historyLabel), "choice")
          : "") +
        btn("history", t("История демо|Демо тарихы|Demo history"), "choice") +
        btn("settings", t(settings), "choice"),
      true,
    );
  if (a === "settings")
    return popup(
      settings,
      "<p>" +
        t("Язык|Тіл|Language") +
        " " +
        languages() +
        "</p>" +
        btn(
          "motion",
          t("Анимации интерфейса|Интерфейс анимациясы|Interface motion") +
            " " +
            switchIcon(!off),
          "choice",
        ) +
        btn(
          "sound",
          t("Озвучка разбора|Талдауды дыбыстау|Read feedback") +
            " " +
            switchIcon(sound),
          "choice",
        ) +
        "<small>" +
        (me?.voice
          ? "ElevenLabs"
          : t("Системный голос|Жүйелік дауыс|System voice")) +
        "</small>" +
        btn(
          "w:fx",
          t("Звуковые эффекты|Дыбыс әсерлері|Sound effects") +
            " " +
            switchIcon(effects),
          "choice",
        ) +
        (s
          ? btn(
              "clear",
              t("Удалить занятие|Сабақты жою|Delete session"),
              "choice",
            )
          : ""),
    );
  if (a === "history")
    return popup(
      historyLabel,
      hist.length
        ? hist
            .map(
              (h) =>
                "<h2>" +
                h.date +
                " · " +
                h.score +
                "/2</h2>" +
                t(labels[h.mode]) +
                report(h.rows),
            )
            .join("") +
            btn("erase", t("Очистить историю|Тарихты өшіру|Clear history"))
        : "<p>" + t("Пока нет занятий|Сабақ жоқ|No sessions yet") + "</p>",
    );
  if (a === "erase")
    return popup(
      historyLabel,
      btn(
        "empty",
        t("Удалить все результаты|Барлық нәтижелерді жою|Delete all scores"),
      ),
    );
  if (a === "empty") {
    hist = [];
    save("rv.history", hist);
    return;
  }
  if (a === "clear")
    return popup(
      "Удалить прогресс?|Нәтижені өшіру керек пе?|Delete progress?",
      btn("finish", t("Удалить|Өшіру|Delete")),
    );
  if (a === "home") return go("home");
  if (a === "resume") return go(s.page);
  if (a === "finish") return finish();
  if (a === "back") return back();
  let i = +a.at(-1);
  if (a.startsWith("new") && s && s.page !== "result")
    return popup(
      "Заменить занятие?|Сабақты ауыстыру керек пе?|Replace session?",
      btn("resume", t(resume), "choice") +
        btn("begin" + i, t("Начать заново|Қайта бастау|Start over"), "choice"),
    );
  if (/^(begin|new)/.test(a)) return begin(i);
  if (a.startsWith("lang")) return changeLang(i);
  if (
    a === "upload" &&
    s.mode &&
    !document.querySelector("#date").reportValidity()
  )
    return;
  if (a === "pick") return document.querySelector("#file").click();
  if (a.startsWith("del")) {
    s.files.splice(+a.slice(3), 1);
    return go("upload");
  }
  if (a === "study") return go(s.mode ? "diag" : "review");
  if (a.startsWith("ans")) {
    s.answers.push(i);
    return go(s.answers.length === 5 ? "plan" : "diag");
  }
  if (a === "reveal" || a === "hint") {
    s[a] = true;
    return go(page);
  }
  if (a === "continue") {
    s.feedback = s.hint = false;
    if (s.attempts.length === 2) return s.mode ? go("ready") : complete();
    return go("practice");
  }
  if (a === "start") {
    s.end = Date.now() + 300000;
    return go("mock");
  }
  if (a.startsWith("choice")) return submitAnswer(a.slice(6));
  if (Object.hasOwn(screens, a) || a === "quote") go(a);
});
let me = null,
  course = null,
  gaps = false,
  selected = new Set(),
  busy = false,
  effects = read("rv.fx", false),
  audioCtx,
  player,
  voiceVersion = 0;
const methods = {
  recall: [
    "Вспомнить|Еске түсіру|Recall",
    "Сначала ответьте по памяти, затем откройте варианты.|Алдымен еске түсіріп, кейін нұсқаларды ашыңыз.|Recall the answer before revealing the choices.",
  ],
  teach: [
    "Объяснить|Түсіндіру|Explain",
    "Объясните идею другу простыми словами и сравните с примером.|Досыңызға түсіндіріп, мысалмен салыстырыңыз.|Explain the idea to a friend and compare with an example.",
  ],
  mix: [
    "Чередовать|Араластыру|Interleave",
    "Чередуйте темы и выбирайте подход к каждой задаче.|Тақырыптарды алмастырып, шешім тәсілін таңдаңыз.|Switch topics and choose a strategy for each problem.",
  ],
};
let method = read("rv.method", "recall"),
  drill = [],
  card = null,
  correctCount = 0,
  deskStep = 0;
if (!Object.hasOwn(methods, method)) method = "recall";
const allCards = () =>
  (me?.courses || [])
    .flatMap((c) =>
      (c.cards || []).map((r) => ({ ...r, id: c.id, title: c.title })),
    )
    .sort((a, b) => a.due - b.due);
const dueCards = () => allCards().filter((r) => r.due <= Date.now() / 1000);
const when = (ts) =>
  new Date(ts * 1000).toLocaleString(["ru", "kk", "en"][l], {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
function lesson(c) {
  const method = c.method || "recall";
  const chunks = [c.summary, c.example, c.trap].filter(Boolean);
  const labels = [
    "Главная идея|Негізгі ой|Key idea",
    "Пример по шагам|Қадамдық мысал|Worked example",
    "Частая ошибка|Жиі қате|Common mistake",
  ];
  const prompt =
    c.hook ||
    t(
      "Что вы помните об этой теме?|Осы тақырып туралы не білесіз?|What do you remember about this topic?",
    );
  const reveal = deskStep > 0;
  const end = deskStep >= chunks.length;
  return `<section class="lesson"><h2 class="prompt">${esc(prompt)}</h2>${!reveal ? "<p>" + t(methods[method][1]) + "</p>" : ""}
 <textarea maxlength="1200" id="own" oninput="course.note=this.value" placeholder="${t("Моя версия…|Менің жауабым…|My take…")}">${esc(c.note || "")}</textarea>
 <small>${t("Черновик исчезнет после перехода к практике.|Бұл жазбаны тек сіз көресіз. Сақталмайды.|Private scratchpad. Not saved.")}</small>
 ${chunks
   .slice(0, deskStep)
   .map(
     (text, i) =>
       `<article class="panel step ${i === 2 ? "bad" : ""}"><div class="row"><b><em class="nstep">0${i + 1}</em>${t(labels[i])}</b>${btn("w:listen:" + i, pen("play", 15) + t("Слушать|Тыңдау|Listen"), "")}</div><div class="notes">${esc(text)}</div></article>`,
   )
   .join("")}
 ${end ? "<p><b>" + esc(c.check || t("Как бы вы объяснили это другу?|Досыңызға қалай түсіндіресіз?|How would you explain this to a friend?")) + "</b></p>" + act("w:next", "К практике|Практикаға өту|Practice") : act("w:reveal", deskStep === 0 ? "Открыть объяснение|Түсіндірмені ашу|Show explanation" : labels[deskStep])}</section>`;
}
function studyOptions(c, content) {
  if (c.stage !== "practice" || c.method === "mix") return content;
  const explain = c.method === "teach";
  return `<div class="coach"><label for="thought">${t(explain ? "Почему это работает? Объясните своими словами.|Неге? Өз сөзіңізбен түсіндіріңіз.|Why? Explain in your own words." : "Какой ответ приходит в голову?|Қандай жауап ойға келеді?|What comes to mind?")}</label><textarea id="thought" maxlength="1000" oninput="course.thought=this.value">${esc(c.thought || "")}</textarea><details><summary>${t("Показать варианты|Нұсқаларды ашу|Reveal choices")}</summary>${content}</details></div>`;
}
async function nextCard() {
  if (!drill.length) {
    go("home");
    return popup(
      "Повторение завершено|Қайталау аяқталды|Review complete",
      "<h2>" +
        t("Верно|Дұрыс|Correct") +
        " · " +
        correctCount +
        "/" +
        card.total +
        "</h2><p>" +
        t("Следующее повторение|Келесі қайталау|Next review") +
        " · " +
        when(allCards()[0].due) +
        "</p>" +
        btn("close", t(home), "action"),
    );
  }
  const r = drill[0];
  const data = await api("/repeat/" + r.id, { index: r.index });
  card = { ...card, ...data };
  popup(
    "Вспомните ответ|Еске түсіріңіз|Recall the answer",
    `<small>${card.total - drill.length + 1} / ${card.total} · ${esc(r.title)}</small><h2 class="prompt">${esc(data.question)}</h2><details><summary>${t("Показать варианты|Нұсқаларды ашу|Reveal choices")}</summary>${data.options.map((x, i) => btn("w:retry:" + i, esc(x), "choice option")).join("")}</details>`,
    false,
  );
}
async function markCard(i) {
  const r = drill[0];
  const data = await api("/repeat/" + r.id, {
    index: r.index,
    version: card.version,
    value: card.options[i],
  });
  me.courses = me.courses.map((c) => (c.id === r.id ? data.course : c));
  drill.shift();
  if (data.ok) correctCount++;
  if (page === "course") page = "home";
  render();
  fx(data.ok ? "win" : "error");
  card.reason = data.reason;
  popup(
    data.ok
      ? "Верно!|Дұрыс!|Correct!"
      : "Ещё раз через 10 минут|10 минуттан кейін|Try again in 10 minutes",
    face(data.ok) +
      "<b>" +
      esc(data.answer) +
      "</b><p>" +
      esc(data.reason) +
      "</p><small>" +
      esc(data.source) +
      "</small><p>" +
      t("Повторить|Қайталау|Review") +
      " · " +
      when(data.due) +
      "</p>" +
      btn("w:listen:card", pen("play", 15) + t("Слушать|Тыңдау|Listen")) +
      act("w:more", next),
  );
}
const loginLabel = "Войти|Кіру|Sign in",
  signupLabel = "Регистрация|Тіркелу|Sign up";
const accountButton = () =>
  !apiBase
    ? btn("new0", t("Демо|Демо|Demo") + pen("go", 16), "account")
    : btn(
        "w:account",
        (me
          ? esc(me.email[0].toUpperCase()) + " · " + me.plan.toUpperCase()
          : t(loginLabel)) + pen("go", 16),
        "account",
      );
const pendingCourse = () => me?.courses.find((c) => c.stage !== "result");
const note = document.createElement("div");
note.setAttribute("role", "status");
note.className = "toast";
let delay;
function notice(msg, duration = 5700) {
  clearTimeout(delay);
  (dlg.open ? dlg : document.body).append(note);
  note.textContent = msg;
  delay = setTimeout(() => note.remove(), duration);
}
function fx(type) {
  if (!effects || !window.AudioContext) return;
  audioCtx ??= new AudioContext();
  const ctx = audioCtx;
  ctx.resume().catch(() => {});
  const osc = ctx.createOscillator(),
    gain = ctx.createGain(),
    now = ctx.currentTime;
  const [a, b, d] =
    type === "win"
      ? [510, 1040, 0.17]
      : type === "error"
        ? [285, 155, 0.15]
        : [690, 420, 0.055];
  osc.frequency.setValueAtTime(a, now);
  osc.frequency.exponentialRampToValueAtTime(b, now + d);
  gain.gain.setValueAtTime(0.042, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + d);
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  osc.stop(now + d);
}
function silence() {
  resetAudioControl();
  voiceVersion++;
  window.speechSynthesis?.cancel();
  if (player) {
    player.pause();
    URL.revokeObjectURL(player.src);
    player = null;
  }
}
async function playText(text, control) {
  silence();
  const seq = voiceVersion;
  if (!text) return;
  const beginVoice = () => {
    if (seq === voiceVersion) audioControl(control, "speaking");
  };
  const endVoice = () => {
    if (seq === voiceVersion) resetAudioControl();
  };
  if (me?.voice) {
    try {
      audioControl(control, "waiting");
      const blob = await api("/voice", { text: text.slice(0, 1800) });
      if (seq !== voiceVersion) return;
      player = new Audio(URL.createObjectURL(blob));
      player.onplaying = beginVoice;
      player.onended = player.onerror = endVoice;
      await player.play();
      return;
    } catch (e) {
      if (seq !== voiceVersion) return;
      notice(e.message);
    }
  }
  if (window.speechSynthesis) {
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = ["ru-RU", "kk-KZ", "en-US"][
      page === "course" ? course.lang : l
    ];
    utter.onstart = beginVoice;
    utter.onend = utter.onerror = endVoice;
    speechSynthesis.speak(utter);
  } else {
    endVoice();
    notice(t("Нет доступного голоса|Дауыс жоқ|Voice unavailable"));
  }
}
async function api(path, data, method = data ? "POST" : "GET") {
  const files = data instanceof FormData;
  if (!apiBase)
    throw Error(
      t(
        "Доступно в полной версии|Толық нұсқада қолжетімді|Available in the full version",
      ),
    );
  const sentToken = sessionToken;
  let res;
  try {
    res = await fetch(apiBase + "/api" + path, {
      method,
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      headers: {
        "X-Revision": "1",
        ...(sentToken ? { Authorization: "Bearer " + sentToken } : {}),
        ...(!files && data ? { "Content-Type": "application/json" } : {}),
      },
      body: data ? (files ? data : JSON.stringify(data)) : undefined,
    });
  } catch {
    throw Error(
      t(
        "Нет связи с сервером. Повторите через минуту.|Сервермен байланыс жоқ. Кейінірек көріңіз.|Server unavailable. Try again in a minute.",
      ),
    );
  }
  if (res.ok && path === "/voice") return res.blob();
  const result = await res.json().catch(() => null);
  if (!res.ok || !result) {
    if (res.status === 401 && path !== "/auth" && sentToken === sessionToken) {
      me = null;
      rememberSession("");
      clearPairs();
    }
    const error = Error(
      typeof result?.detail === "string"
        ? result.detail
        : t(
            "Проверьте данные или доступность сервера.|Деректерді немесе серверді тексеріңіз.|Check input or server availability.",
          ),
    );
    error.status = res.status;
    throw error;
  }
  if (path === "/auth" && !result.confirm) {
    if (!result.sessionToken)
      throw Error(
        t(
          "Проверьте PUBLIC_ORIGIN на сервере.|Сервердегі PUBLIC_ORIGIN мәнін тексеріңіз.|Check PUBLIC_ORIGIN on your server.",
        ),
      );
    rememberSession(result.sessionToken);
    delete result.sessionToken;
  }
  if (path === "/logout") rememberSession("");
  if (result.serverTime) result.observedAt = performance.now();
  return result;
}
async function work(fn, label) {
  if (busy) return;
  busy = true;
  const box = document.createElement("div");
  box.className = "loading";
  box.innerHTML = '<div><img src="mask.svg"><p></p></div>';
  box.querySelector("p").textContent =
    label || t("Секунду…|Бір сәт…|One moment…");
  const showWait = setTimeout(() => document.body.append(box), 350);
  main.inert = dlg.inert = true;
  try {
    await fn(box.querySelector("p"));
  } catch (e) {
    notice(e.message);
  } finally {
    busy = false;
    clearTimeout(showWait);
    box.remove();
    main.inert = dlg.inert = false;
  }
}
function profilePanel() {
  if (!me) return authPanel(false);
  popup(
    "Мой профиль|Профиль|My profile",
    `<div class="panel"><b>${esc(me.email)}</b><p>${me.plan.toUpperCase()} · ${me.files.length} / ${me.cap} ${t("файлов|файл|files")}</p><progress value="${me.files.length}" max="${me.cap}"></progress><small>Free · 5 &nbsp; / &nbsp; Pro · 20</small></div>` +
      btn("w:library", t("Мои файлы|Файлдарым|My files"), "choice") +
      btn("w:past", t(historyLabel), "choice") +
      btn("w:logout", t("Выйти|Шығу|Sign out"), "choice"),
  );
}
function authPanel(signup) {
  if (!apiBase) return begin(0);
  popup(
    signup ? signupLabel : loginLabel,
    `<form id="auth"><label for="email">Email</label><input required type="email" maxlength="254" autocomplete="email" id="email"><label for="password">${t("Пароль|Құпиясөз|Password")} · 8+</label><input required type="password" minlength="8" maxlength="128" autocomplete="${signup ? "new" : "current"}-password" id="password"><button class="action">${t(signup ? signupLabel : loginLabel)} ${ic("arrow")}</button></form>` +
      btn(
        signup ? "w:account" : "w:signup",
        t(signup ? loginLabel : signupLabel),
        "choice",
      ),
  );
  const form = document.querySelector("#auth");
  form.onsubmit = (e) => {
    e.preventDefault();
    work(async () => {
      const result = await api("/auth", {
        email: form.querySelector("#email").value,
        password: form.querySelector("#password").value,
        signup,
      });
      if (result.confirm) {
        authPanel(false);
        notice(
          t(
            "Подтвердите адрес по ссылке в письме.|Поштаңызды растаңыз.|Confirm your email first.",
          ),
        );
        return;
      }
      me = result;
      if (typeof clearPairs === "function") clearPairs();
      selected.clear();
      gaps = false;
      render();
      fx("win");
    });
  };
}
function upload() {
  if (!apiBase)
    return (
      "<h1>" +
      t("Тройные интегралы|Үш еселі интегралдар|Triple integrals") +
      "</h1><p>" +
      t(
        "Пройдите готовое занятие. Результаты останутся в этом браузере. Загрузка своих файлов доступна после подключения сервера.|Дайын сабақты өтіңіз. Нәтижелер браузерде қалады. Файл жүктеу үшін сервер қажет.|Try the sample lesson. Results stay in this browser. File uploads require a connected server.",
      ) +
      "</p>" +
      act("study", "Начать занятие|Сабақты бастау|Start lesson")
    );

  const demo = btn(
    "study",
    t("Демо без файла · Матанализ|Демо · Матанализ|Try calculus demo"),
    "choice",
  );
  if (!me)
    return (
      "<h1>" +
      t(
        "Учитесь по своим файлам|Өз файлдарыңызбен оқыңыз|Study your own files",
      ) +
      "</h1><p>" +
      t(
        "Войдите, чтобы загрузить материалы и сохранять занятия.|Файлдарды жүктеп, сабақты сақтау үшін кіріңіз.|Sign in to upload materials and save lessons.",
      ) +
      "</p>" +
      act("w:account", loginLabel) +
      btn("w:signup", t(signupLabel)) +
      demo
    );

  return `<div class="row"><h1>${t("Мои материалы|Материалдарым|My materials")}</h1><strong class="tag">${me.plan.toUpperCase()} · ${me.files.length} / ${me.cap}</strong></div>
 <div class="ttl"><span aria-hidden="true">${pen("history", 22)}</span><div>${t("Файлы удаляются через 36 часов после загрузки. Конспекты и результаты остаются в истории.|Файлдар жүктелгеннен кейін 36 сағаттан соң жойылады. Сабақтар мен нәтижелер сақталады.|Files expire 36 hours after upload. Notes and results stay in your history.")}</div></div>
 <div class="panel drop" ondragover="event.preventDefault()" ondrop="event.preventDefault();loadFiles(event.dataTransfer.files)">${ic("upload", 31)} <input type="file" id="file" accept=".pdf,.pptx,.docx,.txt,.md" multiple hidden onchange="loadFiles(this.files)">${btn("pick", t("Добавить файлы|Файлдарды қосу|Add files"))}<p>PDF · PPTX · DOCX · TXT · MD &nbsp; ≤ 15 MB</p></div>
 ${me.files.map((f) => `<div class="doc"><label><input type="checkbox" ${selected.has(f.id) ? "checked" : ""} onchange="this.checked?selected.add('${f.id}'):selected.delete('${f.id}')"><span>${esc(f.name)}<br><small>${f.chars} ${t("символов|таңба|characters")}</small><small class="expires" data-expires="${f.expires}">${expiryLabel(f.expires)}</small></span></label>${btn("w:delete:file:" + f.id, "✕", "")}</div>`).join("")}
 <p><small>${!me.ai || gaps ? t("Восстановите пропущенные слова по тексту файла.|ЖИ жоқ. Бос орындарды толтырыңыз.|No AI. Restore words from the original text.") : t("Для подготовки урока мы отправим фрагменты выбранных файлов модели. Проверяйте решения по источникам.|Мәтін үзінділері ЖИ-ге жіберіледі.|Excerpts are sent to AI. Verify answers against the sources.")}</small></p>
 ${me.ai ? btn("w:gaps", t(gaps ? "Создать полный урок|ЖИ сабағына оралу|Return to AI lesson" : "Заполнить пропуски|ЖИ қолданбай толтыру|Fill gaps without AI"), "") : ""}<br>
 ${act("w:create", "Создать занятие|Сабақ жасау|Create lesson")}${demo}`;
}
function loadFiles(files) {
  if (!me) return;
  if (files.length + me.files.length > me.cap)
    return notice(
      t("Превышен лимит файлов|Файл шегі асып кетті|File limit exceeded") +
        " · " +
        me.cap,
    );
  work(async (label) => {
    let errors = [];
    for (const f of files) {
      label.textContent =
        t("Читаем файл|Файл оқылуда|Reading") + " · " + f.name;
      try {
        const data = new FormData();
        data.append("file", f);
        me = await api("/file", data);
        selected.add(me.files.at(-1).id);
      } catch (e) {
        errors.push(f.name + " · " + e.message);
      }
    }
    render();
    if (errors.length) notice(errors.join(" / "));
  });
}
function past() {
  popup(
    historyLabel,
    me.courses.length
      ? me.courses
          .map(
            (c) =>
              `<div class="doc">${btn("w:open:" + c.id, "<span>" + esc(c.title) + "<br><small>" + new Date(c.created * 1000).toLocaleDateString() + " · " + (c.stage === "result" ? c.points + "/" + c.total : t(resume)) + "</small></span>", "")}${btn("w:delete:course:" + c.id, "✕", "")}</div>`,
          )
          .join("")
      : "<p>" + t("Занятий пока нет|Сабақ жоқ|No lessons yet") + "</p>",
  );
}
const stages = {
  diag: "Диагностика|Диагностика|Diagnostic",
  read: "Конспект|Конспект|Study notes",
  practice: "Практика|Практика|Practice",
  feedback: "Разбор|Талдау|Review",
  ready: "Пробник|Сынақ|Mock exam",
  exam: "Пробник|Сынақ|Mock exam",
  result: "Итог занятия|Қорытынды|Results",
};
function rowFeedback(r, i, open = false) {
  return `<details ${open ? "open" : ""} class="panel ${r.ok ? "good" : "bad"}"><summary>${r.ok ? "✓" : "×"} ${esc(r.topic)}${r.hint ? " · " + t("с подсказкой|көмекпен|assisted") : ""}</summary><p>${esc(r.question)}</p><p>${t("Ваш ответ|Жауабыңыз|Your answer")} · ${esc(r.value || "—")}</p><b>${t("Верный ответ|Дұрыс жауап|Correct answer")} · ${esc(r.answer)}</b><p>${esc(r.reason)}</p><small>${esc(r.source)}</small><br>${btn("w:say:" + i, pen("play", 15) + t("Озвучить|Тыңдау|Listen"))}</details>`;
}
screens.course = () => {
  const c = course,
    stage = c.stage,
    rows = c.rows || [];
  const weak = [
    ...new Set(rows.filter((r) => !r.ok || r.hint).map((r) => r.topic)),
  ];
  const header = `<h1>${t(stages[stage])}</h1><small>${esc(c.title)}${c.mode ? " · " + esc(c.grade) : ""}</small>`;
  if (stage === "read")
    return (
      header +
      (c.mode
        ? `<h2>${t("Ваш план|Жоспарыңыз|Study plan")} · ${c.points}/5</h2><p>${t("Сегодня повторите|Бүгін қайталаңыз|Review today")} · ${esc(weak.join(", ") || c.title)}<br>${t("Затем практика и пробник|Содан кейін жаттығу және сынақ|Then practice and a mock exam")} ${esc(c.date)}</p>`
        : "") +
      lesson(c) +
      rows.map((r, i) => rowFeedback(r, i)).join("")
    );
  if (stage === "ready")
    return (
      header +
      "<p>" +
      t(
        "4 задания · 5 минут. Без подсказок. Таймер продолжает идти после выхода.|4 есеп · 5 минут. Көмексіз. Шыққанда уақыт тоқтамайды.|4 questions · 5 minutes. No hints. Timer keeps running when you leave.",
      ) +
      "</p>" +
      act("w:next", "Начать|Бастау|Start")
    );
  if (stage === "feedback")
    return (
      header +
      (c.draft
        ? "<div class=panel>" +
          t("Моя версия|Менің жауабым|My take") +
          " · " +
          esc(c.draft) +
          "</div>"
        : "") +
      rowFeedback(rows[0], 0, true) +
      act("w:next", next)
    );
  if (stage === "result")
    return (
      header +
      `<div class="score">${c.points} / ${c.total} <span>${pen("mark", 20)} +${rows.reduce((n, r) => n + (r.ok ? (r.hint ? 5 : 10) : 0), 0)} XP</span></div>${c.mode ? "<b>" + t(stages.exam) + " · " + rows.slice(-4).filter((r) => r.ok).length + "/4</b>" : ""}<p>${weak.length ? t("Темы для повторения|Қайталау тақырыптары|Topics to review") + " · " + esc(weak.join(", ")) : t("Попробуйте новую тему завтра.|Ертең жаңа тақырыпты көріңіз.|Try a new topic tomorrow.")}</p>` +
      rows.map((r, i) => rowFeedback(r, i)).join("") +
      (dueCards().length
        ? act("w:repeat", "Повторить ошибки|Қателерді қайталау|Review mistakes")
        : "") +
      act("home", home) +
      btn("quote", t("Цитата дня|Күн сөзі|Daily quote"))
    );
  return (
    header +
    `<div class="row"><h2>${c.count - c.start + 1} / ${c.end - c.start}</h2><b id="clock"></b></div><progress value="${c.count - c.start}" max="${c.end - c.start}"></progress><h2 class="prompt">${esc(c.question)}</h2>` +
    studyOptions(
      c,
      c.options
        ? c.options
            .map((v, i) =>
              btn(
                "w:answer:" + i,
                "<b>" + String.fromCharCode(65 + i) + "</b> " + esc(v),
                "choice option",
              ),
            )
            .join("")
        : `<form id="written"><label for="response">${t("Краткий точный ответ|Қысқа нақты жауап|Short exact answer")}</label><input id="response" autocomplete="off" maxlength="500" required><button class="action">${t("Ответить|Жауап беру|Submit")}</button></form>`,
    ) +
    (stage === "practice"
      ? c.hint
        ? '<p class="panel">' + esc(c.hint) + "</p>"
        : btn("w:hint", t("Подсказка|Көмек|Hint"))
      : "")
  );
};
function afterCourse() {
  const form = document.querySelector("#written");
  if (form)
    form.onsubmit = (e) => {
      e.preventDefault();
      advance("answer", form.querySelector("input").value);
    };
  if (course.stage === "exam") {
    const end = course.expiry;
    const tick = () => {
      const n = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      document.querySelector("#clock").textContent =
        Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
      if (!n && !busy) {
        clearInterval(timer);
        webAction(["open", course.id]);
      }
    };
    timer = setInterval(tick, 400);
    tick();
  }
  if (course.stage === "feedback" && sound) playText(course.rows[0].reason);
}
function showCourse(data) {
  deskStep = 0;
  course = data;
  course.expiry = Date.now() + course.left * 1000;
  me.courses = [course, ...me.courses.filter((x) => x.id !== course.id)];
  page = "course";
  render();
  scrollTo(0, 0);
}
function advance(action, value = "") {
  work(async () => {
    const data = await api("/course/" + course.id, {
      action,
      value,
      version: course.version,
    });
    if (data.stage === "feedback") data.draft = course.thought;
    if (action === "hint") {
      course.hint = data.hint;
      course.version = data.version;
      const b = document.querySelector('[data-a="w:hint"]');
      if (b) {
        const p = document.createElement("p");
        p.className = "panel hint";
        p.textContent = data.hint;
        p.setAttribute("role", "status");
        b.replaceWith(p);
        unfold(p);
        return;
      }
    }
    showCourse(data);
    if (data.stage === "feedback") fx(data.rows[0].ok ? "win" : "error");
    if (data.stage === "result") fx("win");
  });
}
function webAction([a, key, id]) {
  if (a === "method") {
    moveStar(key);
    const scene = document.querySelector(".scene");
    if (
      scene &&
      !off &&
      !matchMedia("(prefers-reduced-motion:reduce)").matches
    ) {
      const lift = key === "recall" ? -7 : key === "teach" ? 6 : -10;
      scene.animate(
        [
          { transform: "none" },
          {
            transform: "translateY(" + lift + "px) rotate(" + lift / 3 + "deg)",
          },
          { transform: "none" },
        ],
        { duration: 420, easing: "ease-out" },
      );
    }
    method = key;
    save("rv.method", method);
    document
      .querySelectorAll(".modeset button")
      .forEach((b) =>
        b.setAttribute("aria-pressed", b.dataset.a === "w:method:" + method),
      );
    return;
  }
  if (a === "reveal") return revealNotes();
  if (a === "listen") {
    const control = document.querySelector('[data-a="w:listen:' + key + '"]');
    if (control?.matches(".speaking,.waiting")) return silence();
    return playText(
      key === "card"
        ? card.reason
        : [course.summary, course.example, course.trap][+key],
      control,
    );
  }
  if (a === "repeat") {
    drill = (dueCards().length ? dueCards() : allCards()).slice(0, 5);
    correctCount = 0;
    card = { total: drill.length };
    return work(nextCard);
  }
  if (a === "more") return work(nextCard);
  if (a === "retry") return work(() => markCard(+key));

  if (a === "signup") return authPanel(true);
  if (a === "account") return profilePanel();
  if (!me) return authPanel(false);
  if (a === "library") {
    dlg.close();
    if (!s || s.page !== "upload") begin(0);
    return go("upload");
  }
  if (a === "gaps") {
    gaps = !gaps;
    return render();
  }
  if (a === "delete")
    return popup(
      "Удалить?|Жою керек пе?|Delete?",
      (key === "file"
        ? "<p>" +
          t(
            "Сохранённые занятия останутся в истории.|Сабақтар тарихта қалады.|Saved lessons remain in history.",
          ) +
          "</p>"
        : "") +
        btn("w:remove:" + key + ":" + id, t("Удалить|Жою|Delete"), "action"),
    );
  if (a === "say") {
    if ((player && !player.paused) || window.speechSynthesis?.speaking)
      return silence();
    return playText(
      key === "notes" ? course.summary : course.rows[+key].reason,
    );
  }
  if (a === "next" || a === "hint" || a === "answer")
    return advance(a, a === "answer" ? course.options[+key] : "");
  if (a === "create" && !selected.size)
    return notice(
      t("Отметьте хотя бы один файл.|Файлды таңдаңыз.|Select a file first."),
    );
  dlg.close();
  work(
    async () => {
      if (a === "logout") {
        await api("/logout", {});
        me = course = s = null;
        if (typeof clearPairs === "function") clearPairs();
        selected.clear();
        save("rv.session", null);
        go("home");
        return;
      }
      if (a === "past") {
        me = await api("/me");
        return past();
      }
      if (a === "remove") {
        me = await api("/" + key + "/" + id, null, "DELETE");
        selected.delete(id);
        if (course?.id === id) {
          course = null;
          go("home");
        } else render();
        if (key === "course") past();
        return;
      }
      if (a === "open") return showCourse(await api("/course/" + key));
      if (a === "create") {
        const data = await api("/create", {
          gaps,
          method: s.method || "recall",
          files: [...selected],
          mode: s.mode,
          grade: s.grade,
          format: s.format,
          date: s.date,
          lang: l,
        });
        s = null;
        save("rv.session", null);
        showCourse(data);
        fx("win");
      }
    },
    a === "create"
      ? t(
          "Готовим вопросы по вашим материалам…|Сабақ дайындалуда…|Building your lesson…",
        )
      : null,
  );
}
render();
const initialToken = sessionToken;
if (apiBase && initialToken)
  api("/me")
    .then((user) => {
      if (initialToken !== sessionToken) return;
      me = user;
      gaps = false;
      if (!dlg.open && !busy) render();
    })
    .catch((e) => {
      if (e.status !== 401) notice(e.message);
    });
