import type { DataRecord, TextElement } from '../types/printMaster';
import { ptToMm } from './layoutEngine';

export interface SheetAssignment {
  sheetNumber: number; // 1-based sheet index
  slots: (DataRecord | null)[]; // exact slot order; trailing empty slots remain null
}

export interface TextFitResult {
  resolvedText: string;
  fittedFontSizePt: number;
  lines: string[];
  isOverflow: boolean;
}

const VARIABLE_REGEX = /\{\{\s*([^}]+?)\s*\}\}/g;

export function extractTemplateVariables(text: string): string[] {
  const vars = new Set<string>();
  let match: RegExpExecArray | null;
  const regex = new RegExp(VARIABLE_REGEX.source, 'g');
  while ((match = regex.exec(text)) !== null) {
    if (match[1]) {
      vars.add(match[1].trim());
    }
  }
  return Array.from(vars);
}

/**
 * Resolves a text element's content for a given record.
 * Supports both direct column binding (boundColumn) and inline {{COLUMN}} placeholders.
 */
export function resolveTextForRecord(
  element: Pick<TextElement, 'text' | 'isDynamic' | 'boundColumn'>,
  record: DataRecord | null | undefined
): string {
  if (!record) {
    return element.isDynamic && element.boundColumn
      ? `{{${element.boundColumn}}}`
      : element.text;
  }

  if (element.isDynamic && element.boundColumn) {
    const colKey = element.boundColumn;
    if (colKey === 'NUMERO_SEQUENCIAL' || colKey === '#') {
      return String(record.seqNumber);
    }
    const directVal = findFieldValueCaseInsensitive(record.fields, colKey);
    if (element.text.includes('{{')) {
      return substitutePlaceholders(element.text, record);
    }
    return directVal ?? '';
  }

  if (element.text.includes('{{')) {
    return substitutePlaceholders(element.text, record);
  }

  return element.text;
}

function findFieldValueCaseInsensitive(
  fields: Record<string, string>,
  key: string
): string | undefined {
  if (key in fields) return fields[key];
  const lower = key.toLowerCase();
  for (const [k, v] of Object.entries(fields)) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

export function substitutePlaceholders(
  template: string,
  record: DataRecord
): string {
  return template.replace(VARIABLE_REGEX, (_, rawKey: string) => {
    const key = rawKey.trim();
    if (key === 'NUMERO' || key === 'NUMERO_SEQUENCIAL' || key === 'SEQ') {
      return String(record.seqNumber);
    }
    return findFieldValueCaseInsensitive(record.fields, key) ?? '';
  });
}

function wrapTextLines(
  text: string,
  maxCharsPerLine: number,
  wrapText: boolean
): string[] {
  const paragraphs = text.split(/\r?\n/);
  if (!wrapText) return paragraphs;

  const limit = Math.max(1, Math.floor(maxCharsPerLine));
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (para.length === 0) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!current) {
        if (word.length <= limit) {
          current = word;
        } else {
          // Break single oversized word cleanly
          let remaining = word;
          while (remaining.length > limit) {
            lines.push(remaining.slice(0, limit));
            remaining = remaining.slice(limit);
          }
          current = remaining;
        }
      } else if (current.length + 1 + word.length <= limit) {
        current = `${current} ${word}`;
      } else {
        lines.push(current);
        if (word.length <= limit) {
          current = word;
        } else {
          let remaining = word;
          while (remaining.length > limit) {
            lines.push(remaining.slice(0, limit));
            remaining = remaining.slice(limit);
          }
          current = remaining;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

/**
 * Evaluates line wrapping, auto-shrink font sizing, and overflow state
 * deterministically in physical mm so preview and PDF output agree.
 */
export function fitTextToBox(
  text: string,
  boxWidthMm: number,
  boxHeightMm: number,
  fontSizePt: number,
  minFontSizePt: number,
  paddingMm: number,
  wrapText: boolean,
  autoShrink: boolean,
  letterSpacing = 0
): TextFitResult {
  const usableW = Math.max(2, boxWidthMm - paddingMm * 2);
  const usableH = Math.max(2, boxHeightMm - paddingMm * 2);
  const minPt = Math.max(4, Math.min(fontSizePt, minFontSizePt || 6));

  let currentPt = Math.max(minPt, fontSizePt);
  let bestLines: string[] = [text];
  let isOverflow = false;

  const evalAtSize = (pt: number) => {
    const charWidthMm = ptToMm(pt) * 0.54 + Math.max(0, letterSpacing * 0.25);
    const lineHeightMm = ptToMm(pt) * 1.25;
    const maxCharsPerLine = Math.max(1, Math.floor(usableW / Math.max(0.5, charWidthMm)));
    const lines = wrapTextLines(text, maxCharsPerLine, wrapText);
    const maxLineLength = lines.reduce((m, l) => Math.max(m, l.length), 0);
    const fitsWidth = wrapText || maxLineLength <= maxCharsPerLine;
    const totalHeightMm = lines.length * lineHeightMm;
    const fitsHeight = totalHeightMm <= usableH + 0.2;
    return { lines, fits: fitsWidth && fitsHeight };
  };

  if (autoShrink) {
    while (currentPt > minPt) {
      const check = evalAtSize(currentPt);
      bestLines = check.lines;
      if (check.fits) {
        return {
          resolvedText: text,
          fittedFontSizePt: Number(currentPt.toFixed(1)),
          lines: check.lines,
          isOverflow: false,
        };
      }
      currentPt = Math.max(minPt, currentPt - 0.5);
    }
    const finalCheck = evalAtSize(minPt);
    bestLines = finalCheck.lines;
    isOverflow = !finalCheck.fits;
    return {
      resolvedText: text,
      fittedFontSizePt: Number(minPt.toFixed(1)),
      lines: bestLines,
      isOverflow,
    };
  }

  const check = evalAtSize(currentPt);
  return {
    resolvedText: text,
    fittedFontSizePt: Number(currentPt.toFixed(1)),
    lines: check.lines,
    isOverflow: !check.fits,
  };
}

/**
 * Distributes records sequentially across sheets without shifting records
 * to fill empty trailing slots on the final sheet.
 */
export function paginateRecordsIntoSheets(
  records: DataRecord[],
  slotsPerSheet: number
): SheetAssignment[] {
  const safeSlots = Math.max(1, Math.floor(slotsPerSheet));
  if (records.length === 0) return [];

  const sheets: SheetAssignment[] = [];
  const totalSheets = Math.ceil(records.length / safeSlots);

  for (let s = 0; s < totalSheets; s++) {
    const start = s * safeSlots;
    const slots: (DataRecord | null)[] = [];
    for (let slotIdx = 0; slotIdx < safeSlots; slotIdx++) {
      slots.push(records[start + slotIdx] ?? null);
    }
    sheets.push({
      sheetNumber: s + 1,
      slots,
    });
  }

  return sheets;
}
