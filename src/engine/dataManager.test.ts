import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePrintStats,
  duplicateDataRecord,
  getNextPendingBatch,
  importRowsIntoProject,
  parseClipboardTsvOrCsv,
  updateRecordsStatus,
} from './dataManager';

test('importRowsIntoProject creates missing columns, sets PENDENTE status, and never repeats seq numbers', () => {
  const existingCols = [{ id: 'c1', name: 'NOME', type: 'text' as const }];
  const res = importRowsIntoProject(
    [
      { NOME: 'Carlos Eduardo', CARGO: 'Diretor' },
      { NOME: 'Mariana Souza', CARGO: 'Coordenadora' },
    ],
    existingCols,
    10
  );

  assert.equal(res.columns.length, 2);
  assert.equal(res.columns[1].name, 'CARGO');
  assert.equal(res.newRecords.length, 2);
  assert.equal(res.newRecords[0].seqNumber, 10);
  assert.equal(res.newRecords[1].seqNumber, 11);
  assert.equal(res.newRecords[0].status, 'PENDENTE');
  assert.equal(res.nextSeqNumber, 12);
});

test('duplicateDataRecord assigns new seq number and starts as PENDENTE', () => {
  const { newRecords, nextSeqNumber } = importRowsIntoProject(
    [{ NOME: 'João' }],
    [],
    1
  );
  const dup = duplicateDataRecord(newRecords[0], nextSeqNumber);
  assert.equal(dup.record.seqNumber, 2);
  assert.equal(dup.record.fields.NOME, 'João');
  assert.equal(dup.record.status, 'PENDENTE');
  assert.equal(dup.nextSeqNumber, 3);
});

test('status transitions preserve history and increment reprint count only on reprints', () => {
  const { newRecords } = importRowsIntoProject(
    [{ NOME: 'A' }, { NOME: 'B' }, { NOME: 'C' }],
    [],
    1
  );

  const afterPdf = updateRecordsStatus(
    newRecords,
    [newRecords[0].id, newRecords[1].id],
    'PDF GERADO',
    1,
    { pdfFileName: 'lote_1.pdf' }
  );
  assert.equal(afterPdf[0].status, 'PDF GERADO');
  assert.equal(afterPdf[0].reprintCount, 0);
  assert.equal(afterPdf[2].status, 'PENDENTE');

  const afterReprint = updateRecordsStatus(
    afterPdf,
    [newRecords[0].id],
    'IMPRESSO CONFIRMADO',
    2,
    { pdfFileName: 'reimpressao_1.pdf', isReprint: true }
  );
  assert.equal(afterReprint[0].status, 'IMPRESSO CONFIRMADO');
  assert.equal(afterReprint[0].reprintCount, 1);
  assert.equal(afterReprint[0].printHistory.length, 2);

  const stats = calculatePrintStats(afterReprint);
  assert.equal(stats.total, 3);
  assert.equal(stats.pendente, 1);
  assert.equal(stats.pdfGerado, 1);
  assert.equal(stats.impressoConfirmado, 1);
  assert.equal(stats.totalReprints, 1);

  const nextBatch = getNextPendingBatch(afterReprint, 4);
  assert.equal(nextBatch.length, 1);
  assert.equal(nextBatch[0].seqNumber, 3);
});

test('parseClipboardTsvOrCsv parses semicolon and tab separated data', () => {
  const rows = parseClipboardTsvOrCsv('NOME;ESCOLA\nLucas;CEFET\nJulia;USP');
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { NOME: 'Lucas', ESCOLA: 'CEFET' });
});
