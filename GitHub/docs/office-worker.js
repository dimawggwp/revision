importScripts("vendor/fflate.min.js");
self.onmessage = ({ data: { bytes, ext } }) => {
  try {
    let total = 0,
      count = 0;
    const selected = [];
    const archive = new fflate.Unzip((file) => {
      const found =
        ext === "docx"
          ? file.name === "word/document.xml" && ["", 1]
          : /^ppt\/slides\/slide(\d+)\.xml$/.exec(file.name);
      if (!found || ++count > 100) return;
      const decoder = new TextDecoder("utf-8", { fatal: true });
      let text = "";
      file.ondata = (err, chunk, final) => {
        if (err || (total += chunk.length) > 24 * 1024 * 1024) throw Error();
        text += decoder.decode(chunk, { stream: !final });
        if (final) selected.push([Number(found[1]), text]);
      };
      file.start();
    });
    archive.register(fflate.UnzipInflate);
    for (let i = 0; i < bytes.length; i += 4096)
      archive.push(bytes.subarray(i, i + 4096), i + 4096 >= bytes.length);
    self.postMessage(selected.sort((a, b) => a[0] - b[0]));
  } catch {
    self.postMessage(null);
  }
};
