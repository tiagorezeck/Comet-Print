import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractTemplateVariables,
  fitTextToBox,
  paginateRecordsIntoSheets,
  resolveTextForRecord,
} from './personalizationEngine';
import type { DataRecord } from '../types/printMaster';

function makeRecord(seq: number, name: string): DataRecord {
  return {
    id: `r_${seq}`,
    seqNumber: seq,
    fields: { NOME: name, EMPRESA: 'Gráfica Central' },
    status: 'PENDENTE',
    createdAt: '2026-12-02T10:00:00.000Z',
    printHistory: [],
    reprintCount: 0,
  };
}

test('extractTemplateVariables finds all mustache variables without duplicates', () => {
  const vars = extractTemplateVariables('Certificado para {{NOME}} da {{EMPRESA}} ({{NOME}})');
  assert.deepEqual(vars, ['NOME', 'EMPRESA']);
});

test('resolveTextForRecord substitutes dynamic column or inline placeholders', () => {
  const rec = makeRecord(12, 'Ana Beatriz Silva');
  assert.equal(
    resolveTextForRecord({ text: 'Texto padrão', isDynamic: true, boundColumn: 'NOME' }, rec),
    'Ana Beatriz Silva'
  );
  assert.equal(
    resolveTextForRecord(
      { text: 'Nº {{NUMERO}} - {{NOME}} ({{EMPRESA}})', isDynamic: false },
      rec
    ),
    'Nº 12 - Ana Beatriz Silva (Gráfica Central)'
  );
});

test('paginateRecordsIntoSheets preserves exact slot order and leaves trailing slots empty on last sheet', () => {
  const records = [1, 2, 3, 4, 5, 6].map((n) => makeRecord(n, `Pessoa ${n}`));
  const sheets = paginateRecordsIntoSheets(records, 4);

  assert.equal(sheets.length, 2);
  assert.deepEqual(
    sheets[0].slots.map((r) => r?.seqNumber ?? null),
    [1, 2, 3, 4]
  );
  assert.deepEqual(
    sheets[1].slots.map((r) => r?.seqNumber ?? null),
    [5, 6, null, null]
  );
});

test('fitTextToBox shrinks font size for long text and flags overflow if even min size exceeds box', () => {
  const longText = 'Participante com Nome Extremamente Longo Para Credencial Corporativa Internacional';
  const fitShrink = fitTextToBox(longText, 70, 12, 18, 8, 1, true, true);
  assert.ok(fitShrink.fittedFontSizePt < 18);
  assert.equal(fitShrink.isOverflow, false);

  const tinyBoxOverflow = fitTextToBox(longText, 20, 6, 16, 12, 1, false, true);
  assert.equal(tinyBoxOverflow.fittedFontSizePt, 12);
  assert.equal(tinyBoxOverflow.isOverflow, true);
});

test('paginateRecordsIntoSheets distributes 10 records 2-by-2 across 5 sheets', () => {
  const records = Array.from({ length: 10 }, (_, i) => makeRecord(i + 1, `Nome ${i + 1}`));
  const sheets = paginateRecordsIntoSheets(records, 2);

  assert.equal(sheets.length, 5);
  assert.deepEqual(
    sheets.map((sh) => sh.slots.map((r) => r?.seqNumber ?? null)),
    [
      [1, 2],
      [3, 4],
      [5, 6],
      [7, 8],
      [9, 10],
    ]
  );
});

