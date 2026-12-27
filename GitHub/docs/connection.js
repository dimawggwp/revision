// Public Supabase URL + publishable key only. The service key never reaches the page.
const projectPath = new URL(".", document.baseURI).pathname;
const apiBase = revisionProject.url + "/functions/v1/revision";
const authClient = window.revisionClient(
  revisionProject.url,
  revisionProject.publishable,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey:
        "revision:" + new URL(revisionProject.url).hostname + ":" + projectPath,
      storage: window.sessionStorage,
    },
  },
);
function userMessage(text) {
  if (
    typeof text !== "string" ||
    /supabase|revision|gemini|token|jwt|elevenlabs|turn\b|HTTP \d|apikey|\bSQL\b|\bAPI\b|[а-я] ключ|настройки функции|установку схемы|сервисный ключ|failed to fetch|networkerror|load failed|typeerror/i.test(
      text,
    )
  )
    return t(
      "Не получилось выполнить действие. Попробуй ещё раз чуть позже.|Кейінірек қайталап көріңіз.|Please try again shortly.",
    );
  return text;
}
function apiFailure(text, status = 0) {
  const err = new Error(userMessage(text));
  err.status = status;
  return err;
}
function authError(error) {
  if (error.status === 429)
    return apiFailure(
      t(
        "Слишком много попыток. Попробуйте позже.|Әрекет тым көп. Кейін қайталаңыз.|Too many attempts. Try later.",
      ),
      429,
    );
  if (!error.status || error.status >= 500)
    return apiFailure(
      t(
        "Проверь подключение к интернету.|Желіні тексеріңіз.|Check your connection.",
      ),
    );
  return apiFailure(
    t(
      "Проверьте почту, пароль и подтверждение адреса.|Пошта мен құпиясөзді тексеріңіз.|Check your email, password and confirmation link.",
    ),
    error.status,
  );
}
function uploadPacket(payload, headers, onUpload, signal) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", apiBase);
    xhr.timeout = 65000;
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    const stop = () => xhr.abort();
    signal.addEventListener("abort", stop, { once: true });
    xhr.onloadend = () => signal.removeEventListener("abort", stop);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onUpload(e.loaded, e.total);
    };
    xhr.upload.onload = () => onUpload(1, 1);
    xhr.onload = () =>
      resolve(new Response(xhr.responseText, { status: xhr.status }));
    xhr.onabort =
      xhr.onerror =
      xhr.ontimeout =
        () => reject(new TypeError("network"));
    xhr.send(payload);
  });
}
async function readPacket(response, notify) {
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let pending = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split("\n");
      pending = lines.pop();
      if (done && pending) lines.push(pending);
      for (const line of lines) {
        if (!line.trim()) continue;
        const packet = JSON.parse(line);
        if (packet.status)
          throw apiFailure(
            packet.detail ||
              t(
                "Не удалось завершить подготовку. Повтори попытку.|Қайта көріңіз.|Please try again.",
              ),
            packet.status,
          );
        if (packet.delta) notify(packet.delta);
        if (packet.result) return packet.result;
      }
      if (done) throw new TypeError("stream ended");
    }
  } finally {
    reader.releaseLock();
  }
}
async function callEdge(path, method, data, session, opts = {}) {
  const headers = {
    apikey: revisionProject.publishable,
    Authorization: "Bearer " + session.access_token,
    "Content-Type": "application/json",
  };
  const body = JSON.stringify({ method, path, data, stream: !!opts.delta });
  const safe = method === "GET" || opts.recover;
  for (let i = 0; ; i++) {
    if (opts.signal?.aborted) throw new DOMException("Stopped", "AbortError");
    const ctrl = new AbortController(),
      stop = () => ctrl.abort();
    opts.signal?.addEventListener("abort", stop, { once: true });
    const timer = setTimeout(
      stop,
      opts.delta || opts.long
        ? 134000
        : path === "/voice"
          ? 54000
          : opts.upload
            ? 70000
            : 32000,
    );
    try {
      const res = opts.upload
        ? await uploadPacket(body, headers, opts.upload, ctrl.signal)
        : await fetch(apiBase, {
            method: "POST",
            credentials: "omit",
            redirect: "error",
            cache: "no-store",
            headers,
            body,
            signal: ctrl.signal,
          });
      if (res.ok && res.headers.get("content-type")?.includes("ndjson"))
        return await readPacket(res, opts.delta);
      return await decodeResponse(res, path);
    } catch (err) {
      if (opts.signal?.aborted) throw err;
      const retryable =
        err instanceof TypeError ||
        err instanceof SyntaxError ||
        err.name === "AbortError" ||
        [502, 503, 504, 524, 546].includes(err.status) ||
        (path === "/file" && err.status === 409);
      if (!safe || i >= 1 || !retryable) {
        if (!err.status)
          throw apiFailure(
            t(
              "Соединение прервалось. Попробуй ещё раз.|Байланыс үзілді.|Connection lost. Please retry.",
            ),
          );
        throw err;
      }
      opts.retry?.();
      await new Promise((r) => setTimeout(r, 1100));
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", stop);
    }
  }
}
async function decodeResponse(res, path) {
  if (res.ok && path === "/voice") return res.blob();
  const body = await res.json().catch(() => null);
  if (res.ok && body) {
    if (body.serverTime) body.observedAt = performance.now();
    return body;
  }
  if (res.status === 401)
    throw apiFailure(
      t("Войди в аккаунт снова.|Қайта кіріңіз.|Sign in again."),
      401,
    );
  if (res.status >= 500 || !body?.detail) {
    const reason =
      path === "/voice"
        ? "Озвучка пока недоступна. Попробуем голос устройства.|Дыбыстау қолжетімсіз.|Trying your device voice."
        : path === "/create"
          ? "Урок не создался. Попробуй ещё раз или выбери пропуски.|Қайта көріңіз немесе бос орындарды таңдаңыз.|Try again or choose Fill gaps."
          : path === "/membership"
            ? "Заявки временно недоступны. Попробуй позже.|Кейінірек қайталап көріңіз.|Please try again later."
            : "Не удалось выполнить действие. Попробуй ещё раз.|Қайталап көріңіз.|Try again shortly.";
    throw apiFailure(t(reason), res.status);
  }
  throw apiFailure(body.detail, res.status);
}
async function api(path, data, method = data ? "POST" : "GET", opts = {}) {
  const auth = authClient.auth;
  if (path === "/logout") {
    const { error } = await auth.signOut({ scope: "local" });
    if (error) throw authError(error);
    return {};
  }
  let session;
  if (path === "/auth") {
    const credentials = { email: data.email.trim(), password: data.password };
    const result = data.signup
      ? await auth.signUp({
          ...credentials,
          options: { emailRedirectTo: new URL(".", document.baseURI).href },
        })
      : await auth.signInWithPassword(credentials);
    if (result.error) throw authError(result.error);
    if (!result.data.session) return { confirm: true };
    session = result.data.session;
    path = "/me";
    data = undefined;
    method = "GET";
  } else {
    const result = await auth.getSession();
    if (result.error) throw authError(result.error);
    session = result.data.session;
  }
  if (!session) {
    if (path === "/session") return { signedIn: false };
    stopJobs();
    me = null;
    clearPairs();
    throw apiFailure(t("Войдите в аккаунт.|Жүйеге кіріңіз.|Sign in."), 401);
  }
  const initial = path === "/session";
  if (initial) path = "/me";
  if (data instanceof FormData) data = await readDocument(data.get("file"));
  try {
    if (opts.owner && opts.owner !== session.user.id)
      throw apiFailure("Сессия изменилась.");
    const result = await callEdge(path, method, data, session, opts);
    if (initial) result.signedIn = true;
    return result;
  } catch (error) {
    if (error.status === 401 && !opts.signal?.aborted) {
      stopJobs();
      me = null;
      clearPairs();
    }
    if (error instanceof TypeError)
      throw apiFailure(
        t(
          "Проверь подключение и повтори попытку.|Желіні тексеріңіз.|Check your connection.",
        ),
      );
    throw error;
  }
}
