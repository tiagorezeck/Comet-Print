import type {
  CanvasElement,
  LayoutDistributionConfig,
  PaperConfig,
  SlotBox,
} from '../types/printMaster';

export const A4_WIDTH_MM = 210;
export const A4_HEIGHT_MM = 297;
export const MM_TO_PT = 72 / 25.4; // 2.834645669291339
export const PT_TO_MM = 25.4 / 72;

export function mmToPdfPt(mm: number): number {
  return mm * MM_TO_PT;
}

export function ptToMm(pt: number): number {
  return pt * PT_TO_MM;
}

export function formatUnit(mm: number, unit: 'mm' | 'cm' = 'mm'): string {
  if (unit === 'cm') {
    return `${(mm / 10).toFixed(2)} cm`;
  }
  return `${mm.toFixed(1)} mm`;
}

export function getEffectivePaperDimensions(paper: PaperConfig): {
  widthMm: number;
  heightMm: number;
} {
  const baseW = paper.widthMm > 0 ? paper.widthMm : A4_WIDTH_MM;
  const baseH = paper.heightMm > 0 ? paper.heightMm : A4_HEIGHT_MM;

  if (paper.orientation === 'landscape') {
    return {
      widthMm: Math.max(baseW, baseH),
      heightMm: Math.min(baseW, baseH),
    };
  }
  return {
    widthMm: Math.min(baseW, baseH),
    heightMm: Math.max(baseW, baseH),
  };
}

export interface PrintableBounds {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  paperWidthMm: number;
  paperHeightMm: number;
}

export function getPrintableBounds(paper: PaperConfig): PrintableBounds {
  const { widthMm: paperWidthMm, heightMm: paperHeightMm } =
    getEffectivePaperDimensions(paper);

  const safeLeft = Math.max(paper.marginLeftMm, paper.nonPrintableMarginMm);
  const safeRight = Math.max(paper.marginRightMm, paper.nonPrintableMarginMm);
  const safeTop = Math.max(paper.marginTopMm, paper.nonPrintableMarginMm);
  const safeBottom = Math.max(paper.marginBottomMm, paper.nonPrintableMarginMm);

  const widthMm = Math.max(10, paperWidthMm - safeLeft - safeRight);
  const heightMm = Math.max(10, paperHeightMm - safeTop - safeBottom);

  return {
    xMm: safeLeft,
    yMm: safeTop,
    widthMm,
    heightMm,
    paperWidthMm,
    paperHeightMm,
  };
}

export interface DistributionResult {
  columns: number;
  rows: number;
  perSheet: number;
  unitWidthMm: number;
  unitHeightMm: number;
  utilizationPercent: number;
  sheetsRequired: number;
  slots: SlotBox[];
  fitsPrintableArea: boolean;
}

/**
 * Computes non-overlapping unit slots across the printable area of the sheet.
 * In 'auto' mode, calculates the maximum columns and rows that fit cleanly
 * for the requested unit dimensions (or divides evenly when unit dimensions exceed bounds).
 */
export function calculateAutoDistribution(
  paper: PaperConfig,
  config: LayoutDistributionConfig,
  totalRecordsCount = 0
): DistributionResult {
  const bounds = getPrintableBounds(paper);
  const gapX = Math.max(0, config.gapXMm);
  const gapY = Math.max(0, config.gapYMm);

  let unitW = Math.max(5, config.unitWidthMm);
  let unitH = Math.max(5, config.unitHeightMm);
  let cols = Math.max(1, Math.floor(config.columns));
  let rows = Math.max(1, Math.floor(config.rows));

  if (config.mode === 'auto') {
    // Fit as many units of (unitW x unitH) as possible inside printable bounds
    const maxCols = Math.max(
      1,
      Math.floor((bounds.widthMm + gapX + 0.001) / (unitW + gapX))
    );
    const maxRows = Math.max(
      1,
      Math.floor((bounds.heightMm + gapY + 0.001) / (unitH + gapY))
    );
    cols = maxCols;
    rows = maxRows;
  } else {
    // Manual cols & rows: if respectPrintableArea is active, ensure units do not overlap
    const maxUnitW = (bounds.widthMm - gapX * (cols - 1)) / cols;
    const maxUnitH = (bounds.heightMm - gapY * (rows - 1)) / rows;
    if (config.respectPrintableArea) {
      unitW = Math.min(unitW, Math.max(5, maxUnitW));
      unitH = Math.min(unitH, Math.max(5, maxUnitH));
    }
  }

  const totalGridW = cols * unitW + Math.max(0, cols - 1) * gapX;
  const totalGridH = rows * unitH + Math.max(0, rows - 1) * gapY;

  const fitsPrintableArea =
    totalGridW <= bounds.widthMm + 0.05 && totalGridH <= bounds.heightMm + 0.05;

  // Center the grid within the printable bounds so front/back symmetry stays clean
  const startX = bounds.xMm + Math.max(0, (bounds.widthMm - totalGridW) / 2);
  const startY = bounds.yMm + Math.max(0, (bounds.heightMm - totalGridH) / 2);

  const slots: SlotBox[] = [];
  const maxUnits =
    config.totalUnitsTarget > 0
      ? Math.min(cols * rows, config.totalUnitsTarget)
      : cols * rows;

  let index = 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (index > maxUnits) break;
      slots.push({
        index,
        row: r,
        col: c,
        xMm: Number((startX + c * (unitW + gapX)).toFixed(2)),
        yMm: Number((startY + r * (unitH + gapY)).toFixed(2)),
        widthMm: Number(unitW.toFixed(2)),
        heightMm: Number(unitH.toFixed(2)),
      });
      index++;
    }
  }

  const perSheet = slots.length;
  const usedArea = perSheet * unitW * unitH;
  const sheetArea = bounds.paperWidthMm * bounds.paperHeightMm;
  const utilizationPercent = Number(
    Math.min(100, (usedArea / Math.max(1, sheetArea)) * 100).toFixed(1)
  );

  const targetCount =
    totalRecordsCount > 0
      ? totalRecordsCount
      : Math.max(perSheet, config.totalUnitsTarget || perSheet);
  const sheetsRequired = Math.max(1, Math.ceil(targetCount / Math.max(1, perSheet)));

  return {
    columns: cols,
    rows,
    perSheet,
    unitWidthMm: Number(unitW.toFixed(2)),
    unitHeightMm: Number(unitH.toFixed(2)),
    utilizationPercent,
    sheetsRequired,
    slots,
    fitsPrintableArea,
  };
}

/**
 * Computes the exact physical position of a slot on the BACK sheet
 * so that when printed duplex (long-edge or short-edge flip),
 * Posição i Verso aligns physically behind Posição i Frente.
 */
export function computeCorrespondingBackSlot(
  frontSlot: SlotBox,
  paper: PaperConfig
): SlotBox {
  const { widthMm: paperW, heightMm: paperH } = getEffectivePaperDimensions(paper);

  // Determine whether duplex flip mirrors along X (left-right) or Y (top-bottom)
  const mirrorsX =
    (paper.duplexFlipEdge === 'long' && paperH >= paperW) ||
    (paper.duplexFlipEdge === 'short' && paperW > paperH);

  const backX = mirrorsX
    ? paperW - (frontSlot.xMm + frontSlot.widthMm)
    : frontSlot.xMm;

  const backY = mirrorsX
    ? frontSlot.yMm
    : paperH - (frontSlot.yMm + frontSlot.heightMm);

  return {
    ...frontSlot,
    xMm: Number(backX.toFixed(2)),
    yMm: Number(backY.toFixed(2)),
  };
}

export function computeBackSlotsFromFront(
  frontSlots: SlotBox[],
  paper: PaperConfig
): SlotBox[] {
  return frontSlots.map((slot) => computeCorrespondingBackSlot(slot, paper));
}

/**
 * Converts top-left editor mm rectangle into bottom-left PDF point coordinates.
 */
export function editorRectToPdfRect(
  xMm: number,
  yMm: number,
  widthMm: number,
  heightMm: number,
  paperHeightMm: number
): { xPt: number; yPt: number; widthPt: number; heightPt: number } {
  return {
    xPt: mmToPdfPt(xMm),
    yPt: mmToPdfPt(paperHeightMm - (yMm + heightMm)),
    widthPt: mmToPdfPt(widthMm),
    heightPt: mmToPdfPt(heightMm),
  };
}

export function snapValueMm(valueMm: number, gridSizeMm: number, snap: boolean): number {
  if (!snap || gridSizeMm <= 0) return Number(valueMm.toFixed(2));
  return Number((Math.round(valueMm / gridSizeMm) * gridSizeMm).toFixed(2));
}

export function alignElements(
  elements: CanvasElement[],
  selectedIds: string[],
  alignment: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom',
  paper: PaperConfig
): CanvasElement[] {
  if (selectedIds.length === 0) return elements;
  const { widthMm: paperW, heightMm: paperH } = getEffectivePaperDimensions(paper);
  const selected = elements.filter((el) => selectedIds.includes(el.id) && !el.locked);
  if (selected.length === 0) return elements;

  let refMinX = 0;
  let refMaxX = paperW;
  let refMinY = 0;
  let refMaxY = paperH;

  if (selected.length > 1) {
    refMinX = Math.min(...selected.map((e) => e.xMm));
    refMaxX = Math.max(...selected.map((e) => e.xMm + e.widthMm));
    refMinY = Math.min(...selected.map((e) => e.yMm));
    refMaxY = Math.max(...selected.map((e) => e.yMm + e.heightMm));
  }

  return elements.map((el) => {
    if (!selectedIds.includes(el.id) || el.locked) return el;
    switch (alignment) {
      case 'left':
        return { ...el, xMm: Number(refMinX.toFixed(2)) };
      case 'center':
        return {
          ...el,
          xMm: Number(((refMinX + refMaxX) / 2 - el.widthMm / 2).toFixed(2)),
        };
      case 'right':
        return { ...el, xMm: Number((refMaxX - el.widthMm).toFixed(2)) };
      case 'top':
        return { ...el, yMm: Number(refMinY.toFixed(2)) };
      case 'middle':
        return {
          ...el,
          yMm: Number(((refMinY + refMaxY) / 2 - el.heightMm / 2).toFixed(2)),
        };
      case 'bottom':
        return { ...el, yMm: Number((refMaxY - el.heightMm).toFixed(2)) };
    }
  });
}

/**
 * Duplicates template elements authored inside Slot 1 (or any source slot)
 * across all slots on the page, preserving relative offset within each slot.
 */
export function replicateSlotElementsAcrossSheet(
  elements: CanvasElement[],
  slots: SlotBox[],
  sourceSlotIndex = 1
): CanvasElement[] {
  if (slots.length <= 1) return elements;
  const sourceSlot = slots.find((s) => s.index === sourceSlotIndex) ?? slots[0];
  if (!sourceSlot) return elements;

  const sourceElements = elements.filter((el) => el.slotIndex === sourceSlot.index);
  const nonSlotElements = elements.filter((el) => !el.slotIndex);

  if (sourceElements.length === 0) return elements;

  const replicated: CanvasElement[] = [...nonSlotElements];

  for (const slot of slots) {
    if (slot.index === sourceSlot.index) {
      replicated.push(...sourceElements);
      continue;
    }
    const dx = slot.xMm - sourceSlot.xMm;
    const dy = slot.yMm - sourceSlot.yMm;
    for (const srcEl of sourceElements) {
      replicated.push({
        ...srcEl,
        id: `${srcEl.id}_slot_${slot.index}_${Math.random().toString(36).slice(2, 6)}`,
        name: `${srcEl.name.replace(/\s*\(Pos\.\s*\d+\)$/, '')} (Pos. ${slot.index})`,
        slotIndex: slot.index,
        xMm: Number((srcEl.xMm + dx).toFixed(2)),
        yMm: Number((srcEl.yMm + dy).toFixed(2)),
      });
    }
  }

  return replicated;
}

/**
 * Determines how many records fit on each physical sheet by taking the highest
 * slot count across defined slots and assigned sequence indices on elements.
 * This ensures 2-by-2 (or N-by-N) sequencing works even when the user places
 * multiple images/texts manually without running Auto-Distribution.
 */
export function getEffectiveSlotsPerSheet(project: {
  front: { slots: SlotBox[]; elements: CanvasElement[] };
  back: { slots: SlotBox[]; elements: CanvasElement[] };
}): number {
  let maxSlot = Math.max(project.front.slots.length, project.back.slots.length);
  for (const el of project.front.elements) {
    if (el.slotIndex && el.slotIndex >= 1 && el.slotIndex > maxSlot) {
      maxSlot = el.slotIndex;
    }
  }
  for (const el of project.back.elements) {
    if (el.slotIndex && el.slotIndex >= 1 && el.slotIndex > maxSlot) {
      maxSlot = el.slotIndex;
    }
  }
  return Math.max(1, maxSlot);
}

/**
 * Resolves the 1-based sheet sequence position for any element.
 * If a text element is linked to an image (linkedImageId), it inherits
 * that image's sequence slot when assigned.
 */
export function resolveElementSequenceSlot(
  el: CanvasElement,
  pageElements: CanvasElement[]
): number | undefined {
  if (el.type === 'text' && el.linkedImageId) {
    const linkedImg = pageElements.find(
      (item) => item.id === el.linkedImageId && item.type === 'image'
    );
    if (linkedImg?.slotIndex && linkedImg.slotIndex >= 1) {
      return linkedImg.slotIndex;
    }
  }
  return el.slotIndex && el.slotIndex >= 1 ? el.slotIndex : undefined;
}

function sortReadingOrder<T extends CanvasElement>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const rowDiff = Math.round(a.yMm / 15) - Math.round(b.yMm / 15);
    if (rowDiff !== 0) return rowDiff;
    if (Math.abs(a.yMm - b.yMm) > 15) return a.yMm - b.yMm;
    return a.xMm - b.xMm;
  });
}

/**
 * Automatically pairs images and texts in reading order (1, 2, 3...) so each
 * image and its associated text share the same sheet sequence slot.
 */
export function autoSequencePageElements(
  elements: CanvasElement[]
): { elements: CanvasElement[]; assignedPositions: number } {
  const images = sortReadingOrder(elements.filter((el) => el.type === 'image'));
  const texts = sortReadingOrder(elements.filter((el) => el.type === 'text'));

  if (images.length === 0 && texts.length === 0) {
    return { elements, assignedPositions: 1 };
  }

  const imageSlotMap = new Map<string, number>();
  images.forEach((img, idx) => {
    imageSlotMap.set(img.id, idx + 1);
  });

  if (images.length >= 1) {
    // Pair each text to its linked image, containing image, or nearest image
    const updated = elements.map((el) => {
      if (el.type === 'image') {
        const slot = imageSlotMap.get(el.id) ?? 1;
        return { ...el, slotIndex: slot };
      }

      if (el.linkedImageId && imageSlotMap.has(el.linkedImageId)) {
        return {
          ...el,
          slotIndex: imageSlotMap.get(el.linkedImageId),
        };
      }

      const cx = el.xMm + el.widthMm / 2;
      const cy = el.yMm + el.heightMm / 2;

      // Prefer an image whose box encloses the text center; otherwise nearest center
      let bestImg = images.find(
        (img) =>
          cx >= img.xMm &&
          cx <= img.xMm + img.widthMm &&
          cy >= img.yMm &&
          cy <= img.yMm + img.heightMm
      );

      if (!bestImg) {
        let bestDist = Infinity;
        for (const img of images) {
          const icx = img.xMm + img.widthMm / 2;
          const icy = img.yMm + img.heightMm / 2;
          const d = Math.hypot(cx - icx, cy - icy);
          if (d < bestDist) {
            bestDist = d;
            bestImg = img;
          }
        }
      }

      if (bestImg) {
        return {
          ...el,
          linkedImageId: bestImg.id,
          slotIndex: imageSlotMap.get(bestImg.id) ?? 1,
        };
      }

      return el;
    });

    return {
      elements: updated,
      assignedPositions: images.length,
    };
  }

  // No images on page: sequence texts 1, 2, 3... in reading order
  const textSlotMap = new Map<string, number>();
  texts.forEach((t, idx) => {
    textSlotMap.set(t.id, idx + 1);
  });

  return {
    elements: elements.map((el) =>
      el.type === 'text' ? { ...el, slotIndex: textSlotMap.get(el.id) ?? 1 } : el
    ),
    assignedPositions: Math.max(1, texts.length),
  };
}

