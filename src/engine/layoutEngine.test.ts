import test from 'node:test';
import assert from 'node:assert/strict';
import {
  A4_HEIGHT_MM,
  A4_WIDTH_MM,
  autoSequencePageElements,
  calculateAutoDistribution,
  computeCorrespondingBackSlot,
  editorRectToPdfRect,
  getEffectivePaperDimensions,
  getEffectiveSlotsPerSheet,
  mmToPdfPt,
  resolveElementSequenceSlot,
} from './layoutEngine';
import type {
  CanvasElement,
  ImageElement,
  LayoutDistributionConfig,
  PaperConfig,
  TextElement,
} from '../types/printMaster';

const basePaper: PaperConfig = {
  preset: 'A4',
  widthMm: A4_WIDTH_MM,
  heightMm: A4_HEIGHT_MM,
  orientation: 'portrait',
  marginTopMm: 10,
  marginBottomMm: 10,
  marginLeftMm: 10,
  marginRightMm: 10,
  nonPrintableMarginMm: 5,
  bleedMm: 0,
  duplexFlipEdge: 'long',
  mirrorBackHorizontally: false,
  showRegistrationMarks: true,
};

test('A4 dimensions swap cleanly between portrait and landscape', () => {
  const portrait = getEffectivePaperDimensions(basePaper);
  assert.equal(portrait.widthMm, 210);
  assert.equal(portrait.heightMm, 297);

  const landscape = getEffectivePaperDimensions({
    ...basePaper,
    orientation: 'landscape',
  });
  assert.equal(landscape.widthMm, 297);
  assert.equal(landscape.heightMm, 210);
});

test('Auto-distribution fits 4 badges (90x130mm) cleanly on A4 portrait without overlap', () => {
  const distConfig: LayoutDistributionConfig = {
    mode: 'auto',
    columns: 2,
    rows: 2,
    unitWidthMm: 90,
    unitHeightMm: 130,
    gapXMm: 5,
    gapYMm: 5,
    totalUnitsTarget: 0,
    respectPrintableArea: true,
  };

  const result = calculateAutoDistribution(basePaper, distConfig, 10);
  assert.equal(result.columns, 2);
  assert.equal(result.rows, 2);
  assert.equal(result.perSheet, 4);
  assert.equal(result.sheetsRequired, 3);
  assert.equal(result.fitsPrintableArea, true);
  assert.equal(result.slots.length, 4);

  // Verify zero overlap between Slot 1 and Slot 2 horizontally, Slot 1 and Slot 3 vertically
  const [s1, s2, s3] = result.slots;
  assert.ok(s1.xMm + s1.widthMm <= s2.xMm);
  assert.ok(s1.yMm + s1.heightMm <= s3.yMm);
});

test('Manual distribution clamps unit size to avoid overlapping inside printable area', () => {
  const distConfig: LayoutDistributionConfig = {
    mode: 'manual',
    columns: 2,
    rows: 1,
    unitWidthMm: 120, // too wide for 2 columns inside 190mm printable width
    unitHeightMm: 100,
    gapXMm: 10,
    gapYMm: 10,
    totalUnitsTarget: 2,
    respectPrintableArea: true,
  };

  const result = calculateAutoDistribution(basePaper, distConfig, 2);
  assert.equal(result.perSheet, 2);
  assert.equal(result.fitsPrintableArea, true);
  const [s1, s2] = result.slots;
  assert.ok(s1.xMm + s1.widthMm + 9.9 <= s2.xMm);
});

test('Duplex front/back slot correspondence aligns physically for long-edge and short-edge flip', () => {
  const frontSlot = {
    index: 1,
    row: 0,
    col: 0,
    xMm: 15,
    yMm: 20,
    widthMm: 85,
    heightMm: 55,
  };

  // Portrait long-edge flip mirrors horizontally (210 - (15 + 85) = 110)
  const backLong = computeCorrespondingBackSlot(frontSlot, basePaper);
  assert.equal(backLong.xMm, 110);
  assert.equal(backLong.yMm, 20);

  // Portrait short-edge flip mirrors vertically (297 - (20 + 55) = 222)
  const backShort = computeCorrespondingBackSlot(frontSlot, {
    ...basePaper,
    duplexFlipEdge: 'short',
  });
  assert.equal(backShort.xMm, 15);
  assert.equal(backShort.yMm, 222);
});

test('PDF coordinate conversion maps top-left mm to bottom-left PDF points accurately', () => {
  const rect = editorRectToPdfRect(10, 20, 100, 50, 297);
  assert.ok(Math.abs(rect.xPt - mmToPdfPt(10)) < 0.001);
  // Bottom of element is at 20 + 50 = 70mm from top -> 227mm from bottom
  assert.ok(Math.abs(rect.yPt - mmToPdfPt(227)) < 0.001);
  assert.ok(Math.abs(rect.widthPt - mmToPdfPt(100)) < 0.001);
  assert.ok(Math.abs(rect.heightPt - mmToPdfPt(50)) < 0.001);
});

test('autoSequencePageElements pairs 2 images and 2 texts into Posição 1 and Posição 2', () => {
  const img1: ImageElement = {
    id: 'img_1',
    name: 'Imagem 1',
    type: 'image',
    side: 'front',
    slotIndex: 1,
    assetId: 'a1',
    relativePath: 'Imagens/a1.png',
    xMm: 10,
    yMm: 10,
    widthMm: 190,
    heightMm: 130,
    rotation: 0,
    opacity: 1,
    fitMode: 'contain',
    keepAspectRatio: true,
    locked: false,
    visible: true,
    zIndex: 1,
  };
  const img2: ImageElement = {
    ...img1,
    id: 'img_2',
    name: 'Imagem 2',
    slotIndex: 1, // initially stuck on 1 before sequencing
    yMm: 150,
    zIndex: 2,
  };
  const txt1: TextElement = {
    id: 'txt_1',
    name: 'Texto 1',
    type: 'text',
    side: 'front',
    slotIndex: 1,
    xMm: 30,
    yMm: 60,
    widthMm: 150,
    heightMm: 15,
    rotation: 0,
    opacity: 1,
    locked: false,
    visible: true,
    zIndex: 3,
    text: '{{NOME}}',
    isDynamic: true,
    boundColumn: 'NOME',
    fontFamily: 'Helvetica',
    fontSizePt: 16,
    color: '#000000',
    bold: true,
    italic: false,
    underline: false,
    align: 'center',
    verticalAlign: 'middle',
    wrapText: true,
    autoShrink: true,
    minFontSizePt: 8,
    letterSpacing: 0,
    paddingMm: 1,
  };
  const txt2: TextElement = {
    ...txt1,
    id: 'txt_2',
    name: 'Texto 2',
    yMm: 200,
    zIndex: 4,
  };

  const sequenced = autoSequencePageElements([img1, img2, txt1, txt2]);
  assert.equal(sequenced.assignedPositions, 2);

  const outImg1 = sequenced.elements.find((e) => e.id === 'img_1')!;
  const outImg2 = sequenced.elements.find((e) => e.id === 'img_2')!;
  const outTxt1 = sequenced.elements.find((e) => e.id === 'txt_1') as TextElement;
  const outTxt2 = sequenced.elements.find((e) => e.id === 'txt_2') as TextElement;

  assert.equal(outImg1.slotIndex, 1);
  assert.equal(outImg2.slotIndex, 2);
  assert.equal(outTxt1.linkedImageId, 'img_1');
  assert.equal(outTxt1.slotIndex, 1);
  assert.equal(outTxt2.linkedImageId, 'img_2');
  assert.equal(outTxt2.slotIndex, 2);

  // Even with only 1 SlotBox defined, effective slots per sheet becomes 2
  const effSlots = getEffectiveSlotsPerSheet({
    front: {
      slots: [{ index: 1, row: 0, col: 0, xMm: 10, yMm: 10, widthMm: 190, heightMm: 277 }],
      elements: sequenced.elements as CanvasElement[],
    },
    back: { slots: [], elements: [] },
  });
  assert.equal(effSlots, 2);

  // Text linked to Image 2 dynamically follows Image 2 even if Image 2 moves to slot 3
  const movedImg2 = { ...outImg2, slotIndex: 3 };
  assert.equal(
    resolveElementSequenceSlot(outTxt2, [outImg1, movedImg2, outTxt1, outTxt2]),
    3
  );
});

