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
async function callEdge(path, method, data, session) {
  const res = await fetch(apiBase, {
    method: "POST",
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    headers: {
      apikey: revisionProject.publishable,
      Authorization: "Bearer " + session.access_token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ method, path, data }),
  });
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
async function api(path, data, method = data ? "POST" : "GET") {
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
    me = null;
    clearPairs();
    throw apiFailure(t("Войдите в аккаунт.|Жүйеге кіріңіз.|Sign in."), 401);
  }
  const initial = path === "/session";
  if (initial) path = "/me";
  if (data instanceof FormData) data = await readDocument(data.get("file"));
  try {
    const result = await callEdge(path, method, data, session);
    if (initial) result.signedIn = true;
    return result;
  } catch (error) {
    if (error.status === 401) {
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
