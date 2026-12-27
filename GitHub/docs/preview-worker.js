// Decode and resize in a bounded pool. Never read external media URLs.
onmessage = async ({ data }) => {
  let bitmap;
  try {
    bitmap = await createImageBitmap(new Blob([data]));
    const { width: w, height: h } = bitmap;
    if (Math.max(w, h) < 110 || Math.min(w, h) < 40)
      return postMessage({ skip: true });
    for (const bound of [1150, 860, 600, 400]) {
      const scale = Math.min(1, bound / Math.max(w, h));
      const c = new OffscreenCanvas(
        Math.round(w * scale),
        Math.round(h * scale),
      );
      const g = c.getContext("2d", { alpha: false });
      g.fillStyle = "#fff";
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(bitmap, 0, 0, c.width, c.height);
      const blob = await c.convertToBlob({ type: "image/jpeg", quality: 0.81 });
      if (blob.type !== "image/jpeg") break;
      if (blob.size <= 135000) {
        const data = new FileReaderSync().readAsDataURL(blob).split(",")[1];
        return postMessage({ data });
      }
    }
    postMessage({ fallback: true });
  } catch {
    postMessage({ fallback: true });
  } finally {
    bitmap?.close();
  }
};
