// Parse in the browser. Transmit only text blocks, not the source binary.
async function readDocument(file) {
  const ext = file.name.toLowerCase().split(".").pop();
  if (!["pdf", "docx", "pptx", "md", "txt"].includes(ext))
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
  const blocks = [];
  let left = 36000;
  function add(page, raw) {
    const value = raw
      .replace(/[\x00-\x09\x0b-\x1f]/g, " ")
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
        for (let i = 1; i <= Math.min(doc.numPages, 100) && left > 0; i++) {
          const page = await doc.getPage(i);
          const content = await page.getTextContent();
          add(
            i,
            content.items
              .map((it) => (it.str || "") + (it.hasEOL ? "\n" : " "))
              .join(""),
          );
          page.cleanup();
        }
      } finally {
        await task.destroy();
      }
    } else if (ext === "pptx" || ext === "docx") {
      const pieces = await officeParts(bytes, ext);
      for (const [page, xml] of pieces) {
        if (!left) break;
        if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error();
        const dom = new DOMParser().parseFromString(xml, "application/xml");
        if (dom.querySelector("parsererror")) throw Error();
        let raw = "";
        for (const p of dom.getElementsByTagNameNS("*", "p")) {
          raw +=
            Array.from(
              p.getElementsByTagNameNS("*", "t"),
              (e) => e.textContent,
            ).join("") + "\n";
          if (raw.length > left * 2) break;
        }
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
  if (36000 - left < 20)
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
  };
}
function officeParts(bytes, ext) {
  const worker = new Worker(new URL("office-worker.js", document.baseURI));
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
