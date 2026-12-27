// Subscription state is returned by the authenticated service. The browser never assigns roles.
const proLabel = "Перейти на Pro|Pro-ға өту|Upgrade to Pro";
const adminLabel =
  "Управление подписками|Жазылымдарды басқару|Manage subscriptions";
const membershipTitle = "Подписка|Жазылым|Membership";
const durations = [1, 3, 6, 12];
let chosenMonths = 1,
  adminOffset = 0;
function termText(n) {
  return n === 12 ? t("1 год|1 жыл|1 year") : n + " " + t("мес.|ай|mo.");
}
function longDate(d) {
  return new Date(d).toLocaleDateString(["ru-RU", "kk-KZ", "en-GB"][l], {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}
function planStatus(active, until) {
  return active
    ? until
      ? "Pro " + t("до|дейін|until") + " " + longDate(until)
      : t("Pro без срока|Мерзімсіз Pro|Permanent Pro")
    : "Free";
}
function planLabel() {
  return me?.plan === "pro"
    ? t("Мой Pro|Менің Pro|My Pro")
    : me?.subscription?.months
      ? t("Заявка Pro|Pro өтініші|Pro request")
      : t(proLabel);
}
function upgradeBadge() {
  return `<button data-a="sub:open" class="upgrade" aria-label="${planLabel()}">${pen("mark", 17)}<span>${planLabel()}</span><b>Pro</b></button>`;
}
function proMenu() {
  return (
    btn("sub:open", pen("mark", 17) + planLabel(), "choice planNav") +
    (me?.admin
      ? btn("sub:admin", t(adminLabel) + pen("go", 16), "choice adminNav")
      : "")
  );
}
function planPopup(title, body, admin = false) {
  popup(title, body);
  dlg.classList.add("plans");
  if (admin) dlg.classList.add("adminPlans");
  dlg.scrollTop = 0;
}
function termButtons(value) {
  return `<div class="durations" role="group" aria-label="${t("Срок подписки|Мерзімі|Duration")}">${durations.map((n) => `<button aria-pressed="${n === value}" data-a="sub:term:${n}">${termText(n)}</button>`).join("")}</div>`;
}
function proPanel() {
  const sub = me?.subscription,
    active = me?.plan === "pro",
    pending = sub?.months,
    permanent = active && !sub?.until;
  const benefits = [
    ["Файлов одновременно|Файл саны|Files at once", 5, 20],
    ["Новых занятий в день|Күнделікті сабақтар|Lessons per day", 6, 30],
    [
      "Ответов наставника в день|Күнделікті жауаптар|Tutor replies per day",
      50,
      160,
    ],
  ];
  let controls = "";
  const alert =
    sub?.state === "declined"
      ? t(
          "Заявка отклонена. Можно отправить новую.|Өтініш қабылданбады.|Request declined. You may apply again.",
        )
      : sub?.state === "revoked"
        ? t("Доступ Pro отозван.|Pro тоқтатылды.|Pro access revoked.")
        : sub?.state === "expired" || (!active && sub?.until)
          ? t("Срок Pro закончился.|Pro мерзімі аяқталды.|Pro has expired.")
          : "";
  if (pending) {
    controls = `<div class="pendingPro" role="status"><b>${t("Заявка на рассмотрении|Өтініш қаралуда|Request pending")} · ${termText(pending)}</b><p>${t("После подтверждения тариф обновится автоматически.|Расталған соң тариф автоматты түрде жаңарады.|Your plan updates after approval.")}</p></div>
   <div class="proActions">${btn("sub:open", t("Проверить статус|Күйді тексеру|Check status"), "action")}${btn("sub:cancel", t("Отменить заявку|Өтінішті қайтару|Cancel request"), "linkBtn")}</div>`;
  } else if (!permanent) {
    controls = `${alert ? `<p class="planAlert">${alert}</p>` : ""}<h3>${t(active ? "Продлить подписку|Мерзімді ұзарту|Extend membership" : "Выбери срок|Мерзімді таңдаңыз|Choose a duration")}</h3>${termButtons(chosenMonths)}
   <p class="planInfo">${t("Заявку подтверждает администратор. Списаний и автоматического продления нет.|Өтінішті әкімші растайды. Төлем мен автоматты ұзарту жоқ.|An administrator reviews requests. No charges or automatic renewal.")}</p>
   ${btn(me ? "sub:request" : "sub:auth", t(me ? "Отправить заявку|Өтініш жіберу|Send request" : "Войти и оставить заявку|Кіру және өтініш беру|Sign in to request") + ic("arrow"), "action fullBtn")}`;
  }
  planPopup(
    membershipTitle,
    `<div class="proHero"><div><h3>Revision <i>Pro</i></h3><p>${me ? t("Сейчас|Қазір|Current") + " · " + esc(planStatus(active, sub?.until)) : t("Больше места для подготовки|Дайындыққа көбірек орын|More space to study")}</p></div><img src="mask.svg" alt=""></div>
 <table class="benefits"><thead><tr><th>${t("Возможности|Мүмкіндіктер|Features")}</th><th>Free</th><th>Pro</th></tr></thead><tbody>${benefits.map(([name, a, b]) => `<tr><th>${t(name)}</th><td>${a}</td><td>${b}</td></tr>`).join("")}</tbody></table>${controls}`,
  );
}
function adminSearch() {
  return `<form id="memberSearch"><label for="findMember">${t("Почта или ID пользователя|Пошта немесе ID|User email or ID")}</label>
 <div class="searchLine"><input type="text" autocomplete="off" id="findMember" placeholder="name@example.com" required maxlength="254"><button class="action">${t("Найти|Табу|Find")}</button></div></form>`;
}
async function adminList() {
  const data = await api("/membership", {
    action: "list",
    version: adminOffset,
  });
  const row = (m) =>
    `<button class="memberRow" data-a="sub:member:${m.id}"><span>${esc(m.email)}<small>${m.request_months ? termText(m.request_months) + " · " + longDate(m.requested_at) : planStatus(m.active, m.pro_until)}</small></span>${pen("go", 18)}</button>`;
  const pending = data.members.filter((m) => m.request_months),
    pro = data.members.filter((m) => !m.request_months);
  planPopup(
    adminLabel,
    adminSearch() +
      `<div class="adminHeading"><h3>${t("Заявки|Өтініштер|Requests")} · ${data.pending}</h3>${btn("sub:admin", t("Обновить|Жаңарту|Refresh"), "linkBtn")}</div>
 ${pending.map(row).join("") || "<p>" + t("Нет новых заявок|Жаңа өтініштер жоқ|No new requests") + "</p>"}
 ${pro.length ? "<h3>Pro</h3>" + pro.map(row).join("") : ""}
 <div class="proActions">${adminOffset ? btn("sub:prev", t("Назад|Артқа|Back"), "soft") : ""}${data.members.length === 100 ? btn("sub:more", t(next), "soft") : ""}</div>`,
    true,
  );
  dlg.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    const target = dlg.querySelector("#findMember").value.trim();
    if (target) work(() => lookupMember(target));
  };
}
async function lookupMember(target) {
  return memberPanel(await api("/membership", { action: "lookup", target }));
}
function memberPanel(data) {
  const m = data.member;
  const events = {
    request: "Заявка|Өтініш|Request",
    grant: "Выдача|Берілді|Grant",
    approve: "Одобрение|Расталды|Approval",
    cancel: "Отмена|Бас тарту|Cancellation",
    decline: "Отклонение|Қабылданбады|Declined",
    revoke: "Отзыв|Тоқтатылды|Revoked",
  };
  const who = `<div class="memberID"><b>${esc(m.email)}</b><small>${esc(m.id)}</small><strong>${planStatus(m.active, m.pro_until)}</strong></div>`;
  planPopup(
    adminLabel,
    btn(
      "sub:admin",
      ic("back", 17) + t("Все подписки|Барлық жазылымдар|All memberships"),
      "linkBtn",
    ) +
      who +
      (m.request_months
        ? `<div class="pendingPro"><b>${t("Заявка|Өтініш|Request")} · ${termText(m.request_months)}</b><div class="proActions"><button data-admin="approve" class="action">${t("Одобрить|Растау|Approve")}</button><button data-admin="decline" class="linkBtn">${t("Отклонить|Бас тарту|Decline")}</button></div></div>`
        : "") +
      (m.active && !m.pro_until
        ? ""
        : `<label for="grantMonths">${t("Срок в месяцах|Ай саны|Duration in months")}</label><div class="searchLine"><select id="grantMonths">${Array.from({ length: 36 }, (_, i) => `<option value="${i + 1}" ${i + 1 === m.request_months ? "selected" : ""}>${termText(i + 1)}</option>`).join("")}</select><button class="action" data-admin="grant">${t(m.active ? "Продлить Pro|Pro ұзарту|Extend Pro" : "Выдать Pro|Pro беру|Grant Pro")}</button></div>`) +
      (m.active
        ? `<button class="linkBtn revoke" data-admin="revoke">${t("Отозвать Pro|Pro тоқтату|Revoke Pro")}</button>`
        : "") +
      (data.recent.length
        ? `<details class="events"><summary>${t("Последние действия|Соңғы әрекеттер|Recent changes")}</summary>${data.recent.map((h) => `<p>${longDate(h.created_at)} · ${t(events[h.kind])}${h.months ? " · " + termText(h.months) : ""}</p>`).join("")}</details>`
        : ""),
    true,
  );
  dlg.querySelectorAll("[data-admin]").forEach(
    (b) =>
      (b.onclick = () => {
        const action = b.dataset.admin,
          months =
            action === "approve"
              ? m.request_months
              : action === "grant"
                ? Number(dlg.querySelector("#grantMonths").value)
                : 0;
        const caption =
          b.textContent + (months ? " · " + termText(months) : "");
        planPopup(
          "Подтверждение|Растау|Confirm",
          who +
            `<h3>${esc(caption)}?</h3><p>${t(action === "revoke" ? "Доступ закончится сразу. Файлы сохранятся до истечения срока хранения.|Қолжетімділік дереу аяқталады.|Access ends immediately. Files keep their expiry dates." : action === "decline" ? "Текущий тариф сохранится.|Тариф өзгермейді.|The current plan stays unchanged." : m.active ? "Срок прибавится к действующей подписке.|Мерзім ұзарады.|Time is added to the existing membership." : "Доступ откроется сразу.|Қолжетімділік бірден ашылады.|Access starts immediately.")}</p>
  <div class="proActions"><button id="confirmPlan" class="action">${t("Подтвердить|Растау|Confirm")}</button><button id="noPlan" class="linkBtn">${t("Отмена|Болдырмау|Cancel")}</button></div>`,
          true,
        );
        dlg.querySelector("#noPlan").onclick = () => memberPanel(data);
        dlg.querySelector("#confirmPlan").onclick = () =>
          work(async () => {
            const result = await api("/membership", {
              action,
              target: m.id,
              months,
              version: m.plan_version,
            });
            if (m.email === me.email) await refreshMembership();
            memberPanel(result);
            notice(t("Изменения сохранены|Сақталды|Changes saved"), 2400);
          });
      }),
  );
}
async function refreshMembership() {
  const before = me;
  if (!before) return;
  const update = await api("/me");
  if (!me || me.email !== update.email) return;
  me = update;
  for (const id of selected)
    if (!me.files.some((f) => f.id === id)) selected.delete(id);
  if (!me.ai) gaps = true;
  const mast = main.querySelector("header");
  if (mast) mast.outerHTML = masthead();
  const foot = main.querySelector("footer");
  if (foot) foot.outerHTML = studioFoot();
  if (page === "upload") {
    const old = main.querySelector(".sheet");
    if (old) {
      const template = document.createElement("template");
      template.innerHTML = upload();
      template.content.firstElementChild.remove();
      old.replaceChildren(template.content);
    }
  }
}
function subAction([a, k]) {
  if (a === "term") {
    chosenMonths = +k;
    dlg
      .querySelectorAll(".durations button")
      .forEach((b) =>
        b.setAttribute("aria-pressed", b.dataset.a === "sub:term:" + k),
      );
    return;
  }
  if (a === "signup") return authPanel(true, true);
  if (a === "auth") return authPanel(false, true);
  if (a === "open" && !me) return proPanel();
  if (!me) return authPanel(false, true);
  if (["admin", "member", "more", "prev"].includes(a)) {
    if (!me.admin) return;
    if (a === "member") return work(() => lookupMember(k));
    adminOffset =
      a === "more"
        ? adminOffset + 100
        : a === "prev"
          ? Math.max(0, adminOffset - 100)
          : 0;
    return work(adminList);
  }
  if (!["request", "cancel", "open"].includes(a)) return;
  work(async () => {
    if (a !== "open") {
      if (!me.subscription) {
        await refreshMembership();
        if (!me.subscription)
          return notice(
            t(
              "Заявки временно недоступны. Попробуйте позже.|Кейінірек қайталаңыз.|Requests are temporarily unavailable.",
            ),
          );
      }
      await api("/membership", {
        action: a,
        months: chosenMonths,
        version: me.subscription.version,
      });
    }
    await refreshMembership();
    proPanel();
  });
}
let checkingPlan = false;
async function checkPlan() {
  if (!me || busy || checkingPlan || document.hidden || !(me.revision >= 4))
    return;
  const open =
    dlg.open &&
    dlg.classList.contains("plans") &&
    !dlg.classList.contains("adminPlans");
  if (dlg.open && !open) return;
  if (page === "upload" && !open) return;
  if (
    !me.subscription?.months &&
    !open &&
    page !== "home" &&
    !(
      me.subscription?.until &&
      me.plan === "pro" &&
      Date.parse(me.subscription.until) < fileTime() * 1000
    )
  )
    return;
  checkingPlan = true;
  const before = me;
  try {
    const data = await api("/me");
    if (before !== me || busy || (dlg.open && !open)) return;
    if (
      data.subscription?.version !== me.subscription?.version ||
      data.plan !== me.plan ||
      data.admin !== me.admin
    ) {
      await refreshMembership();
      if (
        open &&
        dlg.open &&
        dlg.classList.contains("plans") &&
        !dlg.classList.contains("adminPlans")
      )
        proPanel();
    }
  } catch {
    if (!me) go("home");
  } finally {
    checkingPlan = false;
  }
}
setInterval(checkPlan, 30000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) checkPlan();
});
