// The server returns a validated lesson. Reveal text locally and keep formulas intact.
function writeText(root, selector, skip) {
  if (!root || !canMove()) return;
  const nodes = [...root.querySelectorAll(selector)],
    queue = [];
  for (const el of nodes) {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walk.nextNode()))
      if (
        !node.parentElement.closest(".katex,button,svg") &&
        node.data.trim()
      ) {
        queue.push({ node, full: node.data });
        node.data = "";
      }
  }
  if (!queue.length) return;
  const start = performance.now(),
    speed = Math.max(
      0.13,
      queue.reduce((n, v) => n + v.full.length, 0) / 14000,
    );
  let i = 0,
    done = 0,
    ended = false;
  const finish = () => {
    ended = true;
    for (; i < queue.length; i++) queue[i].node.data = queue[i].full;
    if (skip) skip.hidden = true;
    root.removeAttribute("aria-busy");
  };
  root.setAttribute("aria-busy", "true");
  if (skip) {
    skip.hidden = false;
    skip.onclick = finish;
  }
  function frame(time) {
    if (ended || !root.isConnected) return;
    if (!canMove()) return finish();
    let remaining = Math.floor((time - start) * speed) - done;
    while (i < queue.length && remaining >= 0) {
      const { node, full } = queue[i];
      node.data = full.slice(0, remaining);
      if (remaining < full.length) break;
      remaining -= full.length;
      done += full.length;
      i++;
    }
    if (i >= queue.length) finish();
    else requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
function sourceArt(p) {
  if (!p) return "";
  return `<figure class="original" data-file="${esc(p.file)}" data-slot="${p.slot}"><figcaption>${esc(p.name)} · ${p.page}</figcaption></figure>`;
}
async function fillArt(root) {
  const nodes = [...root.querySelectorAll(".original:not([data-ready])")];
  if (!nodes.length) return;
  nodes.forEach((n) => (n.dataset.ready = "1"));
  const refs = nodes.map((n) => ({
    file: n.dataset.file,
    slot: Number(n.dataset.slot),
  }));
  try {
    const { pictures } = await api("/pictures", { refs: refs.slice(0, 12) });
    for (const node of nodes) {
      if (!node.isConnected) continue;
      const p = pictures.find(
        (p) => p.file === node.dataset.file && p.slot === +node.dataset.slot,
      );
      if (!p) {
        node.remove();
        continue;
      }
      const button = document.createElement("button"),
        img = new Image();
      button.type = "button";
      img.alt = node.innerText;
      img.src = "data:image/jpeg;base64," + p.data;
      button.setAttribute(
        "aria-label",
        t("Увеличить рисунок|Суретті үлкейту|Zoom image"),
      );
      button.append(img);
      node.prepend(button);
      button.onclick = () => {
        if (dlg.contains(button)) {
          img.classList.toggle("expanded");
          return;
        }
        popup(
          "Иллюстрация|Сурет|Source image",
          `<img class="zoomed" src="${img.src}" alt=""><small>${esc(p.name)} · ${p.page}</small>`,
        );
        dlg.classList.add("zoomDialog");
      };
      node.dataset.until = p.expires;
    }
  } catch {
    nodes.forEach((n) => n.remove());
  }
}
setInterval(
  () =>
    document.querySelectorAll(".original[data-until]").forEach((n) => {
      if (+n.dataset.until <= fileTime()) n.remove();
    }),
  5000,
);
let selectedChapter = 0;
function chapterPage(c) {
  const ch = c.chapters[selectedChapter],
    last = c.chapters.length - 1;
  if (!ch) return "";
  const { source } = ch;
  const range =
    source.first === source.last
      ? source.first
      : source.first + "–" + source.last;
  const pages = t(
    /\.pptx$/i.test(source.name)
      ? "Слайд|Слайд|Slide"
      : /\.pdf$/i.test(source.name)
        ? "Стр.|Бет|Page"
        : "Фрагмент|Үзінді|Part",
  );
  const navigation = `<div class="partTabs"><span>${t("Часть|Бөлім|Part")} ${selectedChapter + 1} / ${c.parts}</span>
 <button type="button" class="skipPrint" hidden>${t("Показать сразу|Бірден көрсету|Show all")}</button>
 ${c.chapters.length > 1 ? `<select aria-label="${t("Раздел|Бөлім|Chapter")}" id="partSelect">${c.chapters.map((v, i) => `<option value="${i}" ${i === selectedChapter ? "selected" : ""}>${i + 1}. ${esc(v.title)}</option>`).join("")}</select>` : ""}</div>`;
  const nextPart =
    selectedChapter < last
      ? act(
          "study:part:" + (selectedChapter + 1),
          "Читать дальше|Жалғастыру|Read on",
        )
      : c.chapters.length < c.parts
        ? act(
            "study:chapter",
            "Разобрать следующую часть|Келесі бөлім|Explain next part",
          )
        : act("w:next", "К задачам|Есептерге|Start practice");
  return `<section class="reader">${navigation}<h2>${esc(ch.title)}</h2><small>${esc(source.name)} · ${pages} ${pages === t("Фрагмент|Үзінді|Part") ? source.i + 1 : range}</small>
 <div class="explain">${ch.sections
   .map(
     (
       m,
       i,
     ) => `<article class="step"><div class="row"><b><em>${String(i + 1).padStart(2, "0")}</em> ${esc(m.heading)}</b>${btn("study:voice:" + i, pen("play", 15) + t("Слушать|Тыңдау|Listen"), "listenPart")}</div>
 ${sourceArt(m.picture)}<div class="prose">${rich(m.body)}</div>${m.code ? `<pre><code>${esc(m.code)}</code></pre>` : ""}
 <button class="discussStep" data-section="${i}">${t("Разобрать подробнее|Толығырақ|Go deeper")} ↗</button></article>`,
   )
   .join("")}</div>
 <div class="studyNav">${selectedChapter ? btn("study:part:" + (selectedChapter - 1), ic("back") + t("Назад|Артқа|Back"), "linkBtn") : ""}${nextPart}</div></section>`;
}
function studyAnswer(row, i) {
  const code = course.coding,
    feedback = course.stage === "feedback";
  const format = (v) => (code ? `<pre><code>${esc(v)}</code></pre>` : rich(v));
  return `<details data-row="${i}" class="answerCard ${row.ok ? "good" : "bad"}" ${feedback ? "open" : ""}><summary>${row.ok ? "✓" : "×"} &nbsp; ${esc(row.topic)} · ${feedback ? course.count : i + 1}</summary>
 <p>${rich(row.question)}</p>${feedback ? sourceArt(row.picture) : ""}
 <small>${t("Ваш ответ|Жауабыңыз|Your answer")}</small><div>${format(row.value)}</div>
 ${row.review ? `<p class="review">${rich(row.review)}</p>` : ""}
 <h3>${t(code ? "Пример решения|Шешім үлгісі|Reference solution" : "Правильный ответ|Дұрыс жауап|Correct answer")}</h3>
 <div class="keyAnswer">${format(row.answer)}</div>
 <div class="prose">${rich(row.reason)}</div>
 <small>${esc(row.source)}${row.tries > 1 ? " · " + t("Попыток|Әрекет|Attempts") + " " + row.tries : ""}</small>
 <div class="replyTools">${btn("w:say:" + i, pen("play", 15) + t("Слушать|Тыңдау|Listen"), "linkBtn")}<button data-focus="${i}" class="linkBtn">${t("Обсудить решение|Талдау|Discuss solution")} ↗</button></div></details>`;
}
function studyScreen(c, header) {
  const remaining = c.total - c.count;
  if (c.stage === "read")
    return (
      header +
      (c.local
        ? `<div class="prose">${rich(c.summary)}</div>${act("w:next", "К задачам|Есептерге|Start practice")}`
        : chapterPage(c))
    );
  if (c.stage === "feedback")
    return (
      header +
      studyAnswer(c.rows[0], 0) +
      `<div class="studyNav">${btn("study:retry", t(c.coding ? "Переписать код|Кодты қайта жазу|Rewrite code" : "Решить ещё раз|Қайта шешу|Try again"), "soft")}${act("w:next", remaining ? "Дальше|Келесі|Next" : "К итогам|Нәтиже|See results")}</div>`
    );
  if (c.stage === "result")
    return (
      header +
      `<div class="score">${c.points} / ${c.total}</div>
 <p>${c.mode ? t("Цель|Мақсат|Target") + " " + esc(c.grade) + " · " + Math.ceil((c.total * c.target) / 100) + " / " + c.total + " · " : ""}${Math.round((100 * c.points) / c.total)}%</p>
 ${c.chapters.length ? `<details class="savedNotes"><summary>${t("Вернуться к конспекту|Конспект|Review notes")}</summary>${c.chapters.map((ch) => `<h3>${esc(ch.title)}</h3>${ch.sections.map((m) => `<b>${esc(m.heading)}</b><p class="prose">${rich(m.body)}</p>${m.code ? "<pre>" + esc(m.code) + "</pre>" : ""}`).join("")}`).join("")}</details>` : ""}
 ${c.rows.map(studyAnswer).join("")}<div class="studyNav">${dueCards().length ? act("w:repeat", "Повторить ошибки|Қайталау|Review mistakes") : ""}${btn("home", t(home))}</div>`
    );
  const input = c.coding
    ? `<form id="editor"><label for="program">${t("Твой код|Сенің кодың|Your code")} · ${t("Попытка|Әрекет|Attempt")} ${c.tries}</label>
 <textarea id="program" required autocomplete="off" autocapitalize="off" autocorrect="off" maxlength="6000" spellcheck="false" rows="9">${esc(c.starter || "")}</textarea>
 <small>${t("Наставник проверит логику и синтаксис без запуска кода. Не вставляйте пароли или ключи.|Код іске қосылмай тексеріледі. Құпия деректерді енгізбеңіз.|Review checks logic and syntax without running code. Never include credentials.")}</small>
 <button class="action">${t(c.tries > 1 ? "Сдать повторно|Қайта тапсыру|Resubmit" : "Проверить код|Кодты тексеру|Check code")}${ic("arrow")}</button></form>`
    : c.options
      ? c.options
          .map((v, i) =>
            btn(
              "w:answer:" + i,
              "<b>" + String.fromCharCode(65 + i) + "</b> " + rich(v),
              "choice option",
            ),
          )
          .join("")
      : `<form id="written"><label for="response">${t("Краткий ответ|Қысқа жауап|Short answer")}</label><input id="response" autocomplete="off" required maxlength="500"><button class="action">${t("Ответить|Жауап беру|Submit")}</button></form>`;
  return (
    header +
    `<section class="exercise"><div class="countLine"><b>${c.count + 1} / ${c.total}</b><progress value="${c.count}" max="${c.total}"></progress>${c.chapters.length ? btn("study:notes:0", t("Конспект|Жазба|Notes"), "linkBtn") : ""}</div><h2 class="prompt">${rich(c.question)}</h2>${sourceArt(c.picture)}${input}
 ${c.hint ? `<p class="hint">${esc(c.hint)}</p>` : btn("w:hint", t("Подсказка|Көмек|Hint"), "linkBtn hintLink")}</section>`
  );
}
function initStudy(animate = true) {
  const root = main.querySelector(".sheet");
  fillArt(root);
  const selection = root.querySelector("#partSelect");
  if (selection)
    selection.onchange = () => studyCommand(["part", selection.value]);
  const ch = course.chapters?.[selectedChapter];
  if (ch && course.stage === "read" && ch.figure) {
    const blocks = root.querySelectorAll(".step");
    if (!root.querySelector(".original") || ch.figure.kind !== "steps")
      blocks[blocks.length - 1].append(modelView(ch.figure));
  }
  if (animate)
    writeText(
      root,
      ".explain .prose,.explain pre,.answerCard[open] .prose,.answerCard[open] .review",
      root.querySelector(".skipPrint"),
    );
  const editor = root.querySelector("#editor");
  if (editor) {
    const field = editor.querySelector("textarea");
    field.oninput = () => (course.starter = field.value);
    field.onkeydown = (e) => {
      if (e.key === "Tab" && !e.shiftKey) {
        e.preventDefault();
        field.setRangeText(
          "    ",
          field.selectionStart,
          field.selectionEnd,
          "end",
        );
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        editor.requestSubmit();
      }
    };
    editor.onsubmit = (e) => {
      e.preventDefault();
      if (field.value.trim()) advance("answer", field.value);
    };
  }
}
function studyCommand([name, index]) {
  if (name === "notes") {
    const ch = course.chapters[+index];
    if (!ch) return;
    popup(
      "Конспект|Жазба|Study notes",
      `<h3>${esc(ch.title)}</h3>
      <small>${esc(ch.source.name)}</small>
      ${ch.sections.map((m) => `<h4>${esc(m.heading)}</h4>${sourceArt(m.picture)}<p class="prose">${rich(m.body)}</p>${m.code ? "<pre>" + esc(m.code) + "</pre>" : ""}`).join("")}
      <div class="studyNav">${+index ? btn("study:notes:" + (+index - 1), t("Назад|Артқа|Back")) : ""}${+index + 1 < course.chapters.length ? act("study:notes:" + (+index + 1), next) : act("close", "К задаче|Есепке|Back to task")}</div>`,
    );
    dlg.classList.add("reviewNotes");
    fillArt(dlg);
    return;
  }
  if (name === "part") {
    selectedChapter = +index;
    course.noPrint = true;
    render();
    window.scrollTo(0, 0);
    return;
  }
  if (name === "voice") {
    stopTalk();
    const node = main.querySelector('[data-a="study:voice:' + index + '"]');
    if (node.matches(".speaking,.waiting")) return silence();
    return playText(
      course.chapters[selectedChapter].sections[index].body,
      node,
    );
  }
  if (name === "chapter" || name === "retry") advance(name);
}
