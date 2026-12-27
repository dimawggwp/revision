// User-scoped operations survive in-app navigation, but never account changes.
const jobBox = document.createElement("aside");
jobBox.className = "transferRack";
document.body.append(jobBox);
let uploading = false,
  building = false,
  generationEpoch = 0;
const controllers = new Set(),
  warm = new Map();
function operationId() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
function sessionTask() {
  const control = new AbortController(),
    epoch = generationEpoch,
    owner = me?.owner;
  controllers.add(control);
  return {
    owner,
    signal: control.signal,
    valid: () =>
      epoch === generationEpoch &&
      !!me &&
      owner === me.owner &&
      !control.signal.aborted,
    close: () => controllers.delete(control),
    stop: () => control.abort(),
  };
}
function stopJobs() {
  generationEpoch++;
  controllers.forEach((c) => c.abort());
  controllers.clear();
  warm.clear();
  jobBox.replaceChildren();
  uploading = building = false;
}
function transfer(title, expand = false) {
  const el = document.createElement("section");
  el.className = "transfer";
  el.innerHTML = `<div class="jobBar"><b role="status"></b><button class="fold" aria-expanded="true" aria-label="${t("Свернуть|Жию|Minimize")}">−</button></div><div class="jobBody"><small></small><progress></progress><div class="partial"></div><div class="jobButtons"></div></div>`;
  if (expand) el.classList.add("wideJob");
  jobBox.append(el);
  const bar = el.querySelector("b"),
    label = el.querySelector("small"),
    progress = el.querySelector("progress"),
    partial = el.querySelector(".partial"),
    fold = el.querySelector(".fold");
  bar.textContent = title;
  function collapse(yes) {
    el.classList.toggle("folded", yes);
    fold.textContent = yes ? "+" : "−";
    fold.setAttribute("aria-expanded", !yes);
    fold.setAttribute(
      "aria-label",
      yes ? t("Развернуть|Ашу|Expand") : t("Свернуть|Жию|Minimize"),
    );
  }
  fold.onclick = () => collapse(!el.classList.contains("folded"));
  return {
    el,
    collapse,
    status(text, done, total) {
      label.textContent = text;
      if (total) {
        progress.max = total;
        progress.value = done;
      } else progress.removeAttribute("value");
    },
    delta(value) {
      partial.textContent += value;
    },
    retry() {
      partial.textContent = "";
      progress.removeAttribute("value");
      label.textContent = t(
        "Восстанавливаю соединение…|Қайта қосылу…|Reconnecting…",
      );
    },
    finish(text, action, caption) {
      bar.textContent = text;
      progress.remove();
      label.remove();
      partial.remove();
      collapse(false);
      fold.remove();
      const box = el.querySelector(".jobButtons");
      if (action) {
        const b = document.createElement("button");
        b.textContent = caption;
        b.onclick = () => {
          el.remove();
          action();
        };
        box.append(b);
      }
      const close = document.createElement("button");
      close.textContent = t("Закрыть|Жабу|Close");
      close.onclick = () => el.remove();
      box.append(close);
    },
  };
}
function readable(err) {
  return userMessage(
    err.message || t("Повтори попытку.|Қайта көріңіз.|Try again."),
  );
}
function syncCreate() {
  const b = main.querySelector('[data-a="w:create"]');
  if (b)
    b.disabled =
      building || uploading || !selected.size || selected.size > me.cap;
}
async function queueFiles(input) {
  const files = Array.from(input);
  if (!files.length || !me) return;
  if (uploading || building)
    return notice(
      t(
        "Дождись окончания текущей загрузки.|Жүктеуді күтіңіз.|Wait for this upload to finish.",
      ),
    );
  if (files.length > me.cap) {
    if (me.plan !== "pro") return subAction(["open"]);
    return notice(t("Слишком много файлов|Файл тым көп|Too many files"));
  }
  const task = sessionTask(),
    messages = [],
    missed = [];
  const job = transfer(
    t("Загрузка материалов|Материалдарды жүктеу|Uploading files"),
  );
  const field = main.querySelector("#file");
  if (field) field.value = "";
  uploading = true;
  syncCreate();
  let reused = 0;
  const phases = {
    unzip: "Распаковка|Ашу|Unpacking",
    pages: "Страницы|Беттер|Pages",
    pictures: "Иллюстрации|Суреттер|Images",
    upload: "Отправка|Жіберу|Uploading",
    saved: "Сохранение…|Сақтау…|Saving…",
    start: "Проверка|Тексеру|Checking",
  };
  try {
    for (const [i, file] of files.entries()) {
      if (!task.valid()) return;
      function report(stage, count, total) {
        if (!task.valid()) return;
        const fraction = total
          ? " · " +
            (["pages", "pictures"].includes(stage)
              ? count + " / " + total
              : Math.floor((count / total) * 100) + "%")
          : "";
        job.status(
          i +
            1 +
            " / " +
            files.length +
            " · " +
            file.name +
            "\n" +
            t(phases[stage]) +
            fraction,
          count,
          total,
        );
      }
      report("start");
      try {
        let doc;
        for (let attempt = 0; attempt < 2; attempt++) {
          const reading = new AbortController();
          const stop = () => reading.abort();
          task.signal.addEventListener("abort", stop, { once: true });
          let timeout;
          try {
            doc = await Promise.race([
              readDocument(file, report, me.files, reading.signal),
              new Promise((_, reject) => {
                timeout = setTimeout(() => {
                  stop();
                  reject(
                    Error(
                      t(
                        "Обработка файла заняла слишком много времени.|Уақыт бітті.|File processing timed out.",
                      ),
                    ),
                  );
                }, 60000);
              }),
            ]);
            break;
          } catch (e) {
            if (!task.valid()) return;
            if (attempt || !reading.signal.aborted) throw e;
            job.retry();
          } finally {
            clearTimeout(timeout);
            task.signal.removeEventListener("abort", stop);
          }
        }
        if (!task.valid()) return;
        if (doc.cachedId) {
          selected.add(doc.cachedId);
          reused++;
          continue;
        }
        if (me.files.length >= me.cap)
          throw Error(
            t("Лимит файлов достигнут|Файл шегіне жеттіңіз|File limit reached"),
          );
        report("upload");
        const result = await api("/file", doc, "POST", {
          ...task,
          recover: !!me.owner,
          retry: job.retry,
          upload: (loaded, total) =>
            loaded === total
              ? report("saved")
              : report("upload", loaded, total),
        });
        if (!task.valid()) return;
        me = result;
        selected.add(result.savedId || me.files.at(-1).id);
        if (result.reused) reused++;
      } catch (err) {
        if (!task.valid()) return;
        missed.push(file);
        messages.push(file.name + " · " + readable(err));
      }
    }
  } finally {
    task.close();
    if (task.valid()) {
      uploading = false;
      patchUpload();
      syncCreate();
      if (missed.length)
        job.finish(
          messages.join("\n"),
          () => queueFiles(missed),
          t("Повторить|Қайталау|Retry"),
        );
      else if (page !== "upload")
        job.finish(
          t("Файлы готовы|Дайын|Files ready"),
          () => webAction(["library"]),
          t("К материалам|Материалдар|Materials"),
        );
      else {
        job.el.remove();
        if (reused)
          notice(
            t("Уже в библиотеке|Кітапханада бар|Already in library") +
              " · " +
              reused,
            2300,
          );
      }
    } else job.el.remove();
  }
}
function prefetch(c) {
  if (!c.prepare || me?.revision < 5.1 || !me?.owner) return;
  const id = c.id + "_" + c.prepare;
  if (warm.has(id)) return;
  if (warm.size > 20) warm.delete(warm.keys().next().value);
  const task = sessionTask(),
    job = { text: "", sink: null };
  warm.set(id, job);
  const update = (text) => {
    job.text += text;
    job.sink?.(text);
  };
  job.promise = api("/prepare", { id: c.id, key: c.prepare }, "POST", {
    ...task,
    long: true,
    recover: true,
    delta: c.prepare.startsWith("ch") ? update : undefined,
    retry: () => {
      job.text = "";
      job.reset?.();
    },
  })
    .then((r) => {
      if (!r.ready) warm.delete(id);
      return r.ready;
    })
    .catch(() => {
      warm.delete(id);
      return false;
    })
    .finally(() => task.close());
}
async function runLesson(payload, source) {
  if (building || uploading || !me) return;
  const task = sessionTask(),
    startScreen = page,
    startVersion = version;
  const create = !source,
    part = create || payload.action === "chapter";
  const title = part
    ? t("Разбираю материал|Материалды талдау|Explaining your material")
    : t("Подбираю задачи|Есептерді таңдау|Preparing practice");
  const job = transfer(title, part);
  job.el.hidden = !!source;
  const showJob = source
    ? setTimeout(() => (job.el.hidden = false), 320)
    : null;
  const activeSession = s;
  const current = () =>
    task.valid() &&
    page === startScreen &&
    version === startVersion &&
    !busy &&
    !dlg.open;
  building = true;
  syncCreate();
  payload.op ??= operationId();
  const path = create ? "/create" : "/course/" + source.id;
  const key = source && source.id + "_" + source.prepare;
  const staged = warm.get(key);
  job.status(
    part
      ? t("Готовлю объяснение…|Түсіндіру…|Preparing explanation…")
      : t("Сверяю решения…|Шешімдерді тексеру…|Checking solutions…"),
  );
  try {
    if (staged) {
      job.delta(staged.text);
      staged.sink = job.delta;
      staged.reset = job.retry;
      await staged.promise;
      if (!task.valid()) return;
    }
    const data = await api(path, payload, "POST", {
      ...task,
      delta: job.delta,
      recover: me.revision >= 5.1,
      retry: job.retry,
      long: true,
    });
    if (!task.valid()) return;
    warm.delete(key);
    if (create && s === activeSession && current()) {
      s = null;
      save("rv.session", null);
    }
    me.courses = [data, ...me.courses.filter((c) => c.id !== data.id)];
    if (current() && (!source || course === source)) {
      job.el.remove();
      showCourse(data);
      if (create) fx("win");
    } else
      job.finish(
        t("Занятие готово|Сабақ дайын|Lesson ready"),
        () => webAction(["open", data.id]),
        t("Открыть|Ашу|Open"),
      );
  } catch (err) {
    if (!task.valid()) return;
    job.finish(
      readable(err),
      () => {
        if (!task.valid()) return;
        if (source && course !== source) return webAction(["open", source.id]);
        runLesson(payload, source);
      },
      t("Повторить|Қайталау|Retry"),
    );
  } finally {
    clearTimeout(showJob);
    job.el.hidden = false;
    if (staged) staged.sink = staged.reset = null;
    task.close();
    if (task.valid()) {
      building = false;
      syncCreate();
    } else job.el.remove();
  }
}
function startLesson() {
  if (!me || !s || !selected.size || selected.size > me.cap) return;
  return runLesson({
    gaps: gaps || !me.ai,
    code: !!s.code,
    method: s.method || "recall",
    files: [...selected],
    mode: s.mode,
    grade: s.grade,
    format: s.format === 1 ? 1 : 0,
    date: s.date,
    lang: l,
  });
}
