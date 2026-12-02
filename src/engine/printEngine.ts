import type {
  CanvasElement,
  DataRecord,
  PageSide,
  SlotBox,
} from '../types/printMaster';
import { resolveElementSequenceSlot } from './layoutEngine';
import type { SheetAssignment } from './personalizationEngine';

export type PrintSidesMode = 'front-only' | 'back-only' | 'both';
export type PageRangeMode = 'all' | 'first' | 'range' | 'odd' | 'even';

export interface PrintablePageDescriptor {
  pageNumber: number; // 1-based page number within the print job
  sheetNumber: number; // 1-based physical sheet number
  side: PageSide;
  slotRecords: (DataRecord | null)[];
  activeCount: number;
  totalSectors: number;
  isPartialOddSheet: boolean;
}

export interface PageRangeParseResult {
  pages: number[];
  error: string | null;
}

/**
 * Expands paginated sheets into concrete print pages based on front/back selection.
 */
export function buildPrintablePages(
  sheets: SheetAssignment[],
  sidesMode: PrintSidesMode
): PrintablePageDescriptor[] {
  const pages: PrintablePageDescriptor[] = [];
  let pageNum = 1;

  for (const sheet of sheets) {
    const activeCount = sheet.slots.filter(Boolean).length;
    const totalSectors = sheet.slots.length;
    const isPartialOddSheet = activeCount > 0 && activeCount < totalSectors;

    if (sidesMode === 'both' || sidesMode === 'front-only') {
      pages.push({
        pageNumber: pageNum++,
        sheetNumber: sheet.sheetNumber,
        side: 'front',
        slotRecords: sheet.slots,
        activeCount,
        totalSectors,
        isPartialOddSheet,
      });
    }

    if (sidesMode === 'both' || sidesMode === 'back-only') {
      pages.push({
        pageNumber: pageNum++,
        sheetNumber: sheet.sheetNumber,
        side: 'back',
        slotRecords: sheet.slots,
        activeCount,
        totalSectors,
        isPartialOddSheet,
      });
    }
  }

  return pages;
}

/**
 * Parses page selection ("Todas", "Somente 1ª página", "1-3, 5", "Ímpares", "Pares")
 * into sorted, deduplicated 1-based page numbers within [1..totalPages].
 */
export function parsePageRange(
  mode: PageRangeMode,
  rangeInput: string,
  totalPages: number
): PageRangeParseResult {
  if (totalPages <= 0) {
    return { pages: [], error: 'Nenhuma página disponível para impressão.' };
  }

  if (mode === 'all') {
    return {
      pages: Array.from({ length: totalPages }, (_, i) => i + 1),
      error: null,
    };
  }

  if (mode === 'first') {
    return { pages: [1], error: null };
  }

  if (mode === 'odd') {
    const pages: number[] = [];
    for (let p = 1; p <= totalPages; p += 2) pages.push(p);
    return { pages, error: null };
  }

  if (mode === 'even') {
    const pages: number[] = [];
    for (let p = 2; p <= totalPages; p += 2) pages.push(p);
    if (pages.length === 0) {
      return { pages: [], error: 'Não há páginas pares neste documento.' };
    }
    return { pages, error: null };
  }

  const trimmed = rangeInput.trim();
  if (!trimmed) {
    return {
      pages: [],
      error: `Informe páginas entre 1 e ${totalPages} (ex.: 1-3, 5).`,
    };
  }

  const tokens = trimmed.split(/[;,]+/).map((t) => t.trim()).filter(Boolean);
  const selected = new Set<number>();

  for (const token of tokens) {
    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(token);
    if (rangeMatch) {
      let start = Number(rangeMatch[1]);
      let end = Number(rangeMatch[2]);
      if (start > end) {
        [start, end] = [end, start];
      }
      if (end < 1 || start > totalPages) {
        return {
          pages: [],
          error: `Intervalo "${token}" está fora de 1-${totalPages}.`,
        };
      }
      const clampedStart = Math.max(1, start);
      const clampedEnd = Math.min(totalPages, end);
      for (let p = clampedStart; p <= clampedEnd; p++) {
        selected.add(p);
      }
      continue;
    }

    if (/^\d+$/.test(token)) {
      const page = Number(token);
      if (page < 1 || page > totalPages) {
        return {
          pages: [],
          error: `Página ${page} está fora do intervalo 1-${totalPages}.`,
        };
      }
      selected.add(page);
      continue;
    }

    return {
      pages: [],
      error: `Formato inválido em "${token}". Use números ou intervalos como 1-3, 5.`,
    };
  }

  if (selected.size === 0) {
    return {
      pages: [],
      error: 'Nenhuma página válida selecionada.',
    };
  }

  return {
    pages: Array.from(selected).sort((a, b) => a - b),
    error: null,
  };
}

/**
 * Determines whether an element should be rendered for a given sheet's records
 * and which DataRecord binds to it.
 *
 * When omitEmptySectors is true (default), trailing unused sectors on an odd/partial
 * last sheet (e.g., Posição 2 when 9 names are printed 2-per-sheet) are omitted
 * completely — including their background artwork, texts, and marks — leaving that
 * half of the sheet blank.
 */
export function shouldRenderElementOnSheet(
  el: CanvasElement,
  pageElements: CanvasElement[],
  slots: SlotBox[],
  slotRecords: (DataRecord | null)[],
  omitEmptySectors = true
): { shouldRender: boolean; record: DataRecord | null } {
  const seqSlot = resolveElementSequenceSlot(el, pageElements);

  if (seqSlot && seqSlot >= 1) {
    const rec = slotRecords[seqSlot - 1] ?? null;
    if (omitEmptySectors && !rec) {
      return { shouldRender: false, record: null };
    }
    return { shouldRender: true, record: rec };
  }

  // Fallback for elements without explicit slotIndex inside a multi-slot grid
  if (omitEmptySectors && slots.length >= 2) {
    const cx = el.xMm + el.widthMm / 2;
    const cy = el.yMm + el.heightMm / 2;
    const containingSlot = slots.find(
      (slot) =>
        cx >= slot.xMm &&
        cx <= slot.xMm + slot.widthMm &&
        cy >= slot.yMm &&
        cy <= slot.yMm + slot.heightMm &&
        el.widthMm <= slot.widthMm + 6 &&
        el.heightMm <= slot.heightMm + 6
    );
    if (containingSlot) {
      const slotRec = slotRecords[containingSlot.index - 1] ?? null;
      if (!slotRec) {
        return { shouldRender: false, record: null };
      }
      return { shouldRender: true, record: slotRec };
    }
  }

  return { shouldRender: true, record: null };
}
