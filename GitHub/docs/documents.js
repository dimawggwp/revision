// Parse in the browser. Extract labelled previews without transmitting the original binary.
async function readDocument(file) {
  const ext = file.name.toLowerCase().split(".").pop();
  if (
    ![
      "pdf",
      "docx",
      "pptx",
      "md",
      "txt",
      "py",
      "js",
      "ts",
      "java",
      "cpp",
      "c",
      "cs",
      "sql",
      "go",
      "rs",
      "kt",
      "html",
      "css",
      "php",
      "rb",
      "swift",
    ].includes(ext)
  )
    throw Error(
      t(
        "Поддерживаются PDF, DOCX, PPTX, TXT и MD.|PDF, DOCX, PPTX, TXT, MD файлдарын қолданыңыз.|Use PDF, DOCX, PPTX, TXT or MD.",
      ),
    );
  if (file.size > 15 * 1024 * 1024)
    throw Error(
      t("Файл больше 15 МБ.|Файл 15 МБ-тан асады.|File exceeds 15 MB."),
    );
  const bytes = new Uint8Array(await file.arrayBuffer());
  const blocks = [],
    images = [];
  let budget = 780000,
    truncated = false;
  async function preview(source, page, place) {
    if (images.length >= 12 || budget < 9000) {
      truncated = true;
      return;
    }
    const w = source.width,
      h = source.height;
    if (!w || !h || Math.max(w, h) < 110 || Math.min(w, h) < 40) return;
    const canvas = document.createElement("canvas");
    for (const width of [1150, 860, 600, 400]) {
      const scale = Math.min(1, width / Math.max(w, h));
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL("image/jpeg", 0.81).split(",")[1];
      if (data.length <= Math.min(budget, 180000)) {
        if (!images.some((i) => i.data === data)) {
          images.push({ page, place, data });
          budget -= data.length;
        }
        return;
      }
    }
  }
  let left = 36000;
  function add(page, raw) {
    if (raw.trim().length > left) truncated = true;
    const value = raw
      .replace(/[\x00-\x08\x0b-\x1f]/g, " ")
      .trim()
      .slice(0, left)
      .replace(/[\ud800-\udbff]$/, "");
    if (value) {
      blocks.push([page, value]);
      left -= value.length;
    }
  }
  try {
    if (ext === "pdf") {
      const pdfjs = await import("./vendor/pdf.min.js");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        "vendor/pdf.worker.min.js",
        document.baseURI,
      ).href;
      const task = pdfjs.getDocument({
        data: bytes,
        isEvalSupported: false,
        disableFontFace: true,
        useSystemFonts: true,
        stopAtErrors: false,
      });
      try {
        const doc = await task.promise;
        if (doc.numPages > 100) truncated = true;
        for (let i = 1; i <= Math.min(doc.numPages, 100) && left > 0; i++) {
          const page = await doc.getPage(i);
          const content = await page.getTextContent();
          add(
            i,
            content.items
              .map((it) => (it.str || "") + (it.hasEOL ? "\n" : " "))
              .join(""),
          );
          if (images.length < 12 && budget > 9000) {
            try {
              const list = await page.getOperatorList(),
                ops = pdfjs.OPS;
              let found = false;
              for (const [idx, op] of list.fnArray.entries()) {
                if (images.length >= 12) {
                  if (list.fnArray.slice(idx).includes(ops.paintImageXObject))
                    truncated = true;
                  break;
                }
                if (
                  op === ops.paintImageXObject ||
                  op === ops.paintInlineImageXObject
                ) {
                  const key = list.argsArray[idx][0];
                  const img =
                    typeof key === "string"
                      ? await new Promise((resolve) =>
                          (key.startsWith("g_")
                            ? page.commonObjs
                            : page.objs
                          ).get(key, resolve),
                        )
                      : key;
                  if (!img || img.width * img.height > 16000000) continue;
                  const n = images.length;
                  if (img.bitmap) await preview(img.bitmap, i, 0);
                  else if (img.data && [2, 3].includes(img.kind)) {
                    const temp = document.createElement("canvas");
                    temp.width = img.width;
                    temp.height = img.height;
                    const ctx = temp.getContext("2d"),
                      pixels = ctx.createImageData(img.width, img.height);
                    if (img.kind === 3) pixels.data.set(img.data);
                    else
                      for (let j = 0, k = 0; j < img.data.length;) {
                        pixels.data[k++] = img.data[j++];
                        pixels.data[k++] = img.data[j++];
                        pixels.data[k++] = img.data[j++];
                        pixels.data[k++] = 255;
                      }
                    ctx.putImageData(pixels, 0, 0);
                    await preview(temp, i, 0);
                  }
                  found ||= images.length > n;
                }
              }
              if (
                !found &&
                (list.fnArray.some((x) =>
                  [ops.paintImageXObject, ops.paintInlineImageXObject].includes(
                    x,
                  ),
                ) ||
                  list.fnArray.filter((x) => x === ops.constructPath).length >=
                    3 ||
                  !content.items.length)
              ) {
                const view = page.getViewport({ scale: 1 }),
                  viewport = page.getViewport({
                    scale: 1150 / Math.max(view.width, view.height),
                  });
                const canvas = document.createElement("canvas");
                canvas.width = viewport.width;
                canvas.height = viewport.height;
                await page.render({
                  canvasContext: canvas.getContext("2d"),
                  viewport,
                }).promise;
                await preview(canvas, i, 0);
              }
            } catch {
              /* Some PDF image encodings only expose text. */
            }
          }
          if (
            i < doc.numPages &&
            (!left || images.length >= 12 || budget < 9000)
          )
            truncated = true;
          if (
            !blocks.some((b) => b[0] === i) &&
            images.some((v) => v.page === i) &&
            left > 80
          )
            add(i, "[Illustrated page " + i + " — see attached picture]");
          page.cleanup();
        }
      } finally {
        await task.destroy();
      }
    } else if (ext === "pptx" || ext === "docx") {
      const { pieces, media, links } = await officeParts(bytes, ext);
      if (pieces.length > 100) truncated = true;
      for (const [page, xml] of pieces.slice(0, 100)) {
        if (!left) {
          truncated = true;
          break;
        }
        if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error();
        const dom = new DOMParser().parseFromString(xml, "application/xml");
        if (dom.querySelector("parsererror")) throw Error();
        let raw = "";
        const rel = links[page] || "";
        if (/<!DOCTYPE|<!ENTITY/i.test(rel)) throw Error();
        const rels = new DOMParser().parseFromString(rel, "application/xml");
        const refs = [...rels.getElementsByTagNameNS("*", "Relationship")];
        const pictures = async (node, offset) => {
          for (const el of node.getElementsByTagNameNS("*", "blip")) {
            const id = [...el.attributes].find(
              (a) => a.localName === "embed",
            )?.value;
            const ref = refs.find((e) => e.getAttribute("Id") === id);
            if (!ref || ref.getAttribute("TargetMode") === "External") continue;
            const bytes = media[ref.getAttribute("Target")?.split("/").pop()];
            if (!(bytes instanceof Uint8Array)) continue;
            if (images.length >= 12) {
              truncated = true;
              break;
            }
            try {
              const bmp = await createImageBitmap(new Blob([bytes]));
              try {
                await preview(bmp, page, offset);
              } finally {
                bmp.close();
              }
            } catch {}
          }
        };
        if (ext === "pptx") await pictures(dom, 0);
        for (const p of dom.getElementsByTagNameNS("*", "p")) {
          if (ext === "docx") await pictures(p, raw.length);
          raw +=
            Array.from(
              p.getElementsByTagNameNS("*", "t"),
              (e) => e.textContent,
            ).join("") + "\n";
          if (raw.length > left * 2) break;
        }
        if (!raw.trim() && images.some((v) => v.page === page))
          raw = "[Illustrated slide " + page + " — see attached picture]";
        add(page, raw);
      }
    } else add(1, new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw Error(
      t(
        "Не удалось прочитать файл. Проверьте формат, кодировку UTF-8 и защиту паролем.|Файл форматын, UTF-8 кодтауын және құпиясөзді тексеріңіз.|Check the file type, UTF-8 encoding and password protection.",
      ),
    );
  }
  if (images.length && !blocks.length)
    for (const i of new Set(images.map((x) => x.page)))
      blocks.push([i, "[Illustrated page " + i + " — see attached picture]"]);
  if (
    36000 - left <
      (["pdf", "docx", "pptx", "md", "txt"].includes(ext) ? 20 : 1) &&
    !images.length
  )
    throw Error(
      t(
        "Недостаточно текста. Для скана сначала распознайте текст.|Мәтін аз. Сканерленген құжатты алдымен мәтінге айналдырыңыз.|Not enough selectable text. Run OCR on scans first.",
      ),
    );
  return {
    name:
      file.name.slice(0, -ext.length - 1).slice(0, 150 - ext.length - 1) +
      "." +
      ext,
    blocks,
    images,
    truncated,
  };
}
function officeParts(bytes, ext) {
  const worker = new Worker(new URL("office-worker.js?v=5", document.baseURI));
  return new Promise((resolve, reject) => {
    const finish = (fn, value) => {
      clearTimeout(timer);
      worker.terminate();
      fn(value);
    };
    const timer = setTimeout(() => finish(reject, Error()), 16000);
    worker.onerror = () => finish(reject, Error());
    worker.onmessage = (e) =>
      e.data ? finish(resolve, e.data) : finish(reject, Error());
    worker.postMessage({ bytes, ext }, [bytes.buffer]);
  });
}
