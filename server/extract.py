"""Read documents in a bounded subprocess. Never execute embedded content."""

import re, io, zipfile, sys, json
from xml.etree import ElementTree as ET


def pages(ext, buf):
    if ext == "pdf":
        from pypdf import PdfReader

        pdf = PdfReader(io.BytesIO(buf))
        for n, page in enumerate(pdf.pages, 1):
            if n > 100:
                break
            yield n, page.extract_text()
    elif ext in ("pptx", "docx"):
        with zipfile.ZipFile(io.BytesIO(buf)) as archive:
            if sum(z.file_size for z in archive.infolist()) > 100 * 1024 * 1024:
                raise ValueError
            items = (
                [
                    (int(m[1]), name)
                    for name in archive.namelist()
                    if (m := re.fullmatch(r"ppt/slides/slide(\d+)\.xml", name))
                ]
                if ext == "pptx"
                else [(1, "word/document.xml")]
            )
            for n, name in sorted(items)[:100]:
                data = archive.read(name)
                if b"<!DOCTYPE" in data:
                    raise ValueError
                xml = ET.fromstring(data)
                yield n, "\n".join(
                    "".join(x.text or "" for x in p.iter() if x.tag.endswith("}t"))
                    for p in xml.iter()
                    if p.tag.endswith("}p")
                )
    else:
        yield 1, buf.decode("utf-8-sig")


if __name__ == "__main__":
    if sys.platform.startswith("linux"):
        import resource

        resource.setrlimit(resource.RLIMIT_AS, (512 * 1024**2,) * 2)
        resource.setrlimit(resource.RLIMIT_CPU, (15, 15))
    blocks = []
    remaining = 36000
    for i, raw in pages(sys.argv[1], sys.stdin.buffer.read()):
        text = re.sub(r"[\x00-\x09\x0b-\x1f]+", " ", raw).strip()[:remaining]
        if text:
            blocks.append([i, text])
            remaining -= len(text)
        if remaining <= 0:
            break
    print(json.dumps(blocks))
