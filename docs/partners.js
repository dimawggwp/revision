// Study partners. Keep room state separate from personal lessons and offline history.
const pairLabel = "Вместе|Бірге|Together",
  duoTitle = "Учимся вместе|Бірге оқимыз|Study together";
const pairLang = ["Русский", "Қазақша", "English"];
let lobby = null,
  room = null,
  queryText = "",
  polling = false,
  resync = false,
  studyGen = 0,
  searchTimer,
  lastSync = 0;
function clearPairs() {
  lobby = room = null;
  queryText = "";
  studyGen++;
  lastSync = 0;
  clearTimeout(searchTimer);
}
function fileTime() {
  return me?.serverTime
    ? me.serverTime + (performance.now() - me.observedAt) / 1000
    : Date.now() / 1000;
}
function expiryLabel(ts) {
  const min = Math.max(0, Math.ceil((ts - fileTime()) / 60));
  return (
    t("До удаления|Жойылуына дейін|Expires in") +
    " · " +
    Math.floor(min / 60) +
    t(" ч | сағ | h ") +
    (min % 60) +
    t(" мин| мин| min")
  );
}
async function refreshFiles() {
  if (!me || page !== "upload" || busy || dlg.open || document.hidden) return;
  const before = me;
  try {
    const update = await api("/me");
    if (before !== me || busy || page !== "upload" || dlg.open) return;
    const changed =
      JSON.stringify(update.files) !== JSON.stringify(me.files) ||
      update.cap !== me.cap;
    me = update;
    for (const id of selected)
      if (!me.files.some((f) => f.id === id)) selected.delete(id);
    if (changed) render();
  } catch (e) {
    if (!me) go("home");
    notice(e.message);
  }
}
setInterval(() => {
  if (document.hidden) return;
  document
    .querySelectorAll(".expires")
    .forEach((e) => (e.textContent = expiryLabel(+e.dataset.expires)));
  if (!busy && !dlg.open && me?.files.some((f) => f.expires <= fileTime())) {
    const gone = me.files.filter((f) => f.expires <= fileTime());
    gone.forEach((f) => selected.delete(f.id));
    me.files = me.files.filter((f) => !gone.includes(f));
    if (page === "upload" && !busy && !dlg.open) render();
  }
}, 5000);
setInterval(refreshFiles, 30000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    refreshFiles();
    syncStudy(true);
  }
});
function pairRoute() {
  return btn(
    "pair:home",
    '<span class="number">03</span><span class="routeText"><strong>' +
      t("Учиться вместе|Бірге оқу|Study together") +
      ' <span class="pendingNum"></span></strong><small>' +
      t(
        "Найти напарника и решить задания вдвоём|Серіктес тауып, бірге дайындалу|Find a partner and solve questions together",
      ) +
      "</small></span>" +
      pen("go", 32),
    "route",
  );
}
function duoArt() {
  return (
    '<div class="twins" aria-hidden="true"><img src="mask.svg" alt="">' +
    pen("mark", 53) +
    '<img src="mask.svg" alt=""></div>'
  );
}
function pairsHTML() {
  const title = room
    ? t("Комната на двоих|Екі адамға арналған бөлме|Study room")
    : t(duoTitle);
  const sub = room
    ? esc(room.subject)
    : t(
        "Найдите напарника по предмету. Отвечайте по отдельности и обсуждайте решения вместе.|Пән бойынша серіктес табыңыз. Жеке жауап беріп, шешімдерді бірге талқылаңыз.|Find a partner by subject. Answer independently and discuss the reasoning together.",
      );
  const heading =
    '<section class="crew"><div>' +
    btn(
      room ? "pair:home" : "home",
      ic("back") + t(room ? "К поиску|Іздеуге|Find partners" : home),
      "",
    ) +
    "<h1>" +
    title +
    "</h1><p>" +
    sub +
    "</p></div>" +
    duoArt() +
    "</section>";
  if (!apiBase)
    return (
      heading +
      '<section class="join"><h2>' +
      t(
        "Как проходит занятие вдвоём|Бірге оқу қалай өтеді|How paired study works",
      ) +
      "</h2><p>" +
      t(
        "Пригласите напарника, решите задачу по отдельности и сравните ответы в общем чате. Для встречи нужен сервер. В демоверсии можно пройти занятие самостоятельно.|Жұппен дайындалу үшін сервер қажет. Демо сабақты өзіңіз өтіп көріңіз.|Invite a partner, answer independently and discuss the solution in chat. Rooms require a server. Try a solo lesson in the demo.",
      ) +
      "</p>" +
      act("new0", "Попробовать демо|Демоны көру|Try demo") +
      "</section>"
    );
  if (!me)
    return (
      heading +
      '<section class="join"><h2>' +
      t(
        "Познакомьтесь и начните с одного вопроса|Бір сұрақтан бастаңыз|Start with one question",
      ) +
      "</h2><p>" +
      t(
        "Войдите, чтобы найти напарника. Профиль появляется в поиске только с вашего согласия. Почта и файлы скрыты.|Серіктес табу үшін кіріңіз. Пошта мен файлдар жасырын.|Sign in to find a partner. Only opt-in profiles appear in search. Emails and files stay private.",
      ) +
      "</p>" +
      act("w:account", loginLabel) +
      btn("w:signup", t(signupLabel)) +
      "</section>"
    );
  if (room)
    return (
      heading +
      `<section class="duo room"><div class="quizPane"><div class="scoreline"></div><div class="play"></div></div>
 <div class="chat"><div class="row"><h2>${t("Обсуждение|Талқылау|Discussion")}</h2>${btn("pair:safety", t("Выйти|Шығу|Leave"), "leave")}</div><div class="messages" role="log" aria-live="polite"></div>
 <form id="sendNote"><input required maxlength="600" autocomplete="off" name="note" aria-label="${t("Сообщение|Хабар|Message")}" placeholder="${t("Напишите сообщение…|Хабарлама жазыңыз…|Write a message…")}"><button aria-label="${t("Отправить|Жіберу|Send")}">${pen("skip", 23)}</button></form><small>${t("Последние 40 сообщений. Комната удаляется через 36 ч без активности.|Соңғы 40 хабарлама. Бөлме 36 сағат әрекетсіздіктен кейін жойылады.|Last 40 messages. Rooms expire after 36 hours of inactivity.")}</small></div></section>`
    );
  return (
    heading +
    `<section class="duo find"><div class="searchPane"><div class="row"><h2>${t("Поиск напарника|Серіктес іздеу|Find a partner")}</h2>${btn("pair:refresh", t("Обновить|Жаңарту|Refresh"), "refresh")}</div>
 <form id="lookup"><input autocomplete="off" type="search" maxlength="60" value="${esc(queryText)}" placeholder="${t("Предмет или псевдоним|Пән немесе лақап ат|Subject or nickname")}" aria-label="${t("Поиск|Іздеу|Search")}"><button aria-label="${t("Искать|Іздеу|Search")}">${pen("go", 22)}</button></form>
 <div id="matches"><p class="empty" role="status">${t("Ищем напарников…|Серіктестерді іздеп жатырмыз…|Finding partners…")}</p></div></div><div class="side"><div id="selfCard"></div><div id="myRooms"></div></div></section>`
  );
}
function field(label, name, value = "", max = 120, min = 1) {
  return `<label>${t(label)}<input type="text" name="${name}" minlength="${min}" maxlength="${max}" value="${esc(value)}" required autocomplete="off"></label>`;
}
function profileForm(target = "") {
  const m = lobby?.mine;
  popup(
    "Мой профиль|Менің профилім|My profile",
    `<form id="identity">${field("Псевдоним|Лақап ат|Nickname", "nickname", m?.nickname, 28, 2)}
 ${field("К чему готовитесь?|Пән|Subject", "subject", m?.subject, 60, 2)}
 <label>${t("Язык занятий|Сабақ тілі|Language")}<select name="lang">${pairLang.map((name, i) => '<option value="' + i + '" ' + ((m?.lang ?? l) === i ? "selected" : "") + ">" + name + "</option>").join("")}</select></label>
 <label class="permit"><input name="visible" type="checkbox" ${m?.visible ? "checked" : ""}>${t("Показывать в поиске 7 дней|Іздеуде 7 күн көрсету|List me for 7 days")}</label>
 <small>${t("В поиске и приглашениях видны псевдоним, предмет и язык. Не указывайте контакты. Можно приглашать, не публикуя профиль.|Іздеу мен шақыруда лақап ат, пән және тіл көрінеді. Жеке деректерді жазбаңыз.|Only nickname, subject and language appear in search and invites. Avoid contact details. You can invite without listing.")}</small><button class="action">${t(target ? "Сохранить и пригласить|Сақтау және шақыру|Save and invite" : "Сохранить|Сақтау|Save")}${pen("skip")}</button></form>`,
  );
  dlg.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    work(async () => {
      await api("/study/profile", {
        nickname: f.get("nickname"),
        subject: f.get("subject"),
        lang: +f.get("lang"),
        visible: f.has("visible"),
      });
      dlg.close();
      if (target) await sendInvite(target);
      else await reloadLobby();
    });
  };
}
function brief(x) {
  return (
    "<strong>" +
    esc(x.nickname) +
    "</strong><small>" +
    esc(x.subject) +
    " · " +
    pairLang[x.lang] +
    "</small>"
  );
}
function put(selector, html) {
  const node = document.querySelector(selector);
  if (node && node._last !== html) {
    node.innerHTML = html;
    node._last = html;
  }
}
function paintLobby() {
  if (!lobby || room || page !== "pairs") return;
  const p = lobby.mine;
  put(
    "#selfCard",
    '<div class="row"><h2>' +
      t("Мой профиль|Менің профилім|My profile") +
      "</h2></div>" +
      (p
        ? '<div class="identity">' +
          brief(p) +
          '</div><p class="status ' +
          (p.visible ? "online" : "") +
          '">' +
          t(
            p.visible
              ? "В поиске|Іздеуде|Listed"
              : "Скрыт из поиска|Іздеуден жасырын|Unlisted",
          ) +
          "</p>"
        : "<p>" +
          t(
            "Выберите псевдоним и предмет. Почта и личные файлы останутся скрыты.|Лақап ат пен пәнді таңдаңыз. Пошта мен файлдар жасырын.|Choose a nickname and subject. Email and files stay private.",
          ) +
          "</p>") +
      btn(
        "pair:edit",
        t(
          p
            ? "Изменить|Өзгерту|Edit"
            : "Создать профиль|Профиль құру|Create profile",
        ) + pen("go", 17),
        p ? "soft" : "action",
      ),
  );
  put(
    "#matches",
    lobby.people
      .map(
        (x, i) =>
          `<div class="student"><span class="stamp s${i % 3}">${esc(Array.from(x.nickname)[0].toUpperCase())}</span><div>${brief(x)}</div>${btn("pair:invite:" + x.handle, t("Пригласить|Шақыру|Invite") + pen("go", 15), "invite")}</div>`,
      )
      .join("") ||
      '<p class="empty">' +
        t(
          "Пока совпадений нет. Опубликуйте профиль или попробуйте другой предмет.|Әзірге ешкім табылмады. Профильді жариялаңыз немесе басқа пәнді таңдаңыз.|No matches yet. List your profile or try a different subject.",
        ) +
        "</p>",
  );
  put(
    "#myRooms",
    "<h2>" +
      t("Мои встречи|Кездесулерім|My sessions") +
      "</h2>" +
      (lobby.rooms
        .map((r) => {
          const active = r.status === "active";
          return (
            '<div class="meeting"><small>' +
            t(
              active
                ? "Комната открыта|Бөлме ашық|Room open"
                : r.incoming
                  ? "Вас приглашают|Сізді шақырады|Incoming invitation"
                  : "Ждём ответа|Жауап күтеміз|Sent",
            ) +
            "</small>" +
            brief(r) +
            '<div class="row">' +
            (active
              ? act("pair:open:" + r.id, "Войти|Кіру|Enter")
              : (r.incoming
                  ? act("pair:accept:" + r.id, "Принять|Қабылдау|Accept")
                  : "") +
                btn(
                  "pair:close:" + r.id,
                  t(
                    r.incoming
                      ? "Отклонить|Бас тарту|Decline"
                      : "Отменить|Болдырмау|Cancel",
                  ),
                  "leave",
                ) +
                (r.incoming
                  ? btn(
                      "pair:block:" + r.id,
                      t("Блокировать|Бұғаттау|Block"),
                      "leave",
                    )
                  : "")) +
            "</div></div>"
          );
        })
        .join("") ||
        "<small>" +
          t(
            "Здесь появятся приглашения и комнаты.|Шақырулар мен бөлмелер осында көрінеді.|Invitations and rooms will appear here.",
          ) +
          "</small>"),
  );
}
function initPairs() {
  if (!me) return;
  if (room) {
    paintRoom(true);
    document.querySelector("#sendNote").onsubmit = (e) => {
      e.preventDefault();
      const input = e.target.elements.note;
      const value = input.value.trim();
      if (value)
        work(async () => {
          await updateRoom({ action: "message", text: value });
          input.value = "";
          setTimeout(() => input.focus(), 0);
        });
    };
  } else {
    const f = document.querySelector("#lookup");
    f.oninput = () => {
      queryText = f.querySelector("input").value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => syncStudy(true), 300);
    };
    f.onsubmit = (e) => {
      e.preventDefault();
      syncStudy(true);
    };
    paintLobby();
    syncStudy(true);
  }
  tween(document.querySelector(".duo"), [
    { opacity: 0.2, translate: "0 8px" },
    { opacity: 1, translate: "0 0" },
  ]);
}
function quizHTML(g) {
  const options = me.courses.filter((c) => c.stage === "result");
  if (!g || g.index === g.total)
    return `<div class="startRound">
 <div class="eyebrow">${pen("mark", 24)}${t(g ? "Итог раунда|Раунд қорытындысы|Round complete" : "Совместная практика|Бірлескен жаттығу|Shared practice")}</div>
 <h2>${t(g ? "Ещё один раунд?|Тағы бір раунд па?|Another round?" : "С чего начнём?|Неден бастаймыз?|Where to start?")}</h2>
 <p>${t("Задайте свой вопрос или выберите пять вопросов из пройденного занятия. Разбор откроется после двух ответов.|Өз сұрағыңызды жазыңыз немесе өткен сабақтан бес сұрақты алыңыз. Жауап екеуіңіз таңдаған соң ашылады.|Write a question or share five from a finished session. See the explanation once both have answered.")}</p>
 ${btn("pair:write", t("Составить вопрос|Сұрақ құру|Write a question") + pen("go", 24), "roundAction")}
 ${options.length ? btn("pair:choose", t("Выбрать занятие|Сабақ таңдау|Choose a session") + pen("go", 24), "roundAction") : "<small>" + t("Завершите личное занятие по файлу, чтобы делиться вопросами.|Сұрақтармен бөлісу үшін жеке сабақты аяқтаңыз.|Finish a personal file lesson to share its questions.") + "</small>"}</div>`;
  const answered = g.mine !== null,
    done = g.correct !== undefined;
  return `<div class="eyebrow">${pen("mark", 22)}${t("Вопрос|Сұрақ|Question")} ${g.index + 1} / ${g.total}</div><h2 class="duoQ">${esc(g.question)}</h2>
 ${g.options.map((x, i) => `<button class="choice option ${done && i === g.correct ? "right" : i === g.mine ? "chosen" : ""}" ${answered ? "disabled" : ""} data-a="pair:answer:${i}"><b>${String.fromCharCode(65 + i)}</b><span>${esc(x)}</span>${done && i === g.correct ? " ✓" : ""}</button>`).join("")}
 ${done ? '<div class="outcome">' + face(g.mine === g.correct) + "<strong>" + t("Ваш ответ|Жауабыңыз|Your answer") + " · " + String.fromCharCode(65 + g.mine) + "<br>" + t("Напарник|Серіктес|Partner") + " · " + String.fromCharCode(65 + g.answers[1 - room.side]) + "</strong><p>" + esc(g.reason) + "</p></div>" + act("pair:next", g.index + 1 === g.total ? "Итоги|Қорытынды|Results" : next) : '<p class="status">' + t(answered ? "Вы ответили. Ждём напарника.|Серіктесті күтеміз.|Waiting for your partner." : g.ready ? "Напарник ответил. Ваш ход.|Серіктес жауап берді. Кезек сізде.|Your partner answered. Your turn." : "Выберите один вариант.|Бір нұсқаны таңдаңыз.|Choose one answer.") + "</p>"}`;
}
function paintRoom(fresh = false) {
  const g = room.game;
  put(
    ".scoreline",
    room.names
      .map(
        (x, i) =>
          "<span>" +
          esc(x) +
          (i === room.side ? " · " + t("вы|сіз|you") : "") +
          "</span>",
      )
      .join("<strong>" + (g?.score.join(" : ") || "0 : 0") + "</strong>"),
  );
  const panel = document.querySelector(".play");
  const key = JSON.stringify(g) || "empty";
  if (fresh || panel.dataset.last !== key) {
    panel.innerHTML = quizHTML(g);
    panel.dataset.last = key;
    unfold(panel);
  }
  const box = document.querySelector(".messages");
  const list = room.messages;
  const keep =
    fresh ||
    box.scrollHeight - box.scrollTop - box.clientHeight < 70 ||
    list.at(-1)?.side === room.side;
  put(
    ".messages",
    list
      .map(
        (m) =>
          '<div class="' +
          (m.side === room.side ? "my" : "other") +
          '"><small>' +
          esc(room.names[m.side]) +
          " · " +
          new Date(m.time * 1000).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }) +
          "</small><p>" +
          esc(m.text) +
          "</p></div>",
      )
      .join("") ||
      '<p class="empty">' +
        t(
          "Обсудите тему или договоритесь, кто задаст первый вопрос. Не отправляйте личные данные.|Тақырыпты талқылаңыз. Жеке ақпарат жібермеңіз.|Agree on a topic or who goes first. Keep personal details private.",
        ) +
        "</p>",
  );
  if (keep) box.scrollTop = box.scrollHeight;
}
async function reloadLobby() {
  const gen = studyGen,
    filter = queryText;
  const result = await api("/study/lobby?q=" + encodeURIComponent(filter));
  if (gen !== studyGen || queryText !== filter || page !== "pairs" || room)
    return;
  lobby = result;
  paintLobby();
}
function enterRoom(data) {
  room = data;
  studyGen++;
  dlg.close();
  render();
  scrollTo(0, 0);
}
async function updateRoom(payload) {
  const id = room.id;
  const res = await api("/study/room/" + id, payload);
  if (room?.id === id && page === "pairs" && res.rev > room.rev) {
    room = res;
    paintRoom();
  }
}
async function sendInvite(handle) {
  await api("/study/invite", { handle });
  await reloadLobby();
  notice(t("Приглашение отправлено|Шақыру жіберілді|Invitation sent"));
}
async function syncStudy(force = false) {
  if (!me || document.hidden || (!force && busy)) return;
  if (polling) {
    if (force) resync = true;
    return;
  }
  const stamp = Date.now(),
    screen = page,
    gen = studyGen;
  if (
    !force &&
    stamp - lastSync < (page === "pairs" ? (room ? 2500 : 9000) : 24000)
  )
    return;
  if (!["pairs", "home"].includes(screen)) return;
  polling = true;
  lastSync = stamp;
  try {
    if (screen === "home") {
      const res = await api("/study/count");
      if (page === "home" && gen === studyGen)
        document
          .querySelectorAll(".pendingNum")
          .forEach((x) => (x.textContent = res.count || ""));
    } else if (room) {
      const id = room.id,
        data = await api("/study/room/" + id);
      if (
        page === "pairs" &&
        gen === studyGen &&
        room?.id === id &&
        data.rev > room.rev
      ) {
        room = data;
        paintRoom();
      }
    } else await reloadLobby();
  } catch (e) {
    if (!me) {
      clearPairs();
      go("home");
    } else if (gen === studyGen && page === "pairs") {
      if (room && e.status === 404) {
        room = null;
        studyGen++;
        render();
      }
      notice(e.message);
    }
  } finally {
    polling = false;
    if (resync) {
      resync = false;
      syncStudy(true);
    }
  }
}
setInterval(() => syncStudy(), 1000);
function pairCommand(action, key) {
  if (action === "home") {
    room = null;
    studyGen++;
    dlg.close();
    go("pairs");
    return;
  }
  if (!me) return authPanel(false);
  if (action === "refresh")
    return work(async () => {
      await reloadLobby();
      notice(t("Список обновлён|Тізім жаңартылды|List refreshed"), 1200);
    });
  if (action === "edit") return profileForm();
  if (action === "invite") {
    if (!lobby?.mine) return profileForm(key);
    return work(() => sendInvite(key));
  }
  if (action === "open" || action === "accept")
    return work(async () => {
      const data = await api(
        "/study/room/" + key,
        action === "open" ? undefined : { action },
      );
      if (data.status === "active") enterRoom(data);
    });
  if (action === "safety")
    return popup(
      "Закрыть комнату?|Бөлмені жабу керек пе?|Close the room?",
      "<p>" +
        t(
          "Вопросы и переписка удалятся у обоих. Чтобы вернуться позже, перейдите к поиску. Блокировка запрещает новые приглашения.|Сұрақтар мен хаттар екеуіңізде де жойылады. Кейін оралу үшін іздеуге өтіңіз.|Questions and messages will be removed for both. Go back to search to keep this room. Blocking prevents future invitations.",
        ) +
        "</p>" +
        act(
          "pair:close:" + room.id,
          "Закрыть комнату|Бөлмені жабу|Close room",
        ) +
        btn("pair:block:" + room.id, t("Заблокировать|Бұғаттау|Block")),
    );
  if (action === "block")
    return popup(
      "Заблокировать?|Бұғаттау керек пе?|Block this partner?",
      "<p>" +
        t(
          "Профили будут скрыты друг от друга. Отменить блокировку через сайт нельзя.|Екі профиль бір-бірінен жасырылады. Сайтта кері қайтару мүмкін емес.|Your profiles will be hidden from each other. You cannot undo this on the website.",
        ) +
        "</p>" +
        act("pair:confirmBlock:" + key, "Заблокировать|Бұғаттау|Block"),
    );
  if (action === "close" || action === "confirmBlock")
    return work(async () => {
      await api("/study/room/" + key, {
        action: action === "close" ? "close" : "block",
      });
      dlg.close();
      room = null;
      lobby = null;
      studyGen++;
      go("pairs");
      await reloadLobby();
    });
  if (action === "write") {
    popup(
      "Свой вопрос|Өз сұрағым|Your question",
      `<form id="composeQuiz">
  ${field("Вопрос|Сұрақ|Question", "question", "", 300)}
  ${field("Верный ответ|Дұрыс жауап|Correct answer", "right")}
  ${field("Другой вариант|Басқа нұсқа|Other choice", "wrong")}
  <label>${t("Пояснение после ответа|Жауаптан кейінгі түсінік|Explanation after answering")}<textarea name="reason" maxlength="300"></textarea></label>
  <button class="action">${t("Задать обоим|Екеуіне де қою|Ask both")}${pen("go")}</button></form>`,
    );
    dlg.querySelector("form").onsubmit = (e) => {
      e.preventDefault();
      const fields = Object.fromEntries(new FormData(e.target));
      work(async () => {
        await updateRoom({ action: "start", ...fields });
        dlg.close();
      });
    };
    return;
  }
  if (action === "choose")
    return popup(
      "Из истории|Тарихтан|From history",
      me.courses
        .filter((c) => c.stage === "result")
        .map((c) =>
          btn(
            "pair:preview:" + c.id,
            esc(c.title) + " " + pen("go", 16),
            "choice",
          ),
        )
        .join(""),
    );
  if (action === "preview")
    return work(async () => {
      const d = await api("/study/preview/" + key);
      popup(
        "Что увидит напарник|Серіктес не көреді|What will be shared",
        "<p>" +
          t(
            "Проверьте все вопросы и пояснения. В них могут быть цитаты из файла. Сам файл и личная история останутся закрыты.|Сұрақтар мен түсініктемелерді тексеріңіз. Файлдың өзі мен тарихыңыз жабық.|Check all questions and explanations for excerpts. Your files and personal history stay private.",
          ) +
          "</p>" +
          d.items
            .map(
              (q, i) =>
                '<details class="panel"><summary>' +
                (i + 1) +
                ". " +
                esc(q.question) +
                "</summary><p>" +
                q.options
                  .map((o, j) => (j === q.correct ? "✓ " : "") + esc(o))
                  .join("<br>") +
                "</p>" +
                esc(q.reason) +
                "</details>",
            )
            .join("") +
          act(
            "pair:share:" + key,
            "Поделиться и начать|Бөлісу және бастау|Share and start",
          ),
      );
    });
  if (action === "share")
    return work(async () => {
      await updateRoom({ action: "start", cid: key });
      dlg.close();
    });
  if (action === "answer" || action === "next") {
    const { round, index } = room.game;
    return work(() => updateRoom({ action, round, index, choice: +key || 0 }));
  }
}
