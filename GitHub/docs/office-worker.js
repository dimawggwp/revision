importScripts("vendor/fflate.min.js");
self.onmessage = ({ data: { bytes, ext } }) => {
  try {
    const pieces = [],
      media = Object.create(null),
      links = {};
    let total = 0,
      count = 0,
      imgSize = 0;
    const archive = new fflate.Unzip((file) => {
      const name = file.name,
        doc = ext === "docx";
      const part = doc
        ? name === "word/document.xml" && ["", 1]
        : /^ppt\/slides\/slide(\d+)\.xml$/.exec(name);
      const rel = doc
        ? name === "word/_rels/document.xml.rels" && ["", 1]
        : /^ppt\/slides\/_rels\/slide(\d+)\.xml\.rels$/.exec(name);
      const img =
        /^(ppt|word)\/media\/([^/]+\.(png|jpe?g|bmp|gif|webp))$/i.exec(name);
      if (
        (!part && !rel && !img) ||
        ++count > 420 ||
        (img && imgSize >= 16000000)
      )
        return;
      let chunks = [],
        size = 0;
      file.ondata = (err, chunk, final) => {
        if (err || (total += chunk.length) > 48000000) throw Error();
        size += chunk.length;
        if (img && size > 10000000) return;
        chunks.push(chunk.slice());
        if (!final) return;
        let data = new Uint8Array(size),
          off = 0;
        for (const c of chunks) {
          data.set(c, off);
          off += c.length;
        }
        if (img) {
          imgSize += size;
          media[img[2]] = data;
          return;
        }
        const xml = new TextDecoder("utf-8", { fatal: true }).decode(data);
        if (rel) links[+rel[1]] = xml;
        else pieces.push([+part[1], xml]);
      };
      file.start();
    });
    archive.register(fflate.UnzipInflate);
    for (let i = 0; i < bytes.length; i += 4096) {
      if (i % 262144 === 0)
        self.postMessage({
          progress: Math.max(1, Math.round((i / bytes.length) * 100)),
        });
      archive.push(bytes.subarray(i, i + 4096), i + 4096 >= bytes.length);
    }
    self.postMessage(
      {
        pieces: pieces.sort((a, b) => a[0] - b[0]),
        links,
        media,
      },
      Object.values(media).map((v) => v.buffer),
    );
  } catch {
    self.postMessage(null);
  }
};
