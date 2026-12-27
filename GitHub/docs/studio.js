function rich(value) {
  return String(value ?? "")
    .split(/(\$[^$\n]{1,500}\$)/g)
    .map((text, i) => {
      if (i % 2 === 0 || !window.katex) return esc(text);
      try {
        return katex.renderToString(text.slice(1, -1), {
          throwOnError: true,
          trust: false,
          maxExpand: 200,
          maxSize: 12,
          strict: "ignore",
        });
      } catch {
        return esc(text);
      }
    })
    .join("");
}
function planLine(c) {
  return `<div class="planLine"><span>${t("Теория|Теория|Theory")} <b>${c.size}</b></span><span>${t("Практика|Практика|Practice")} <b>${c.size}</b></span><span>${t("Порог|Шек|Target")} <b>${c.target}%</b></span></div>`;
}
function targetPlan(i) {
  if (!me || me.revision >= 5) {
    const size = (me?.sizes || [10, 15, 20, 25, 30, 40])[i] * 2,
      goal = (me?.targets || [60, 65, 75, 80, 90, 95])[i];
    return `<div class="planLine"><span>${t("Задач|Есептер|Tasks")} <b>${size}</b></span><span>${t("Цель|Мақсат|Target")} <b>${Math.ceil((size * goal) / 100)} / ${size}</b></span></div><small>${t("Сначала подробный разбор, затем задачи с решениями.|Алдымен талдау, содан кейін есептер.|Detailed explanation first, then worked problems.")}</small>`;
  }
  if (me && !me.revision)
    return t(
      "Сейчас доступен короткий пробник из 12 заданий.|12 тапсырма бар.|A short 12-question test is available.",
    );
  const size = (me?.sizes || [10, 15, 20, 25, 30, 40])[i],
    target = (me?.targets || [60, 65, 75, 80, 90, 95])[i];
  return (
    planLine({ size, target }) +
    `<small>${t("В каждом блоке нужно верных ответов|Әр бөлімдегі дұрыс жауап саны|Correct answers needed per section")} · ${Math.ceil((size * target) / 100)} / ${size}</small>`
  );
}
document.addEventListener("input", (e) => {
  if (e.target.id === "grade")
    document.getElementById("targetPlan").innerHTML = targetPlan(
      +e.target.value,
    );
});
function checkpoint(c) {
  const retry = c.stage === "correction",
    n = c.size;
  if (c.stage === "build") {
    const pos = c.count % n;
    return (
      `<h2>${t(stages[c.count < n ? "theory" : "applied"])} · ${pos + 1}–${Math.min(n, pos + 10)} / ${n}</h2><p>${t("Ответы сохранены. Подготовим следующие задания по материалам занятия.|Жауаптар сақталды. Келесі тапсырмаларды дайындаймыз.|Your answers are saved. Generate the next set from this lesson.")}</p>` +
      act(
        "w:next",
        "Подготовить задания|Тапсырмаларды дайындау|Generate questions",
      )
    );
  }
  return (
    `<div class="score">${c.theoryScore} / ${n} <span>${t("Попытка|Әрекет|Attempt")} ${c.attempt}</span></div>
 <p>${t("Порог по теории|Теория шегі|Theory threshold")} · ${Math.ceil((c.target * n) / 100)} / ${n} (${c.target}%)</p>
 <h2>${t(retry ? "Разберите ошибки и повторите тест|Қателерді талдап, қайта тапсырыңыз|Review mistakes and retry" : "Дальше — практика|Келесі — практика|Practice is next")}</h2>
 <p>${t(retry ? "Вопросы и варианты перемешаются. Для перехода к практике нужно пройти порог.|Сұрақтар мен нұсқалар араласады. Практикаға өту үшін шектен өтіңіз.|Questions and choices will be shuffled. Pass theory to unlock practice." : "После каждого ответа вы увидите решение. Повторная сдача практики не требуется.|Әр жауаптан кейін шешімді көресіз. Қайта тапсыру қажет емес.|Review the solution after every answer. No practice retake required.")}</p>` +
    c.rows.map((r, i) => (r.ok ? "" : rowFeedback(r, i))).join("") +
    act(
      "w:next",
      retry
        ? "Повторить теорию|Қайта тапсыру|Retry theory"
        : "Перейти к практике|Практикаға өту|Continue to practice",
    )
  );
}
function resultLine(c) {
  const passed = c.appliedScore * 100 >= c.size * c.target;
  return `<div class="planLine"><span>${t(stages.theory)} <b>${c.theoryScore}/${c.size}</b></span><span>${t(stages.practice)} <b>${c.appliedScore}/${c.size}</b></span><span>${esc(c.grade)} · ${c.target}%</span></div>
 <h2>${t(passed ? "Цель на тренировке достигнута|Мақсат орындалды|Practice target reached" : "Закрепите практику|Практиканы қайталаңыз|Review your practice")}</h2><p>${t("Попыток по теории|Теория әрекеттері|Theory attempts")} · ${c.attempt}. ${t("Результат относится к этому занятию. Оценка на экзамене может отличаться.|Нәтиже тек осы сабаққа қатысты.|This result only measures this session.")}</p>`;
}
const chatThreads = new Map();
let tutorBox = null,
  live = null,
  recognizer = null;
function forgetChat(id) {
  chatThreads.delete(id);
}
function wipeStudio() {
  leaveStudio();
  chatThreads.clear();
}
function leaveStudio() {
  stopTalk();
  tutorBox = null;
}
function stopTalk() {
  const wasLive = live;
  live = null;
  if (recognizer) {
    recognizer.onend = recognizer.onerror = recognizer.onresult = null;
    recognizer.abort();
    recognizer = null;
  }
  if (wasLive) silence();
  if (tutorBox) voiceStatus("");
}
function voiceStatus(msg) {
  if (!tutorBox) return;
  const mic = tutorBox.mic;
  mic.setAttribute("aria-pressed", String(!!live));
  mic.querySelector("span").textContent = live
    ? t("Стоп|Тоқтату|Stop")
    : t("Голосом|Дауыспен|Talk");
  tutorBox.status.textContent = msg;
}
function listenTurn(ctx) {
  if (!live || tutorBox !== ctx || ctx.pending || recognizer) return;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    stopTalk();
    notice(
      t(
        "Этот браузер не поддерживает распознавание речи. Доступны текст и озвучка.|Мәтін мен дыбыстау қолжетімді.|Speech recognition unavailable. Use text and playback.",
      ),
    );
    return;
  }
  let received = false;
  try {
    const r = (recognizer = new SR());
    r.lang = ["ru-RU", "kk-KZ", "en-US"][course.lang];
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e) => {
      if (recognizer !== r || !live) return;
      const hit = e.results[e.resultIndex];
      ctx.field.value = hit[0].transcript.slice(0, 1200);
      if (hit.isFinal && !received) {
        received = true;
        recognizer = null;
        r.stop();
        askTutor(ctx, ctx.field.value, true);
      }
    };
    r.onerror = () => {
      if (recognizer === r) {
        stopTalk();
        voiceStatus(
          t(
            "Не удалось услышать вопрос. Проверьте разрешение на микрофон и распознавание речи.|Микрофонға рұқсатты тексеріңіз.|Check microphone and speech permissions.",
          ),
        );
      }
    };
    r.onend = () => {
      if (recognizer === r && !received) stopTalk();
    };
    r.start();
    voiceStatus(
      t(
        "Слушаю. После ответа микрофон включится снова.|Тыңдап тұрмын. Микрофон қайта қосылады.|Listening. The mic will resume after my reply.",
      ),
    );
  } catch {
    stopTalk();
    notice(
      t(
        "Проверьте разрешение на микрофон.|Микрофон рұқсатын тексеріңіз.|Check microphone access.",
      ),
    );
  }
}
function talkText(data) {
  return [data.intro, ...data.steps, data.answer, data.check].join(" ");
}
function drawMessage(ctx, m) {
  const el = document.createElement("section");
  el.className = m.who;
  if (m.who === "student") el.textContent = m.text;
  else {
    const d = m.data;
    el.innerHTML = `<p>${rich(d.intro)}</p><ol>${d.steps.map((x) => "<li>" + rich(x) + "</li>").join("")}</ol>
  <div class="finalAnswer"><b>${t("Ответ|Жауап|Answer")}</b> ${rich(d.answer)}</div><p>${rich(d.check)}</p>
  <button class="readReply">${pen("play", 15)} ${t("Озвучить|Тыңдау|Listen")}</button>`;
    if (d.picture) {
      el.querySelector("ol").after(
        document.createRange().createContextualFragment(sourceArt(d.picture)),
      );
      fillArt(el);
    } else if (d.figure)
      el.querySelector("ol").after(modelView(d.figure, true));
    const b = el.querySelector(".readReply");
    b.onclick = () => {
      if (b === voiceButton) {
        stopTalk();
        silence();
      } else playText(m.data.spoken || m.text, b);
    };
  }
  ctx.log.append(el);
  if (ctx.log.children.length > 19) ctx.log.firstElementChild.remove();
  return el;
}
async function askTutor(ctx, question, byVoice = false) {
  const text = question.trim();
  if (!text || ctx.pending || ctx !== tutorBox) return;
  if (!byVoice) {
    stopTalk();
    silence();
  }
  const { thread, log } = ctx;
  const history = thread
    .slice(-8)
    .map((m) => ({ who: m.who, text: m.text.slice(0, 1800) }));
  ctx.pending = true;
  ctx.field.value = "";
  ctx.send.disabled = true;
  ctx.mic.disabled = !byVoice;
  const msg = { who: "student", text };
  drawMessage(ctx, msg);
  thread.push(msg);
  log.scrollTop = log.scrollHeight;
  voiceStatus(t("Разбираю вопрос…|Талдап жатырмын…|Working through it…"));
  const liveText = document.createElement("div");
  liveText.className = "streamAnswer";
  log.append(liveText);
  const task = sessionTask();
  try {
    const data = await api(
      "/tutor",
      {
        op: operationId(),
        id: course.id,
        index: ctx.index,
        chapter: selectedChapter,
        section: ctx.section ?? (course.flow === 5 ? 0 : deskStep - 1),
        question: text,
        history,
      },
      "POST",
      {
        ...task,
        long: true,
        recover: me.revision >= 5.1,
        retry: () => {
          liveText.textContent = "";
          if (tutorBox === ctx)
            voiceStatus(t("Переподключаюсь…|Қайта қосылу…|Reconnecting…"));
        },
        delta: (piece) => {
          if (ctx !== tutorBox) return;
          const follow =
            log.scrollHeight - log.scrollTop - log.clientHeight < 65;
          liveText.textContent += piece;
          if (follow) log.scrollTop = log.scrollHeight;
          if (!byVoice) voiceStatus("");
        },
      },
    );
    liveText.remove();
    const m = { who: "tutor", data, text: talkText(data) };
    thread.push(m);
    if (thread.length > 16) thread.splice(0, thread.length - 16);
    if (ctx !== tutorBox) return;
    const el = drawMessage(ctx, m);
    if (me.revision < 5.1) writeText(el, "p,li,.finalAnswer");
    tween(
      el,
      [
        { opacity: 0, transform: "translateX(-10px)" },
        { opacity: 1, transform: "none" },
      ],
      320,
    );
    stagger(el.querySelectorAll("li"));
    log.scrollTop +=
      el.getBoundingClientRect().top - log.getBoundingClientRect().top - 12;
    voiceStatus("");
    if (byVoice && live === ctx) {
      voiceStatus(
        t("Озвучиваю решение…|Жауапты оқимын…|Reading the solution…"),
      );
      playText(m.data.spoken || m.text, el.querySelector(".readReply"), () => {
        if (live === ctx) setTimeout(() => listenTurn(ctx), 350);
      });
    }
  } catch (e) {
    if (tutorBox === ctx) {
      stopTalk();
      voiceStatus(e.message);
      if (!ctx.field.value) ctx.field.value = text;
    }
  } finally {
    liveText.remove();
    task.close();
    ctx.pending = false;
    ctx.send.disabled = false;
    ctx.mic.disabled = false;
  }
}
function mountStudio() {
  const sheet = main.querySelector(".sheet");
  syncFigure();
  if (
    !["read", "result", "correction", "feedback", "practice"].includes(
      course.stage,
    )
  )
    return;
  const layout = document.createElement("div");
  layout.className = "workshop";
  sheet.before(layout);
  const side = document.createElement("div");
  side.setAttribute("role", "complementary");
  side.className = "mentor";
  layout.append(sheet, side);
  const starters = [
    t(
      "Покажи полный пример решения с ответом|Толық шешімін көрсет|Show a worked example",
    ),
    t("Объясни проще|Қарапайым түсіндір|Simplify this"),
  ];
  side.innerHTML = `<div class="mentorHead"><h2>${t("Разберём вместе|Бірге талдайық|Study partner")}</h2>
 <button type="button" class="talk" aria-pressed="false"><svg width="17" height="20" viewBox="0 0 20 24" stroke="currentColor" stroke-width="2" fill="none"><rect x="7" y="2" width="6" height="12" rx="3"/><path d="M3 10a7 7 0 0 0 14 0M10 17v5M6 22h8"/></svg><span></span></button></div>
 <div class="mentorLog" role="log" aria-live="polite"><div class="starter"><small>${t("Сейчас|Қазір|Now")} &nbsp; / &nbsp; ${t(stages[course.stage])}</small>
 <p>${t("На каком шаге остановимся? Могу разобрать пример или объяснить, откуда взялся ответ.|Қай қадамды талдаймыз? Мысал келтіріп, жауабын түсіндіремін.|Which step should we explore? I can work through an example or explain the answer.")}</p></div></div>
 <div class="mentorTools">${starters.map((x, i) => `<button type="button" data-starter="${i}">${x} ↗</button>`).join("")}</div>
 <div class="tutorStatus" role="status"></div>
 <form class="ask"><input required maxlength="1200" aria-label="${t("Вопрос|Сұрақ|Question")}" autocomplete="off" placeholder="${t("Спросить по теме…|Сұрақ қойыңыз…|Ask about this topic…")}"><button aria-label="${t("Отправить|Жіберу|Send")}">${pen("go", 18)}</button></form>
 <small class="whisper">${t("Сверяйте ответы с материалами. Голос распознаёт браузер.|Жауаптарды тексеріңіз. Дауысты браузер таниды.|Check answers against your notes. Speech is recognized by the browser.")}</small>`;
  if (!chatThreads.has(course.id)) chatThreads.set(course.id, []);
  const ctx = (tutorBox = {
    thread: chatThreads.get(course.id),
    log: side.querySelector(".mentorLog"),
    status: side.querySelector(".tutorStatus"),
    mic: side.querySelector(".talk"),
    field: side.querySelector("input"),
    send: side.querySelector(".ask button"),
    index: course.count - 1,
  });
  ctx.thread.forEach((m) => drawMessage(ctx, m));
  ctx.log.scrollTop = ctx.log.scrollHeight;
  voiceStatus("");
  ctx.mic.onclick = () => {
    if (live) {
      stopTalk();
      return;
    }
    silence();
    live = ctx;
    listenTurn(ctx);
  };
  side.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    askTutor(ctx, ctx.field.value);
  };
  side
    .querySelectorAll("[data-starter]")
    .forEach(
      (b) => (b.onclick = () => askTutor(ctx, starters[+b.dataset.starter])),
    );
  bindAnswerDiscussion(sheet, side, ctx);
  sheet.addEventListener("click", (e) => {
    const step = e.target.closest("[data-section]");
    if (!step || ctx.pending) return;
    ctx.section = +step.dataset.section;
    side.scrollIntoView({
      behavior: canMove() ? "smooth" : "instant",
      block: "nearest",
    });
    askTutor(
      ctx,
      t(
        "Поясни на примере этот шаг|Осы қадамды мысалмен түсіндір|Explain this step with an example",
      ) +
        " · " +
        step.closest(".step").querySelector(".row b").textContent,
    );
  });
  const jump = document.createElement("button");
  jump.className = "jumpTutor";
  jump.textContent = t("Открыть чат ↗|Чатқа өту ↗|Open chat ↗");
  jump.onclick = () => {
    side.scrollIntoView({ block: "start" });
    ctx.field.focus({ preventScroll: true });
  };
  sheet.prepend(jump);
  tween(
    side,
    [
      { opacity: 0.15, transform: "translateX(20px)" },
      { opacity: 1, transform: "none" },
    ],
    360,
  );
}
window.addEventListener("pagehide", stopTalk);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopTalk();
});

function bindAnswerDiscussion(sheet, side, ctx) {
  sheet.querySelectorAll("[data-focus]").forEach(
    (b) =>
      (b.onclick = () => {
        if (ctx.pending) return;
        ctx.index =
          course.stage === "feedback" ? course.count - 1 : +b.dataset.focus;
        side.scrollIntoView({
          behavior: canMove() ? "smooth" : "instant",
          block: "nearest",
        });
        askTutor(
          ctx,
          t(
            "Разбери по шагам моё решение задания|Тапсырманы қадамдап талда|Explain my solution to question",
          ) +
            " №" +
            (ctx.index + 1),
        );
      }),
  );
}
