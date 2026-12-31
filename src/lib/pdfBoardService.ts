import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type LoadedPdfDocument = pdfjsLib.PDFDocumentProxy;

export interface RenderedPdfPage {
  imageDataUrl: string;
  width: number;
  height: number;
  pageNumber: number;
  totalPages: number;
}

const MAX_DATA_URL_LENGTH = 160000;
const INITIAL_MAX_EDGE = 1100;
const SCALE_FALLBACKS = [1, 0.85, 0.72, 0.6, 0.5, 0.42];
const QUALITY_FALLBACKS = [0.68, 0.56, 0.46, 0.36];

const loadingTaskMap = new WeakMap<LoadedPdfDocument, pdfjsLib.PDFDocumentLoadingTask>();

export async function openPdfDocument(file: File): Promise<{doc: LoadedPdfDocument; title: string; totalPages: number}> {
  if (!file) {
    throw new Error('No PDF file was selected.');
  }
  const lowerName = (file.name || '').toLowerCase();
  const isPdfMime = file.type === 'application/pdf' || file.type === 'application/x-pdf';
  if (!isPdfMime && !lowerName.endsWith('.pdf')) {
    throw new Error('Please choose a PDF file (.pdf).');
  }

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({data: new Uint8Array(buffer)});
  const doc = await loadingTask.promise;
  loadingTaskMap.set(doc, loadingTask);
  const cleanTitle = (file.name || 'PDF Book').replace(/\.pdf$/i, '').trim().slice(0, 140) || 'PDF Book';
  return {
    doc,
    title: cleanTitle,
    totalPages: Math.max(1, doc.numPages || 1),
  };
}

export async function renderPdfPage(
  doc: LoadedPdfDocument,
  pageNumber: number,
): Promise<RenderedPdfPage> {
  const totalPages = Math.max(1, doc.numPages || 1);
  const clampedPage = Math.max(1, Math.min(totalPages, Math.round(pageNumber)));
  const page = await doc.getPage(clampedPage);

  try {
    const baseViewport = page.getViewport({scale: 1});
    const baseW = Math.max(1, baseViewport.width);
    const baseH = Math.max(1, baseViewport.height);
    const maxBaseEdge = Math.max(baseW, baseH);
    const fitScale = INITIAL_MAX_EDGE / maxBaseEdge;

    for (const factor of SCALE_FALLBACKS) {
      const renderScale = Math.max(0.25, Math.min(2.4, fitScale * factor));
      const viewport = page.getViewport({scale: renderScale});
      const width = Math.max(100, Math.min(4000, Math.round(viewport.width)));
      const height = Math.max(100, Math.min(4000, Math.round(viewport.height)));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Your browser could not prepare a drawing surface for this PDF.');
      }

      // Solid white backing so transparent PDF pages remain crisp in JPEG encoding.
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);

      await page.render({canvas, canvasContext: ctx, viewport}).promise;

      for (const quality of QUALITY_FALLBACKS) {
        const jpegUrl = canvas.toDataURL('image/jpeg', quality);
        if (jpegUrl.length <= MAX_DATA_URL_LENGTH) {
          return {
            imageDataUrl: jpegUrl,
            width,
            height,
            pageNumber: clampedPage,
            totalPages,
          };
        }
      }
    }

    throw new Error('This page has too much detail to sync cleanly. Try another page or a lighter PDF scan.');
  } finally {
    page.cleanup();
  }
}

export async function destroyPdfDocument(doc: LoadedPdfDocument | null): Promise<void> {
  if (!doc) return;
  try {
    const task = loadingTaskMap.get(doc);
    loadingTaskMap.delete(doc);
    if (task) {
      await task.destroy();
    } else {
      await doc.cleanup();
    }
  } catch {
    // Non-fatal cleanup
  }
}
