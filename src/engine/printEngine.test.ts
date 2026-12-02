import assert from 'node:assert/strict';
import test from 'node:test';
import type { DataRecord, ImageElement, SlotBox, TextElement } from '../types/printMaster';
import { paginateRecordsIntoSheets } from './personalizationEngine';
import {
  buildPrintablePages,
  parsePageRange,
  shouldRenderElementOnSheet,
} from './printEngine';

function makeRecord(seq: number): DataRecord {
  return {
    id: `rec_${seq}`,
    seqNumber: seq,
    fields: { NOME: `Nome ${seq}` },
    status: 'PENDENTE',
    createdAt: '2026-01-01T00:00:00.000Z',
    printHistory: [],
    reprintCount: 0,
  };
}

test('buildPrintablePages generates front-only (5p), back-only (5p), and both (10p) for 10 records 2-per-sheet', () => {
  const records = Array.from({ length: 10 }, (_, i) => makeRecord(i + 1));
  const sheets = paginateRecordsIntoSheets(records, 2);

  const frontPages = buildPrintablePages(sheets, 'front-only');
  assert.equal(frontPages.length, 5);
  assert.ok(frontPages.every((p) => p.side === 'front' && !p.isPartialOddSheet));

  const backPages = buildPrintablePages(sheets, 'back-only');
  assert.equal(backPages.length, 5);
  assert.ok(backPages.every((p) => p.side === 'back'));

  const bothPages = buildPrintablePages(sheets, 'both');
  assert.equal(bothPages.length, 10);
  assert.equal(bothPages[0].side, 'front');
  assert.equal(bothPages[0].sheetNumber, 1);
  assert.equal(bothPages[1].side, 'back');
  assert.equal(bothPages[1].sheetNumber, 1);
  assert.equal(bothPages[9].pageNumber, 10);
  assert.equal(bothPages[9].sheetNumber, 5);
});

test('parsePageRange handles all, first, custom ranges, odd/even, and invalid bounds', () => {
  assert.deepEqual(parsePageRange('all', '', 5), { pages: [1, 2, 3, 4, 5], error: null });
  assert.deepEqual(parsePageRange('first', '', 5), { pages: [1], error: null });
  assert.deepEqual(parsePageRange('odd', '', 5), { pages: [1, 3, 5], error: null });
  assert.deepEqual(parsePageRange('even', '', 5), { pages: [2, 4], error: null });
  assert.deepEqual(parsePageRange('range', '1-2, 5, 2', 5), {
    pages: [1, 2, 5],
    error: null,
  });
  assert.deepEqual(parsePageRange('range', '4-2', 5), {
    pages: [2, 3, 4],
    error: null,
  });

  const outOfRange = parsePageRange('range', '8', 5);
  assert.equal(outOfRange.pages.length, 0);
  assert.ok(outOfRange.error);
});

test('shouldRenderElementOnSheet omits sector 2 artwork & text on odd last sheet to save half the sheet', () => {
  const records = Array.from({ length: 9 }, (_, i) => makeRecord(i + 1));
  const sheets = paginateRecordsIntoSheets(records, 2);
  assert.equal(sheets.length, 5);

  const lastSheet = sheets[4];
  assert.equal(lastSheet.slots[0]?.seqNumber, 9);
  assert.equal(lastSheet.slots[1], null);

  const img1: ImageElement = {
    id: 'img1',
    name: 'Arte 1',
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
    id: 'img2',
    name: 'Arte 2',
    slotIndex: 2,
    yMm: 150,
  };
  const txt1: TextElement = {
    id: 'txt1',
    name: 'Texto 1',
    type: 'text',
    side: 'front',
    slotIndex: 1,
    linkedImageId: 'img1',
    xMm: 20,
    yMm: 60,
    widthMm: 150,
    heightMm: 14,
    rotation: 0,
    opacity: 1,
    locked: false,
    visible: true,
    zIndex: 2,
    text: '{{NOME}}',
    isDynamic: true,
    boundColumn: 'NOME',
    fontFamily: 'Helvetica',
    fontSizePt: 14,
    color: '#000000',
    bold: false,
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
    id: 'txt2',
    name: 'Texto 2',
    slotIndex: 2,
    linkedImageId: 'img2',
    yMm: 200,
  };

  const slots: SlotBox[] = [
    { index: 1, row: 0, col: 0, xMm: 10, yMm: 10, widthMm: 190, heightMm: 130 },
    { index: 2, row: 1, col: 0, xMm: 10, yMm: 150, widthMm: 190, heightMm: 130 },
  ];
  const elements = [img1, img2, txt1, txt2];

  assert.deepEqual(
    shouldRenderElementOnSheet(img1, elements, slots, lastSheet.slots, true),
    { shouldRender: true, record: lastSheet.slots[0] }
  );
  assert.deepEqual(
    shouldRenderElementOnSheet(txt1, elements, slots, lastSheet.slots, true),
    { shouldRender: true, record: lastSheet.slots[0] }
  );
  assert.deepEqual(
    shouldRenderElementOnSheet(img2, elements, slots, lastSheet.slots, true),
    { shouldRender: false, record: null }
  );
  assert.deepEqual(
    shouldRenderElementOnSheet(txt2, elements, slots, lastSheet.slots, true),
    { shouldRender: false, record: null }
  );
});
