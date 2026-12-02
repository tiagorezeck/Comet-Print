import {
  PDFDocument,
  StandardFonts,
  clip,
  degrees,
  endPath,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib';
import {
  editorRectToPdfRect,
  getEffectivePaperDimensions,
  getEffectiveSlotsPerSheet,
  mmToPdfPt,
} from '../engine/layoutEngine';
import {
  fitTextToBox,
  paginateRecordsIntoSheets,
  resolveTextForRecord,
} from '../engine/personalizationEngine';
import {
  buildPrintablePages,
  shouldRenderElementOnSheet,
} from '../engine/printEngine';
import type {
  CanvasElement,
  DataRecord,
  ImageElement,
  PageSide,
  PdfCategory,
  PrintProject,
  SlotBox,
  TextElement,
} from '../types/printMaster';
import { readProjectBinaryFile } from './localStorageEngine';

export interface GeneratePdfOptions {
  project: PrintProject;
  records: DataRecord[];
  category: PdfCategory; // 'Frente' | 'Verso' | 'Completos' | 'Reimpressao'
  duplexMode?: 'both' | 'front-only' | 'back-only';
  batchNumber: number;
  isReprint?: boolean;
  omitEmptySectors?: boolean;
  selectedPageNumbers?: number[];
}

export interface GeneratedPdfResult {
  pdfBytes: Uint8Array;
  fileName: string;
  relativePath: string;
  sheetCount: number;
  pageCount: number;
  category: PdfCategory;
}

function hexToRgb(hex: string) {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) / 255;
    const g = parseInt(clean[1] + clean[1], 16) / 255;
    const b = parseInt(clean[2] + clean[2], 16) / 255;
    return rgb(r || 0, g || 0, b || 0);
  }
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return rgb(0, 0, 0);
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  return rgb(r, g, b);
}

/**
 * Ensures text uses characters encodable by pdf-lib WinAnsi StandardFonts.
 */
function sanitizeWinAnsiText(input: string): string {
  // Replace non-WinAnsi symbols gracefully while preserving Portuguese accents
  return input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '-')
    .replace(/[^\x20-\xFF\u20AC\u2013\u2014\u2026\u0152\u0153\u0178]/g, ' ');
}

async function convertImageToLosslessPngBytes(
  bytes: Uint8Array,
  mimeType = 'image/webp'
): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto 2D indisponível para processamento de imagem.');
  ctx.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height);
  bitmap.close();

  const pngBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Falha ao converter imagem para PNG lossless.'))),
      'image/png'
    );
  });
  return new Uint8Array(await pngBlob.arrayBuffer());
}

async function loadFontMap(pdfDoc: PDFDocument) {
  return {
    Helvetica: {
      regular: await pdfDoc.embedFont(StandardFonts.Helvetica),
      bold: await pdfDoc.embedFont(StandardFonts.HelveticaBold),
      italic: await pdfDoc.embedFont(StandardFonts.HelveticaOblique),
      boldItalic: await pdfDoc.embedFont(StandardFonts.HelveticaBoldOblique),
    },
    TimesRoman: {
      regular: await pdfDoc.embedFont(StandardFonts.TimesRoman),
      bold: await pdfDoc.embedFont(StandardFonts.TimesRomanBold),
      italic: await pdfDoc.embedFont(StandardFonts.TimesRomanItalic),
      boldItalic: await pdfDoc.embedFont(StandardFonts.TimesRomanBoldItalic),
    },
    Courier: {
      regular: await pdfDoc.embedFont(StandardFonts.Courier),
      bold: await pdfDoc.embedFont(StandardFonts.CourierBold),
      italic: await pdfDoc.embedFont(StandardFonts.CourierOblique),
      boldItalic: await pdfDoc.embedFont(StandardFonts.CourierBoldOblique),
    },
  };
}

function pickFont(
  fontMap: Awaited<ReturnType<typeof loadFontMap>>,
  el: TextElement
): PDFFont {
  const family = fontMap[el.fontFamily] ?? fontMap.Helvetica;
  if (el.bold && el.italic) return family.boldItalic;
  if (el.bold) return family.bold;
  if (el.italic) return family.italic;
  return family.regular;
}

function drawRegistrationMarks(
  page: PDFPage,
  slots: SlotBox[],
  paperHeightMm: number
) {
  const markLen = mmToPdfPt(3);
  const offset = mmToPdfPt(1);
  const color = rgb(0.45, 0.45, 0.5);

  for (const slot of slots) {
    const rect = editorRectToPdfRect(
      slot.xMm,
      slot.yMm,
      slot.widthMm,
      slot.heightMm,
      paperHeightMm
    );
    const x1 = rect.xPt;
    const x2 = rect.xPt + rect.widthPt;
    const y1 = rect.yPt;
    const y2 = rect.yPt + rect.heightPt;

    // Top-left
    page.drawLine({ start: { x: x1 - offset - markLen, y: y2 }, end: { x: x1 - offset, y: y2 }, thickness: 0.4, color });
    page.drawLine({ start: { x: x1, y: y2 + offset }, end: { x: x1, y: y2 + offset + markLen }, thickness: 0.4, color });
    // Top-right
    page.drawLine({ start: { x: x2 + offset, y: y2 }, end: { x: x2 + offset + markLen, y: y2 }, thickness: 0.4, color });
    page.drawLine({ start: { x: x2, y: y2 + offset }, end: { x: x2, y: y2 + offset + markLen }, thickness: 0.4, color });
    // Bottom-left
    page.drawLine({ start: { x: x1 - offset - markLen, y: y1 }, end: { x: x1 - offset, y: y1 }, thickness: 0.4, color });
    page.drawLine({ start: { x: x1, y: y1 - offset - markLen }, end: { x: x1, y: y1 - offset }, thickness: 0.4, color });
    // Bottom-right
    page.drawLine({ start: { x: x2 + offset, y: y1 }, end: { x: x2 + offset + markLen, y: y1 }, thickness: 0.4, color });
    page.drawLine({ start: { x: x2, y: y1 - offset - markLen }, end: { x: x2, y: y1 - offset }, thickness: 0.4, color });
  }
}

export async function generateProjectPdf(
  options: GeneratePdfOptions
): Promise<GeneratedPdfResult> {
  const { project, records, category, batchNumber } = options;
  const effectiveDuplex =
    options.duplexMode ??
    (category === 'Frente'
      ? 'front-only'
      : category === 'Verso'
      ? 'back-only'
      : 'both');

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`${project.name} — Lote ${batchNumber}`);
  pdfDoc.setCreator('Comet Impress');
  pdfDoc.setProducer('Comet Impress PDF Engine');

  const fontMap = await loadFontMap(pdfDoc);
  const { widthMm: paperW, heightMm: paperH } = getEffectivePaperDimensions(
    project.paper
  );
  const pageWidthPt = mmToPdfPt(paperW);
  const pageHeightPt = mmToPdfPt(paperH);

  // Cache embedded assets across pages
  const embeddedImages = new Map<string, PDFImage>();
  const embeddedPdfPages = new Map<
    string,
    Awaited<ReturnType<PDFDocument['embedPdf']>>[number]
  >();

  for (const asset of project.assets) {
    const bytes = await readProjectBinaryFile(project.folderName, asset.relativePath);
    if (!bytes) continue;

    if (asset.kind === 'pdf' || asset.mimeType === 'application/pdf') {
      try {
        const [embeddedPage] = await pdfDoc.embedPdf(bytes, [0]);
        embeddedPdfPages.set(asset.id, embeddedPage);
      } catch {
        // Ignore malformed PDF asset
      }
      continue;
    }

    try {
      const lower = asset.fileName.toLowerCase();
      if (asset.mimeType === 'image/png' || lower.endsWith('.png')) {
        // Embed original PNG bitstream with zero re-encoding
        embeddedImages.set(asset.id, await pdfDoc.embedPng(bytes));
      } else if (
        asset.mimeType === 'image/webp' ||
        lower.endsWith('.webp')
      ) {
        const pngBytes = await convertImageToLosslessPngBytes(bytes, 'image/webp');
        embeddedImages.set(asset.id, await pdfDoc.embedPng(pngBytes));
      } else {
        // Embed original JPEG bitstream with zero re-encoding
        embeddedImages.set(asset.id, await pdfDoc.embedJpg(bytes));
      }
    } catch {
      // Lossless fallback at original pixel dimensions (e.g. progressive/CMYK or mislabeled format)
      try {
        const pngBytes = await convertImageToLosslessPngBytes(
          bytes,
          asset.mimeType || 'image/png'
        );
        embeddedImages.set(asset.id, await pdfDoc.embedPng(pngBytes));
      } catch {
        // Skip unreadable image
      }
    }
  }

  const slotsPerSheet = getEffectiveSlotsPerSheet(project);
  const sheets = paginateRecordsIntoSheets(records, slotsPerSheet);
  const omitEmptySectors = options.omitEmptySectors ?? true;
  const allPages = buildPrintablePages(sheets, effectiveDuplex);
  const selectedPageSet =
    options.selectedPageNumbers && options.selectedPageNumbers.length > 0
      ? new Set(options.selectedPageNumbers)
      : null;
  const pagesToRender = selectedPageSet
    ? allPages.filter((p) => selectedPageSet.has(p.pageNumber))
    : allPages;

  const renderPageSide = (
    side: PageSide,
    slotRecords: (DataRecord | null)[]
  ) => {
    const page = pdfDoc.addPage([pageWidthPt, pageHeightPt]);
    const template = side === 'front' ? project.front : project.back;

    // Page background
    if (template.backgroundColor && template.backgroundColor !== '#FFFFFF') {
      page.drawRectangle({
        x: 0,
        y: 0,
        width: pageWidthPt,
        height: pageHeightPt,
        color: hexToRgb(template.backgroundColor),
      });
    }

    if (project.paper.showRegistrationMarks && template.slots.length > 0) {
      const marksSlots = omitEmptySectors
        ? template.slots.filter((s) => Boolean(slotRecords[s.index - 1]))
        : template.slots;
      if (marksSlots.length > 0) {
        drawRegistrationMarks(page, marksSlots, paperH);
      }
    }

    const sortedElements = [...template.elements]
      .filter((el) => el.visible)
      .sort((a, b) => a.zIndex - b.zIndex);

    for (const el of sortedElements) {
      const { shouldRender, record: recordForEl } = shouldRenderElementOnSheet(
        el,
        template.elements,
        template.slots,
        slotRecords,
        omitEmptySectors
      );
      if (!shouldRender) continue;

      const xMm =
        side === 'back' && project.paper.mirrorBackHorizontally
          ? paperW - (el.xMm + el.widthMm)
          : el.xMm;

      const rect = editorRectToPdfRect(
        xMm,
        el.yMm,
        el.widthMm,
        el.heightMm,
        paperH
      );

      if (el.type === 'image') {
        drawImageElementToPdf(
          page,
          el,
          rect,
          embeddedImages,
          embeddedPdfPages
        );
      } else {
        drawTextElementToPdf(page, el, rect, recordForEl, fontMap);
      }
    }
  };

  for (const pageDesc of pagesToRender) {
    renderPageSide(pageDesc.side, pageDesc.slotRecords);
  }

  const pdfBytes = await pdfDoc.save();
  const timestamp = new Date().toISOString().slice(0, 10);
  const tag =
    category === 'Frente'
      ? 'frente'
      : category === 'Verso'
      ? 'verso'
      : category === 'Reimpressao'
      ? 'reimpressao'
      : 'completo_frente_verso';

  const fileName = `${project.folderName}_lote_${String(batchNumber).padStart(
    3,
    '0'
  )}_${tag}_${timestamp}.pdf`;

  const uniqueSheetCount = new Set(pagesToRender.map((p) => p.sheetNumber)).size;

  return {
    pdfBytes,
    fileName,
    relativePath: `PDFs/${category}/${fileName}`,
    sheetCount: uniqueSheetCount,
    pageCount: pdfDoc.getPageCount(),
    category,
  };
}

function drawImageElementToPdf(
  page: PDFPage,
  el: ImageElement,
  rect: { xPt: number; yPt: number; widthPt: number; heightPt: number },
  embeddedImages: Map<string, PDFImage>,
  embeddedPdfPages: Map<
    string,
    Awaited<ReturnType<PDFDocument['embedPdf']>>[number]
  >
) {
  const img = embeddedImages.get(el.assetId);
  const pdfEmbed = embeddedPdfPages.get(el.assetId);

  if (!img && !pdfEmbed) return;

  const sourceW = img ? img.width : pdfEmbed!.width;
  const sourceH = img ? img.height : pdfEmbed!.height;

  let drawX = rect.xPt;
  let drawY = rect.yPt;
  let drawW = rect.widthPt;
  let drawH = rect.heightPt;

  if (el.fitMode === 'contain' && sourceW > 0 && sourceH > 0) {
    const scale = Math.min(rect.widthPt / sourceW, rect.heightPt / sourceH);
    drawW = sourceW * scale;
    drawH = sourceH * scale;
    drawX = rect.xPt + (rect.widthPt - drawW) / 2;
    drawY = rect.yPt + (rect.heightPt - drawH) / 2;
  } else if (el.fitMode === 'cover' && sourceW > 0 && sourceH > 0) {
    const scale = Math.max(rect.widthPt / sourceW, rect.heightPt / sourceH);
    drawW = sourceW * scale;
    drawH = sourceH * scale;
    drawX = rect.xPt + (rect.widthPt - drawW) / 2;
    drawY = rect.yPt + (rect.heightPt - drawH) / 2;
  }

  const needsClip = el.fitMode === 'cover';
  if (needsClip) {
    page.pushOperators(
      pushGraphicsState(),
      moveTo(rect.xPt, rect.yPt),
      lineTo(rect.xPt + rect.widthPt, rect.yPt),
      lineTo(rect.xPt + rect.widthPt, rect.yPt + rect.heightPt),
      lineTo(rect.xPt, rect.yPt + rect.heightPt),
      lineTo(rect.xPt, rect.yPt),
      clip(),
      endPath()
    );
  }

  if (img) {
    page.drawImage(img, {
      x: drawX,
      y: drawY,
      width: drawW,
      height: drawH,
      opacity: el.opacity,
      rotate: el.rotation ? degrees(-el.rotation) : undefined,
    });
  } else if (pdfEmbed) {
    page.drawPage(pdfEmbed, {
      x: drawX,
      y: drawY,
      xScale: drawW / Math.max(1, pdfEmbed.width),
      yScale: drawH / Math.max(1, pdfEmbed.height),
      opacity: el.opacity,
      rotate: el.rotation ? degrees(-el.rotation) : undefined,
    });
  }

  if (needsClip) {
    page.pushOperators(popGraphicsState());
  }
}

function drawTextElementToPdf(
  page: PDFPage,
  el: TextElement,
  rect: { xPt: number; yPt: number; widthPt: number; heightPt: number },
  record: DataRecord | null,
  fontMap: Awaited<ReturnType<typeof loadFontMap>>
) {
  const resolved = sanitizeWinAnsiText(resolveTextForRecord(el, record));
  const fit = fitTextToBox(
    resolved,
    el.widthMm,
    el.heightMm,
    el.fontSizePt,
    el.minFontSizePt,
    el.paddingMm,
    el.wrapText,
    el.autoShrink,
    el.letterSpacing
  );

  const font = pickFont(fontMap, el);
  const fontSize = fit.fittedFontSizePt;
  const lineHeightPt = fontSize * 1.25;
  const padPt = mmToPdfPt(el.paddingMm);
  const color = hexToRgb(el.color);

  const totalTextHeightPt = fit.lines.length * lineHeightPt;
  let startTopY = rect.yPt + rect.heightPt - padPt - fontSize * 0.85;

  if (el.verticalAlign === 'middle') {
    startTopY =
      rect.yPt +
      rect.heightPt / 2 +
      totalTextHeightPt / 2 -
      lineHeightPt * 0.85;
  } else if (el.verticalAlign === 'bottom') {
    startTopY =
      rect.yPt + padPt + (fit.lines.length - 1) * lineHeightPt + fontSize * 0.15;
  }

  fit.lines.forEach((line, idx) => {
    const cleanLine = sanitizeWinAnsiText(line);
    if (!cleanLine) return;

    let textWidth = 0;
    try {
      textWidth = font.widthOfTextAtSize(cleanLine, fontSize);
    } catch {
      textWidth = cleanLine.length * fontSize * 0.5;
    }

    let xPt = rect.xPt + padPt;
    if (el.align === 'center') {
      xPt = rect.xPt + (rect.widthPt - textWidth) / 2;
    } else if (el.align === 'right') {
      xPt = rect.xPt + rect.widthPt - padPt - textWidth;
    }

    const yPt = startTopY - idx * lineHeightPt;

    page.drawText(cleanLine, {
      x: xPt,
      y: yPt,
      size: fontSize,
      font,
      color,
      opacity: el.opacity,
      rotate: el.rotation ? degrees(-el.rotation) : undefined,
    });

    if (el.underline) {
      page.drawLine({
        start: { x: xPt, y: yPt - 1.5 },
        end: { x: xPt + textWidth, y: yPt - 1.5 },
        thickness: Math.max(0.6, fontSize * 0.06),
        color,
        opacity: el.opacity,
      });
    }
  });
}

export function extractTemplatePreviewElements(
  elements: CanvasElement[]
): CanvasElement[] {
  return elements.filter((e) => e.visible);
}
