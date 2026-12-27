// Patch only the stable parts whose markup comes from our own view functions.
// Do not reconcile editor contents, live calls or message logs.
function viewNodes(html) {
  const template = document.createElement("template");
  template.innerHTML = html;
  return template.content;
}
function syncNode(node, nextNode) {
  if (node.nodeName !== nextNode.nodeName) {
    node.replaceWith(nextNode);
    return;
  }
  if (node.nodeType === Node.TEXT_NODE) {
    if (node.data !== nextNode.data) node.data = nextNode.data;
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  for (const name of node.getAttributeNames())
    if (!nextNode.hasAttribute(name)) node.removeAttribute(name);
  for (const { name, value } of nextNode.attributes)
    if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  const children = [...nextNode.childNodes];
  children.forEach((child, i) => {
    if (node.childNodes[i]) syncNode(node.childNodes[i], child);
    else node.append(child);
  });
  while (node.childNodes.length > children.length) node.lastChild.remove();
  if (node.matches('input[type="checkbox"]')) node.checked = nextNode.checked;
  if (node.matches("select.lang")) node.value = String(l);
}

function syncChrome() {
  const fresh = viewNodes(masthead() + studioFoot());
  for (const tag of ["header", "footer"]) {
    const current = main.querySelector(":scope > " + tag);
    if (current) syncNode(current, fresh.querySelector(tag));
  }
}

function mountScreen(html) {
  const header = main.querySelector(":scope > header");
  const footer = main.querySelector(":scope > footer");
  if (!header || !footer) {
    main.innerHTML = masthead() + html + studioFoot();
    return;
  }
  syncChrome();
  for (const node of [...main.childNodes])
    if (node !== header && node !== footer) node.remove();
  footer.before(viewNodes(html));
}

function patchHome() {
  syncChrome();
  const block = main.querySelector(".page");
  if (page !== "home" || !block) return;
  const aside = block.querySelector("aside");
  const nextAside = viewNodes(studioHome()).querySelector("aside");
  if (!nextAside) aside?.remove();
  else if (aside) syncNode(aside, nextAside);
  else block.prepend(nextAside);
}

function patchUpload() {
  syncChrome();
  if (page !== "upload" || !me) return;
  const sheet = main.querySelector(".sheet");
  const anchor = sheet.querySelector(".ttl");
  if (!anchor) return render(); // guest to signed-in transition
  const fresh = viewNodes(upload());
  for (const selector of [
    ".fileQuota",
    ".drop",
    ".sessionOptions",
    ".createLine",
    ".ttl",
  ])
    syncNode(sheet.querySelector(selector), fresh.querySelector(selector));
  const old = new Map(
    [...sheet.querySelectorAll("[data-file-id]")].map((node) => [
      node.dataset.fileId,
      node,
    ]),
  );
  let cursor = anchor;
  for (const node of [...fresh.querySelectorAll("[data-file-id]")].reverse()) {
    const id = node.dataset.fileId;
    const current = old.get(id);
    if (current) syncNode(current, node);
    const row = current || node;
    if (row.nextElementSibling !== cursor) cursor.before(row);
    cursor = row;
    old.delete(id);
  }
  for (const row of old.values()) row.remove();
}

function patchCourse() {
  const sheet = main.querySelector(".workshop .sheet");
  if (!sheet || !tutorBox || course.flow !== 5) return render();
  const side = main.querySelector(".mentor");
  const head = main.querySelector(".chapter > div");
  const fresh = viewNodes(screens.course());
  const typing = side.contains(document.activeElement);
  const resetReadingPosition =
    sheet.getBoundingClientRect().top < -80 && !typing;
  if (!live) silence();
  for (const tag of ["h1", "small"]) {
    const nextNode = fresh.querySelector(tag);
    syncNode(head.querySelector(tag), nextNode);
    nextNode.remove();
  }
  head.querySelector("strong")?.remove();
  if (course.stage === "feedback") {
    const outcome = document.createElement("strong");
    outcome.textContent = t(
      course.rows[0].ok
        ? "Верно!|Дұрыс!|Correct!"
        : "Разберём ошибку|Қатені талдайық|Let’s review",
    );
    head.prepend(outcome);
  }
  main.dataset.screen = "course/" + course.stage;
  tutorBox.index = course.count - 1;
  tutorBox.section = undefined;
  const label = side.querySelector(".starter small");
  if (label)
    label.textContent = t("Сейчас|Қазір|Now") + " / " + t(stages[course.stage]);
  const jump = sheet.querySelector(".jumpTutor");
  for (const node of [...sheet.childNodes]) if (node !== jump) node.remove();
  sheet.append(fresh);
  bindAnswerDiscussion(sheet, side, tutorBox);
  afterCourse();
  initStudy(false);
  prefetch(course);
  if (resetReadingPosition && sheet.getBoundingClientRect().top < -80)
    sheet.scrollIntoView({
      block: "start",
      behavior: canMove() ? "smooth" : "instant",
    });
}

function switchLanguage() {
  dlg.close();
  document.documentElement.lang = ["ru", "kk", "en"][l];
  syncChrome();
  if (page === "home") {
    syncNode(
      main.querySelector(".page"),
      viewNodes(studioHome()).querySelector(".page"),
    );
    return;
  }
  if (page === "setup" || (page === "upload" && me)) {
    const fresh = viewNodes(screens[page]());
    const title = fresh.querySelector("h1");
    syncNode(main.querySelector(".chapter h1"), title);
    title.remove();
    main.querySelector(".byline .tag").textContent = t(labels[s.mode]);
    main.querySelector('.byline [data-a="back"]').innerHTML =
      ic("back") + t("Назад|Артқа|Back");
    if (page === "upload") return patchUpload();
    const target = document.createElement("section");
    target.className = "sheet";
    target.append(fresh);
    syncNode(main.querySelector(".sheet"), target);
    return;
  }
  const values = [
    ...main.querySelectorAll(
      ".ask input,#program,#response,#sendNote [name=note]",
    ),
  ].map((node) => [
    node.id
      ? "#" + node.id
      : node.name === "note"
        ? "#sendNote [name=note]"
        : ".ask input",
    node.value,
  ]);
  render();
  for (const [selector, value] of values) {
    const field = main.querySelector(selector);
    if (field) field.value = value;
  }
}
