import * as XLSX from 'xlsx';
import type { DataColumn, DataRecord } from '../types/printMaster';

export async function parseSpreadsheetFile(
  file: File
): Promise<Record<string, unknown>[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', codepage: 65001 });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) return [];
  const sheet = workbook.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: false,
  });
  return rows;
}

export function exportRecordsToSpreadsheetBytes(
  columns: DataColumn[],
  records: DataRecord[],
  format: 'xlsx' | 'csv'
): { bytes: Uint8Array; mimeType: string; extension: string } {
  const rows = records.map((rec) => {
    const out: Record<string, string | number> = {
      '#': rec.seqNumber,
      STATUS: rec.status,
      REIMPRESSOES: rec.reprintCount,
    };
    for (const col of columns) {
      out[col.name] = rec.fields[col.name] ?? '';
    }
    return out;
  });

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Dados');

  if (format === 'csv') {
    const csvString = XLSX.utils.sheet_to_csv(worksheet, { FS: ';' });
    const bom = '\uFEFF';
    const bytes = new TextEncoder().encode(bom + csvString);
    return {
      bytes,
      mimeType: 'text/csv;charset=utf-8',
      extension: 'csv',
    };
  }

  const arrayBuffer = XLSX.write(workbook, {
    bookType: 'xlsx',
    type: 'array',
  }) as ArrayBuffer;
  return {
    bytes: new Uint8Array(arrayBuffer),
    mimeType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    extension: 'xlsx',
  };
}

export function triggerBrowserDownload(
  bytes: Uint8Array | Blob,
  fileName: string,
  mimeType = 'application/octet-stream'
): void {
  const blob =
    bytes instanceof Blob
      ? bytes
      : new Blob([new Uint8Array(bytes)], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
