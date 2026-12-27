// Parse in the browser. Extract labelled previews without transmitting the original binary.
async function readDocument(file, report = () => {}, cached = [], signal) {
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
  const sum = await crypto.subtle.digest("SHA-256", bytes);
  const fingerprint =
    Array.from(new Uint8Array(sum), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("") +
    "_" +
    ext;
  const old = cached.find(
    (x) => x.fingerprint === fingerprint && x.expires > fileTime(),
  );
  if (old) return { cachedId: old.id, fingerprint };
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
          report("pages", i, Math.min(100, doc.numPages));
          if (signal?.aborted) throw Error();
        }
      } finally {
        await task.destroy();
      }
    } else if (ext === "pptx" || ext === "docx") {
      const { pieces, media, links } = await officeParts(
        bytes,
        ext,
        report,
        signal,
      );
      if (pieces.length > 100) truncated = true;
      const imagesToRead = [],
        seen = new Set();
      let scanned = 0;
      const pageCount = Math.min(pieces.length, 100);
      for (const [page, xml] of pieces.slice(0, 100)) {
        if (signal?.aborted) throw Error();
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
        const refs = new Map(
          [...rels.getElementsByTagNameNS("*", "Relationship")].map((e) => [
            e.getAttribute("Id"),
            e,
          ]),
        );
        function collect(node, place) {
          for (const el of node.getElementsByTagNameNS("*", "blip")) {
            const key = [...el.attributes].find(
              (a) => a.localName === "embed",
            )?.value;
            const ref = refs.get(key);
            if (!ref || ref.getAttribute("TargetMode") === "External") continue;
            const name = ref.getAttribute("Target")?.split("/").pop();
            const content = media[name];
            if (!(content instanceof Uint8Array) || seen.has(name)) continue;
            seen.add(name);
            imagesToRead.push({ page, place, content });
          }
        }
        if (ext === "pptx") collect(dom, 0);
        for (const p of dom.getElementsByTagNameNS("*", "p")) {
          if (ext === "docx") collect(p, raw.length);
          raw +=
            Array.from(
              p.getElementsByTagNameNS("*", "t"),
              (e) => e.textContent,
            ).join("") + "\n";
          if (raw.length > left * 2) break;
        }
        if (!raw.trim() && imagesToRead.some((x) => x.page === page))
          raw = "[Illustrated slide " + page + " — see attached picture]";
        add(page, raw);
        report("pages", ++scanned, pageCount);
        if (scanned % 6 === 0) await new Promise((r) => setTimeout(r, 0));
      }
      const pool = [];
      try {
        if (typeof OffscreenCanvas !== "undefined")
          for (let i = 0; i < Math.min(3, imagesToRead.length); i++) {
            try {
              pool.push(
                new Worker(new URL("preview-worker.js?v=51", document.baseURI)),
              );
            } catch {
              break;
            }
          }
        const limit = pool.length || 2;
        report("pictures", 0, imagesToRead.length);
        for (let k = 0; k < imagesToRead.length; k += limit) {
          if (signal?.aborted) throw Error();
          if (images.length >= 12 || budget < 9000) {
            truncated = true;
            break;
          }
          const set = imagesToRead.slice(k, k + limit);
          const results = await Promise.all(
            set.map(
              ({ content }, idx) =>
                new Promise((resolve) => {
                  const worker = pool[idx];
                  if (!worker) return resolve({ fallback: true });
                  const timer = setTimeout(() => {
                    worker.terminate();
                    pool[idx] = null;
                    resolve({ fallback: true });
                  }, 8000);
                  worker.onmessage = (e) => {
                    clearTimeout(timer);
                    resolve(e.data);
                  };
                  worker.onerror = (e) => {
                    e.preventDefault();
                    clearTimeout(timer);
                    worker.terminate();
                    pool[idx] = null;
                    resolve({ fallback: true });
                  };
                  worker.postMessage(content);
                }),
            ),
          );
          for (const [idx, { data, fallback }] of results.entries()) {
            const { page, place, content } = set[idx];
            if (images.length >= 12) {
              truncated = true;
              break;
            }
            if (data && data.length <= budget) {
              if (!images.some((v) => v.data === data)) {
                images.push({ page, place, data });
                budget -= data.length;
              }
            } else if (fallback || data) {
              try {
                const blob = new Blob([content]);
                let bmp, url;
                try {
                  if (typeof createImageBitmap === "function")
                    bmp = await createImageBitmap(blob);
                  else {
                    bmp = new Image();
                    url = URL.createObjectURL(blob);
                    bmp.src = url;
                    await bmp.decode();
                  }
                  await preview(bmp, page, place);
                } finally {
                  bmp?.close?.();
                  if (url) URL.revokeObjectURL(url);
                }
              } catch {
                truncated = true;
              }
            }
          }
          report("pictures", k + set.length, imagesToRead.length);
        }
      } finally {
        pool.forEach((w) => w?.terminate());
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
    fingerprint,
    images,
    truncated,
  };
}
function officeParts(bytes, ext, report, signal) {
  const worker = new Worker(new URL("office-worker.js?v=51", document.baseURI));
  return new Promise((resolve, reject) => {
    const finish = (fn, value) => {
      signal?.removeEventListener("abort", stop);
      clearTimeout(timer);
      worker.terminate();
      fn(value);
    };
    const stop = () => finish(reject, Error());
    const timer = setTimeout(stop, 30000);
    signal?.addEventListener("abort", stop, { once: true });
    worker.onerror = () => finish(reject, Error());
    worker.onmessage = (e) =>
      e.data?.progress
        ? report("unzip", e.data.progress, 100)
        : e.data
          ? finish(resolve, e.data)
          : finish(reject, Error());
    worker.postMessage({ bytes, ext }, [bytes.buffer]);
  });
}
