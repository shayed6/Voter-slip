/**
 * Resize and compress a candidate photo, election symbol, or watermark image
 * in the browser so printing hundreds of voter slips stays fast and produces
 * compact PDF files.
 */
export async function optimizeSlipImage(
  file: File,
  kind: "photo" | "symbol" | "watermark"
): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("ছবি পড়া যায়নি।"));
    };
    reader.onerror = () => reject(new Error("ছবি পড়া যায়নি।"));
    reader.readAsDataURL(file);
  });

  // Skip SVG files since they are already tiny and crisp vectors
  if (file.type === "image/svg+xml" || rawDataUrl.startsWith("data:image/svg+xml")) {
    return rawDataUrl;
  }

  const maxDim = kind === "photo" ? 340 : 380;
  return optimizeDataUrl(rawDataUrl, maxDim, kind === "photo");
}

export async function optimizeDataUrl(
  dataUrl: string,
  maxDim = 360,
  opaqueJpeg = false
): Promise<string> {
  if (!dataUrl || dataUrl.startsWith("data:image/svg+xml")) return dataUrl;

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const { naturalWidth: w, naturalHeight: h } = img;
      if (!w || !h) {
        resolve(dataUrl);
        return;
      }

      const scale = Math.min(1, maxDim / Math.max(w, h));
      const targetW = Math.max(1, Math.round(w * scale));
      const targetH = Math.max(1, Math.round(h * scale));

      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(dataUrl);
        return;
      }

      if (opaqueJpeg) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, targetW, targetH);
      }

      ctx.drawImage(img, 0, 0, targetW, targetH);

      // Prefer JPEG for photos (tiny PDF embed size); WebP/PNG for transparent symbols
      let optimized = dataUrl;
      try {
        if (opaqueJpeg) {
          optimized = canvas.toDataURL("image/jpeg", 0.82);
        } else {
          // Preserve transparency for symbols and watermarks
          optimized = canvas.toDataURL("image/webp", 0.84);
          if (!optimized.startsWith("data:image/webp")) {
            optimized = canvas.toDataURL("image/png");
          }
        }
      } catch {
        optimized = dataUrl;
      }

      canvas.width = 0;
      canvas.height = 0;

      // Keep whichever version is smaller
      resolve(optimized.length < dataUrl.length ? optimized : dataUrl);
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
