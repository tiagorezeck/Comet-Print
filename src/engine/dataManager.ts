import type {
  DataColumn,
  DataRecord,
  PrintStatus,
  RecordPrintEvent,
} from '../types/printMaster';

export interface PrintStats {
  total: number;
  pendente: number;
  pdfGerado: number;
  enviado: number;
  impressoConfirmado: number;
  erro: number;
  totalReprints: number;
}

export function createColumn(name: string, type: DataColumn['type'] = 'text'): DataColumn {
  return {
    id: `col_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim(),
    type,
  };
}

export function createRecord(
  fields: Record<string, string>,
  nextSeqNumber: number
): { record: DataRecord; nextSeqNumber: number } {
  const now = new Date().toISOString();
  return {
    record: {
      id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      seqNumber: nextSeqNumber,
      fields: { ...fields },
      status: 'PENDENTE',
      createdAt: now,
      printHistory: [],
      reprintCount: 0,
    },
    nextSeqNumber: nextSeqNumber + 1,
  };
}

/**
 * Imports normalized tabular rows (from Excel, CSV, or clipboard paste),
 * creating missing columns and assigning non-repeating sequential numbers.
 */
export function importRowsIntoProject(
  rawRows: Record<string, unknown>[],
  existingColumns: DataColumn[],
  startSeqNumber: number
): {
  columns: DataColumn[];
  newRecords: DataRecord[];
  nextSeqNumber: number;
} {
  const columns = [...existingColumns];
  const existingNamesLower = new Set(columns.map((c) => c.name.toLowerCase()));

  for (const row of rawRows) {
    for (const key of Object.keys(row)) {
      const clean = key.trim();
      if (!clean) continue;
      if (!existingNamesLower.has(clean.toLowerCase())) {
        columns.push(createColumn(clean));
        existingNamesLower.add(clean.toLowerCase());
      }
    }
  }

  let seq = startSeqNumber;
  const newRecords: DataRecord[] = [];
  const now = new Date().toISOString();

  for (const row of rawRows) {
    const fields: Record<string, string> = {};
    let hasContent = false;
    for (const col of columns) {
      // Match header case-insensitively
      const matchedKey = Object.keys(row).find(
        (k) => k.trim().toLowerCase() === col.name.toLowerCase()
      );
      const val =
        matchedKey !== undefined && row[matchedKey] !== null && row[matchedKey] !== undefined
          ? String(row[matchedKey]).trim()
          : '';
      if (val !== '') hasContent = true;
      fields[col.name] = val;
    }

    if (!hasContent) continue;

    newRecords.push({
      id: `rec_${Date.now()}_${seq}_${Math.random().toString(36).slice(2, 6)}`,
      seqNumber: seq,
      fields,
      status: 'PENDENTE',
      createdAt: now,
      printHistory: [],
      reprintCount: 0,
    });
    seq += 1;
  }

  return {
    columns,
    newRecords,
    nextSeqNumber: seq,
  };
}

export function duplicateDataRecord(
  source: DataRecord,
  nextSeqNumber: number
): { record: DataRecord; nextSeqNumber: number } {
  const now = new Date().toISOString();
  return {
    record: {
      id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      seqNumber: nextSeqNumber,
      fields: { ...source.fields },
      status: 'PENDENTE',
      createdAt: now,
      printHistory: [],
      reprintCount: 0,
    },
    nextSeqNumber: nextSeqNumber + 1,
  };
}

export function updateRecordsStatus(
  records: DataRecord[],
  targetIds: string[],
  newStatus: PrintStatus,
  batchNumber: number,
  options: { pdfFileName?: string; isReprint?: boolean; note?: string } = {}
): DataRecord[] {
  const idSet = new Set(targetIds);
  const now = new Date().toISOString();

  return records.map((rec) => {
    if (!idSet.has(rec.id)) return rec;

    const event: RecordPrintEvent = {
      id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: now,
      batchNumber,
      status: newStatus,
      pdfFileName: options.pdfFileName,
      isReprint: Boolean(options.isReprint),
      note: options.note,
    };

    return {
      ...rec,
      status: newStatus,
      reprintCount: options.isReprint ? rec.reprintCount + 1 : rec.reprintCount,
      printHistory: [event, ...rec.printHistory],
    };
  });
}

export function getNextPendingBatch(
  records: DataRecord[],
  batchSize: number
): DataRecord[] {
  const pending = records.filter((r) => r.status === 'PENDENTE');
  return pending.slice(0, Math.max(1, batchSize));
}

export function calculatePrintStats(records: DataRecord[]): PrintStats {
  let pendente = 0;
  let pdfGerado = 0;
  let enviado = 0;
  let impressoConfirmado = 0;
  let erro = 0;
  let totalReprints = 0;

  for (const r of records) {
    totalReprints += r.reprintCount;
    switch (r.status) {
      case 'PENDENTE':
        pendente++;
        break;
      case 'PDF GERADO':
        pdfGerado++;
        break;
      case 'ENVIADO PARA IMPRESSÃO':
        enviado++;
        break;
      case 'IMPRESSO CONFIRMADO':
        impressoConfirmado++;
        break;
      case 'ERRO':
        erro++;
        break;
    }
  }

  return {
    total: records.length,
    pendente,
    pdfGerado,
    enviado,
    impressoConfirmado,
    erro,
    totalReprints,
  };
}

export function parseClipboardTsvOrCsv(rawText: string): Record<string, string>[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);
  if (lines.length < 2) return [];

  const delimiter = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',';
  const headers = lines[0].split(delimiter).map((h) => h.trim());
  const rows: Record<string, string>[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split(delimiter);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) {
        row[h] = (cells[idx] ?? '').trim();
      }
    });
    rows.push(row);
  }
  return rows;
}
