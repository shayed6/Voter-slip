import * as pdfjsLib from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { OcrQuality } from "../types.ts";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;

export type LoadedPdfDocument = pdfjsLib.PDFDocumentProxy;

export async function loadPdfFromFile(file: File): Promise<LoadedPdfDocument> {
  const data = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data,
    fontExtraProperties: true,
  });
  return await loadingTask.promise;
}

const QUALITY_SETTINGS: Record<
  OcrQuality,
  { scale: number; jpegQuality: number; maxWidth: number }
> = {
  standard: { scale: 1.6, jpegQuality: 0.85, maxWidth: 1600 },
  high: { scale: 2.2, jpegQuality: 0.9, maxWidth: 2100 },
  ultra: { scale: 2.8, jpegQuality: 0.93, maxWidth: 2600 },
};

export async function renderPdfPageForOcr(
  pdf: LoadedPdfDocument,
  pageNumber: number,
  quality: OcrQuality
): Promise<{ base64: string; mimeType: "image/jpeg"; dataUrl: string }> {
  const page = await pdf.getPage(pageNumber);
  const preset = QUALITY_SETTINGS[quality];
  const baseViewport = page.getViewport({ scale: 1 });
  let scale = preset.scale;

  if (baseViewport.width * scale > preset.maxWidth) {
    scale = preset.maxWidth / baseViewport.width;
  }

  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);

  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) {
    throw new Error("ক্যানভাস রেন্ডারিং শুরু করা যায়নি।");
  }

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvas,
    canvasContext: ctx,
    viewport,
  }).promise;

  const dataUrl = canvas.toDataURL("image/jpeg", preset.jpegQuality);
  const base64 = dataUrl.split(",")[1] ?? "";

  canvas.width = 0;
  canvas.height = 0;

  return { base64, mimeType: "image/jpeg", dataUrl };
}

export async function renderPdfThumbnail(
  pdf: LoadedPdfDocument,
  pageNumber: number,
  maxWidth = 360
): Promise<string> {
  const page = await pdf.getPage(pageNumber);
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = Math.min(1, maxWidth / baseViewport.width);
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);

  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return "";

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvas,
    canvasContext: ctx,
    viewport,
  }).promise;

  const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
  canvas.width = 0;
  canvas.height = 0;
  return dataUrl;
}
