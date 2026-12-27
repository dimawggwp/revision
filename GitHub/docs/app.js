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
  l = read("rv.language", 0),
  off = read("rv.off", false),
  sound = read("rv.sound", false),
  page = "home",
  timer,
  version = 0;
if (s && !["setup", "upload"].includes(s.page)) {
  s = null;
  save("rv.session", null);
}
// Older builds stored null after switching the exam format.
if (s && typeof s === "object" && ![0, 1].includes(s.format)) {
  s.format = s.format === "1" ? 1 : 0;
  save("rv.session", s);
}
const t = (str) => str.split("|")[l] || str.split("|")[0],
  esc = (v) =>
    String(v)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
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
  if (i === l) return;
  l = i;
  save("rv.language", l);
  switchLanguage();
}
function go(p) {
  if (page === p && p === "home") {
    dlg.close();
    return patchHome();
  }
  page = p;
  if (s && ["setup", "upload"].includes(p)) {
    s.page = p;
    save("rv.session", s);
  }
  render();
  scrollTo(0, 0);
}
function popup(title, body, drawer = false) {
  if (live) stopTalk();
  dlg.className = drawer ? "drawer" : "";
  dlg.scrollTop = 0;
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
  leaveStudio();
  if (page !== "pairs" || !room) leaveCall();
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
    mountScreen(pairsHTML());
    initPairs();
    return;
  }
  let start = page === "home";
  mountScreen(
    start
      ? studioHome()
      : `<section class="sheet"><div class="row">${btn("back", ic("back") + t("Назад|Артқа|Back"), "")}<span class="tag">${page === "course" ? t(labels[course.mode]) : t(labels[s.mode])}</span></div>${screens[page]()}</section>`,
  );
  if (!start) chapter();
  animatePage(before);
  if (page === "course") {
    if (me?.revision >= 3) mountStudio();
    else
      main
        .querySelectorAll("[data-section],[data-focus]")
        .forEach((el) => el.remove());
    afterCourse();
    if (course.flow === 5) {
      initStudy(!course.noPrint && me.revision < 5.1);
      prefetch(course);
    }
  }
}
function begin(mode, destination = "setup") {
  s = {
    mode,
    method,
    grade: 2,
    date: "",
    format: 1,
  };
  go(destination);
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
 <div class="way"><div><select id="way" onchange="s.method=method=this.value;save('rv.method',method);save('rv.session',s);this.nextElementSibling.textContent=t(methods[method][1])">${Object.entries(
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
 <div id="targetPlan" aria-live="polite">${targetPlan(s.grade)}</div><div class="plan-fields"><div><label for="date">${t("Дата экзамена|Емтихан күні|Exam date")}</label><input type="date" id="date" min="${today()}" value="${s.date}" onchange="s.date=this.value;save('rv.session',s)"></div><div><label for="format">${t("Формат практики|Практика түрі|Practice format")}</label><select id="format" onchange="s.format=Number(this.value);save('rv.session',s)"><option value="0">${t("Короткий ответ|Қысқа жауап|Short answer")}</option><option value="1" ${s.format ? "selected" : ""}>${t("Выбор варианта|Таңдау|Multiple choice")}</option></select></div></div>`
     : "<p>" +
       t(
         "Загрузите конспект или выберите материал из библиотеки.|Конспект жүктеңіз немесе кітапханадан таңдаңыз.|Upload notes or pick something from your library.",
       ) +
       "</p>"
 }
 <div class="advance">${act("upload", "К материалам|Материалдарға өту|Materials")}</div>`;
}
const screens = { setup, upload };
function finish() {
  s = null;
  save("rv.session", null);
  go("home");
}
function back() {
  go(page === "upload" ? "setup" : "home");
}
document.addEventListener("click", (e) => {
  let a = e.target.closest("[data-a]")?.dataset.a;
  if (!a) return;
  fx("tap");
  if (["motion", "sound", "w:fx"].includes(a))
    return toggleSetting(a, e.target.closest("button"));
  if (a.startsWith("study:")) return studyCommand(a.split(":").slice(1));
  if (a.startsWith("sub:")) return subAction(a.split(":").slice(1));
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
        proMenu() +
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
          ? t("Озвучка занятия|Сабақ дауысы|Lesson voice")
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
  if (a.startsWith("new") && s)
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
    "Закрепи ключевые понятия на примерах и попробуй применить их по памяти.|Мысалдармен бекітіп, есте сақтағаныңды қолдан.|Use examples to remember key ideas and apply them from memory.",
  ],
  teach: [
    "Объяснить|Түсіндіру|Explain",
    "Разберём, как работает каждый шаг и почему он важен.|Әр қадамның себебін талдаймыз.|Understand why each step works.",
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
  return `<section class="lesson"><h2 class="prompt">${rich(prompt)}</h2>${!reveal ? "<p>" + t(methods[method][1]) + "</p>" : ""}
 <textarea maxlength="1200" id="own" oninput="course.note=this.value" placeholder="${t("Моя версия…|Менің жауабым…|My take…")}">${esc(c.note || "")}</textarea>
 <small>${t("Черновик исчезнет после перехода к практике.|Бұл жазбаны тек сіз көресіз. Сақталмайды.|Private scratchpad. Not saved.")}</small>
 ${chunks
   .slice(0, deskStep)
   .map(
     (text, i) =>
       `<article class="panel step ${i === 2 ? "bad" : ""}"><div class="row"><b><em class="nstep">0${i + 1}</em>${t(labels[i])}</b>${btn("w:listen:" + i, pen("play", 15) + t("Слушать|Тыңдау|Listen"), "")}</div><div class="notes">${rich(text)}</div><button class="discussStep" data-section="${i}">${t("Разобрать этот шаг|Осы қадамды талдау|Explore this step")} ↗</button></article>`,
   )
   .join("")}
 ${end ? "<p><b>" + esc(c.check || t("Как бы вы объяснили это другу?|Досыңызға қалай түсіндіресіз?|How would you explain this to a friend?")) + "</b></p>" + act("w:next", c.size ? "К теории|Теорияға өту|Start theory" : "К практике|Практикаға өту|Practice") : act("w:reveal", deskStep === 0 ? "Открыть объяснение|Түсіндірмені ашу|Show explanation" : labels[deskStep])}</section>`;
}
function studyOptions(c, content) {
  return content;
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
  if (page === "course") go("home");
  else patchHome();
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
  btn(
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
  note.textContent = userMessage(msg);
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
async function playText(text, control, done) {
  if (!done) stopTalk();
  silence();
  const seq = voiceVersion;
  if (!text) return;
  const words = text
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, "($1) / ($2)")
    .replace(/\\(times|cdot)/g, " × ")
    .replace(/[$\{}]/g, "");
  const chunks =
    words
      .match(/[\s\S]{1,1600}(?:\s|$)|[\s\S]{1,1600}/gu)
      ?.filter((x) => x.trim()) ?? [];
  if (!chunks.length) return done?.();
  let part = 0;
  const beginVoice = () => {
    if (seq === voiceVersion) audioControl(control, "speaking");
  };
  const endVoice = () => {
    if (seq !== voiceVersion) return;
    resetAudioControl();
    if (++part < chunks.length) {
      speakPart();
      return;
    }
    done?.();
  };
  async function speakPart() {
    const text = chunks[part];
    if (me?.voice) {
      try {
        audioControl(control, "waiting");
        const blob = await api("/voice", { text: text.slice(0, 1800) });
        if (seq !== voiceVersion) return;
        if (player) URL.revokeObjectURL(player.src);
        player = new Audio(URL.createObjectURL(blob));
        player.onplaying = beginVoice;
        player.onended = endVoice;
        await player.play();
        return;
      } catch (e) {
        if (seq !== voiceVersion) return;
        if (player) player.onended = null;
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
      resetAudioControl();
      stopTalk();
      notice(t("Нет доступного голоса|Дауыс жоқ|Voice unavailable"));
    }
  }
  return speakPart();
}
async function work(fn, label, inline = false) {
  if (busy) return;
  busy = true;
  const box = document.createElement("div");
  box.className = "waitLine";
  box.setAttribute("role", "status");
  box.innerHTML = "<p></p>";
  box.querySelector("p").textContent =
    label || t("Секунду…|Бір сәт…|One moment…");
  const showWait = setTimeout(() => document.body.append(box), 350);
  const sheet = inline === true && main.querySelector(".sheet");
  if (sheet) sheet.setAttribute("aria-busy", "true");
  else if (!inline) main.inert = dlg.inert = true;
  try {
    await fn(box.querySelector("p"));
  } catch (e) {
    notice(e.message);
  } finally {
    busy = false;
    clearTimeout(showWait);
    box.remove();
    if (sheet) sheet.removeAttribute("aria-busy");
    else if (!inline) main.inert = dlg.inert = false;
  }
}
function profilePanel() {
  if (!me) return authPanel(false);
  popup(
    "Мой профиль|Профиль|My profile",
    `<div class="panel profileInfo"><b>${esc(me.email)}</b><p>${me.plan.toUpperCase()} · ${me.files.length} / ${me.cap} ${t("файлов|файл|files")}</p><progress value="${me.files.length}" max="${me.cap}"></progress><small>Free · 5 &nbsp; / &nbsp; Pro · 20</small></div>` +
      proMenu() +
      btn("w:library", t("Мои файлы|Файлдарым|My files"), "choice") +
      btn("w:past", t(historyLabel), "choice") +
      btn("w:logout", t("Выйти|Шығу|Sign out"), "choice"),
  );
}
function authPanel(signup, forPro = false) {
  popup(
    signup ? signupLabel : loginLabel,
    `<form id="auth"><label for="email">Email</label><input required type="email" maxlength="254" autocomplete="email" id="email"><label for="password">${t("Пароль|Құпиясөз|Password")} · 8+</label><input required type="password" minlength="8" maxlength="128" autocomplete="${signup ? "new" : "current"}-password" id="password"><button class="action">${t(signup ? signupLabel : loginLabel)} ${ic("arrow")}</button></form>` +
      btn(
        forPro
          ? signup
            ? "sub:auth"
            : "sub:signup"
          : signup
            ? "w:account"
            : "w:signup",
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
        authPanel(false, forPro);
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
      dlg.close();
      if (page === "home") patchHome();
      else render();
      if (forPro) proPanel();
      fx("win");
    });
  };
}
function upload() {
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
      btn("w:signup", t(signupLabel))
    );

  const full = me.files.length >= me.cap;
  const onlyGaps = gaps || !me.ai;
  const format =
    !onlyGaps && s.code
      ? t("Написание кода|Код жазу|Write code")
      : onlyGaps
        ? t("Заполнить пропуски|Бос орынды толтыру|Fill in the blanks")
        : t(
            s.format
              ? "Выбор варианта|Таңдау|Multiple choice"
              : "Короткий ответ|Қысқа жауап|Short answer",
          );
  const plan = s.mode
    ? me.revision
      ? `${grades[s.grade]} · ${format}`
      : t(
          "Короткий пробник · 12 заданий|Қысқа сынақ · 12 тапсырма|Short mock · 12 questions",
        )
    : t(
        "Быстрое повторение · 5 вопросов|Жылдам қайталау · 5 сұрақ|Quick review · 5 questions",
      );
  return `<h1>${t("Мои материалы|Материалдарым|My materials")}</h1>
  <div class="fileQuota"><strong>${me.plan.toUpperCase()} <span>·</span> ${me.files.length} / ${me.cap} ${t("файлов|файл|files")}</strong>
  ${btn("sub:open", planLabel() + pen("go", 16), "linkBtn")}</div>
  <div class="panel drop" ondragover="event.preventDefault()" ondrop="event.preventDefault();loadFiles(event.dataTransfer.files)">
  ${ic("upload", 32)}<input type="file" id="file" accept=".pdf,.pptx,.docx,.txt,.md,.py,.js,.ts,.cpp,.java,.c,.cs,.go,.rs,.kt,.sql,.html,.css,.php,.rb,.swift" multiple hidden onchange="loadFiles(this.files)">
  <div><strong>${t(full ? "Лимит файлов достигнут|Файл шегіне жеттіңіз|File limit reached" : "Перетащи файлы сюда|Файлдарды осында апар|Drop files here")}</strong>
  <small>PDF · PPTX · DOCX · TXT · MD · ${t("код|код|code")} &nbsp; ≤ 15 MB</small></div>
  ${full ? (me.plan === "pro" ? `<span class="quotaHint">${t("Удали файл, чтобы добавить новый|Жаңа файл қосу үшін біреуін өшір|Remove a file to add another")}</span>` : btn("sub:open", t("До 20 с Pro|Pro · 20 файл|Get 20 with Pro"), "soft")) : btn("pick", t("Добавить файлы|Файл қосу|Add files"), "soft")}</div>
  ${me.files.map((f) => `<div class="doc" data-file-id="${f.id}"><label><input type="checkbox" ${selected.has(f.id) ? "checked" : ""} onchange="this.checked?selected.add('${f.id}'):selected.delete('${f.id}');updateChoice()"><span>${esc(f.name)}<small>${f.chars} ${t("символов|таңба|characters")}${f.pictures ? " · " + t("Иллюстраций|Сурет|Images") + " " + f.pictures : ""}${f.truncated ? " · " + t("Загружена часть файла|Файл толық емес|Partial import") : ""} · <span class="expires" data-expires="${f.expires}">${expiryLabel(f.expires)}</span></small></span></label><button data-a="w:delete:file:${f.id}" aria-label="${t("Удалить|Жою|Delete")} ${esc(f.name)}">×</button></div>`).join("")}
  <div class="ttl">${pen("history", 18)}<span>${t("Файлы хранятся 36 часов. Конспекты и результаты останутся в истории.|Файлдар 36 сағат сақталады. Нәтижелер тарихта қалады.|Files expire after 36 hours. Notes and results stay in history.")}</span></div>
  <section class="sessionOptions">
  <div class="optionLine"><div><small>${t("План занятия|Сабақ жоспары|Session plan")}</small><strong>${plan}</strong></div>${btn("back", t("Изменить|Өзгерту|Edit"), "linkBtn")}</div>
  ${me.ai ? `<div class="modeSwitch" role="group" aria-label="${t("Вид занятия|Сабақ түрі|Session type")}"><button data-a="w:lesson" aria-pressed="${!gaps}">${t("Полный урок|Толық сабақ|Full lesson")}</button><button data-a="w:gaps" aria-pressed="${gaps}">${t("Заполнить пропуски|Бос орындар|Fill gaps")}</button></div>` : ""}
  ${!onlyGaps && me.revision >= 5 ? `<label class="codeToggle"><input type="checkbox" id="codeMode" ${s.code ? "checked" : ""} onchange="s.code=this.checked;save('rv.session',s);patchUpload()"><span>${t("Практика с написанием кода|Код жазу жаттығуы|Practice writing code")}<small>${t("Для исходного кода включается автоматически.|Код файлында автоматты түрде қосылады.|Automatic for source files.")}</small></span></label>` : ""}
  <p class="modeCaption">${onlyGaps ? t("Восстанови слова по тексту. В коротких файлах задания могут повторяться.|Мәтіндегі сөздерді қалпына келтіріңіз.|Restore missing words. Short texts can repeat.") : t("Текст и иллюстрации выбранных файлов будут переданы модели для разбора и создания задач. Удали личные данные и ключи из файлов.|Таңдалған мәтін мен суреттер модельге жіберіледі. Жеке деректерді өшіріңіз.|Text and images are sent to the model. Remove personal data and credentials.")}</p></section>
  <div class="createLine"><small id="chosen" role="status">${choiceLabel()}</small>
   <button class="action" data-a="w:create" ${uploading || building || !selected.size || selected.size > me.cap ? "disabled" : ""}>${t("Создать занятие|Сабақ жасау|Create lesson")}${ic("arrow")}</button></div>`;
}
function choiceLabel() {
  if (!selected.size)
    return t(
      "Выбери хотя бы один файл|Кемінде бір файл таңдаңыз|Choose at least one file",
    );
  if (selected.size > me.cap)
    return t("Оставь не больше|Ең көбі|Select up to") + " " + me.cap;
  return (
    t("Выбрано файлов|Таңдалған файлдар|Files selected") + " · " + selected.size
  );
}
function updateChoice() {
  document.getElementById("chosen").textContent = choiceLabel();
  document.querySelector('[data-a="w:create"]').disabled =
    uploading || building || !selected.size || selected.size > me.cap;
}
function loadFiles(files) {
  return queueFiles(files);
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
  theory: "Теория|Теория|Theory",
  applied: "Практикум|Практикум|Application",
  correction: "Работа над ошибками|Қателерді талдау|Review mistakes",
  build: "Следующий блок|Келесі бөлім|Next set",
  diag: "Диагностика|Диагностика|Diagnostic",
  read: "Разбор темы|Тақырып|Walkthrough",
  practice: "Практика|Практика|Practice",
  feedback: "Разбор|Талдау|Review",
  ready: "Пробник|Сынақ|Mock exam",
  exam: "Пробник|Сынақ|Mock exam",
  result: "Итог занятия|Қорытынды|Results",
};
function rowFeedback(r, i, open = false) {
  return `<details ${open ? "open" : ""} data-row="${i}" class="panel ${r.ok ? "good" : "bad"}"><summary>${course.stage === "feedback" ? course.count : i + 1}. ${r.ok ? "✓" : "×"} ${esc(r.topic)}${r.hint ? " · " + t("с подсказкой|көмекпен|assisted") : ""}</summary><p>${rich(r.question)}</p><p>${t("Ваш ответ|Жауабыңыз|Your answer")} · ${esc(r.value || "—")}</p><b>${t("Верный ответ|Дұрыс жауап|Correct answer")} · ${rich(r.answer)}</b><p>${rich(r.reason)}</p><small>${esc(r.source)}</small><br>${btn("w:say:" + i, pen("play", 15) + t("Озвучить|Тыңдау|Listen"))} <button class="askRow" data-focus="${i}">${t("Обсудить решение|Шешімді талқылау|Discuss solution")} ↗</button></details>`;
}
screens.course = () => {
  const c = course,
    stage = c.stage,
    rows = c.rows || [];
  const weak = [
    ...new Set(rows.filter((r) => !r.ok || r.hint).map((r) => r.topic)),
  ];
  const header = `<h1>${t(c.size && stage === "ready" ? "Теория пройдена|Теория аяқталды|Theory passed" : stages[stage])}</h1><small>${esc(c.title)}${c.mode ? " · " + esc(c.grade) : ""}</small>`;
  if (c.flow === 5) return studyScreen(c, header);
  if (c.size && ["correction", "build", "ready"].includes(stage))
    return header + checkpoint(c);
  if (stage === "read")
    return (
      header +
      (c.size
        ? planLine(c)
        : c.mode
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
      `<div class="score">${c.points} / ${c.total} <span>${pen("mark", 20)} +${rows.reduce((n, r) => n + (r.ok ? (r.hint ? 5 : 10) : 0), 0)} XP</span></div>${c.size ? resultLine(c) : c.mode ? "<b>" + t(stages.exam) + " · " + rows.slice(-4).filter((r) => r.ok).length + "/4</b>" : ""}<p>${weak.length ? t("Темы для повторения|Қайталау тақырыптары|Topics to review") + " · " + esc(weak.join(", ")) : t("Попробуйте новую тему завтра.|Ертең жаңа тақырыпты көріңіз.|Try a new topic tomorrow.")}</p>` +
      rows.map((r, i) => rowFeedback(r, i)).join("") +
      (dueCards().length
        ? act("w:repeat", "Повторить ошибки|Қателерді қайталау|Review mistakes")
        : "") +
      act("home", home) +
      btn("quote", t("Цитата дня|Күн сөзі|Daily quote"))
    );
  return (
    header +
    `<div class="row"><h2>${c.count - c.start + 1} / ${c.end - c.start}</h2>${c.size ? `<small>${t("Порог|Шек|Target")} · ${Math.ceil((c.target * c.size) / 100)} / ${c.size}</small>` : ""}<b id="clock"></b></div><progress value="${c.count - c.start}" max="${c.end - c.start}"></progress><h2 class="prompt">${rich(c.question)}</h2>` +
    studyOptions(
      c,
      c.options
        ? c.options
            .map((v, i) =>
              btn(
                "w:answer:" + i,
                "<b>" + String.fromCharCode(65 + i) + "</b> " + rich(v),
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
  if (course.stage === "feedback" && sound && !live)
    playText(course.rows[0].reason);
}
function showCourse(data) {
  const same =
    page === "course" &&
    course?.id === data.id &&
    course.flow === 5 &&
    data.flow === 5 &&
    tutorBox;
  deskStep = 0;
  course = data;
  selectedChapter = Math.max(0, (data.chapters?.length || 1) - 1);
  course.expiry = Date.now() + course.left * 1000;
  me.courses = [course, ...me.courses.filter((x) => x.id !== course.id)];
  page = "course";
  if (same) {
    dlg.close();
    return patchCourse();
  }
  render();
  scrollTo(0, 0);
}
function advance(action, value = "") {
  const original = course;
  if (building)
    return notice(t("Подготовка уже идёт.|Дайындалуда.|Already working."));
  if (
    course.flow === 5 &&
    (action === "chapter" ||
      (action === "next" && (course.stage === "read" || course.another)))
  ) {
    return runLesson({ action, value, version: course.version }, course);
  }
  work(
    async () => {
      const data = await api(
        "/course/" + course.id,
        {
          action,
          value,
          version: course.version,
          op: operationId(),
        },
        "POST",
        { recover: me.revision >= 5.1, long: true },
      );
      if (page !== "course" || course !== original) {
        if (me)
          me.courses = me.courses.map((c) => (c.id === data.id ? data : c));
        if (page === "home") patchHome();
        return;
      }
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
    },
    action === "chapter"
      ? t("Разбираю следующую часть…|Келесі бөлім…|Reading next section…")
      : course.flow === 5 &&
          action === "next" &&
          (course.stage === "read" || course.another)
        ? t(
            "Составляю задачи с решениями…|Есептер дайындауда…|Writing exercises…",
          )
        : course.coding && action === "answer"
          ? t("Проверяю код…|Кодты тексеру…|Reviewing code…")
          : course.stage === "build"
            ? t(
                "Готовим следующий блок…|Келесі бөлім дайындалуда…|Preparing the next set…",
              )
            : null,
    true,
  );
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
  if (a === "reveal") {
    revealNotes();
    syncFigure();
    return;
  }
  if (a === "listen") {
    stopTalk();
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
    if (page === "upload") return;
    if (!s || s.page !== "upload") return begin(0, "upload");
    return go("upload");
  }
  if (a === "gaps" || a === "lesson") {
    gaps = a === "gaps";
    return patchUpload();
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
    stopTalk();
    if ((player && !player.paused) || window.speechSynthesis?.speaking)
      return silence();
    return playText(
      key === "notes" ? course.summary : course.rows[+key].reason,
    );
  }
  if (a === "next" || a === "hint" || a === "answer")
    return advance(a, a === "answer" ? course.options[+key] : "");
  if (a === "create" && selected.size) return startLesson();
  if (a === "create" && !selected.size)
    return notice(
      t("Отметьте хотя бы один файл.|Файлды таңдаңыз.|Select a file first."),
    );
  dlg.close();
  work(async () => {
    if (a === "logout") {
      stopJobs();
      wipeStudio();
      leaveCall();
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
      if (key === "course") forgetChat(id);
      if (course?.id === id) {
        course = null;
        go("home");
      } else if (page === "upload") patchUpload();
      else patchHome();
      if (key === "course") past();
      return;
    }
    if (a === "open") return showCourse(await api("/course/" + key));
  });
}
render();
if (location.protocol !== "file:")
  api("/session")
    .then((user) => {
      if (!user.signedIn || me || busy) return;
      me = user;
      gaps = false;
      if (page === "home") patchHome();
      else if (!dlg.open && page === "upload") patchUpload();
      else syncChrome();
    })
    .catch((e) => notice(e.message));
else
  notice(
    t(
      "Открой сайт по ссылке.|Сайтты сілтеме арқылы ашыңыз.|Open the site using its web address.",
    ),
  );
