import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  ClipboardPaste,
  Columns,
  Copy,
  Download,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  createColumn,
  createRecord,
  duplicateDataRecord,
  importRowsIntoProject,
  parseClipboardTsvOrCsv,
} from '../engine/dataManager';
import {
  exportRecordsToSpreadsheetBytes,
  parseSpreadsheetFile,
  triggerBrowserDownload,
} from '../storage/excelService';
import { saveProjectBinaryFile } from '../storage/localStorageEngine';
import type {
  DataRecord,
  PrintProject,
  PrintStatus,
} from '../types/printMaster';

interface DataListViewProps {
  project: PrintProject;
  selectedRecordIds: string[];
  onChangeSelectedRecordIds: (ids: string[]) => void;
  onSaveProject: (next: PrintProject) => Promise<void>;
  onGoToEditor: () => void;
  onGoToPrintCentral: () => void;
}

const ALL_STATUSES: PrintStatus[] = [
  'PENDENTE',
  'PDF GERADO',
  'ENVIADO PARA IMPRESSÃO',
  'IMPRESSO CONFIRMADO',
  'ERRO',
];

export const DataListView: React.FC<DataListViewProps> = ({
  project,
  selectedRecordIds,
  onChangeSelectedRecordIds,
  onSaveProject,
  onGoToEditor,
  onGoToPrintCentral,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PrintStatus>('ALL');
  const [sortAsc, setSortAsc] = useState(true);
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [showColumnsModal, setShowColumnsModal] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [editingColId, setEditingColId] = useState<string | null>(null);
  const [editingColName, setEditingColName] = useState('');
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [historyRecord, setHistoryRecord] = useState<DataRecord | null>(null);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = project.records.filter((rec) => {
      if (statusFilter !== 'ALL' && rec.status !== statusFilter) return false;
      if (q) {
        const hitSeq = String(rec.seqNumber).includes(q);
        const hitField = Object.values(rec.fields).some((v) =>
          v.toLowerCase().includes(q)
        );
        if (!hitSeq && !hitField) return false;
      }
      return true;
    });

    return [...list].sort((a, b) =>
      sortAsc ? a.seqNumber - b.seqNumber : b.seqNumber - a.seqNumber
    );
  }, [project.records, search, statusFilter, sortAsc]);

  const handleAddRecord = async () => {
    const emptyFields: Record<string, string> = {};
    for (const col of project.columns) {
      emptyFields[col.name] = '';
    }
    const { record, nextSeqNumber } = createRecord(
      emptyFields,
      project.nextSeqNumber
    );
    await onSaveProject({
      ...project,
      records: [...project.records, record],
      nextSeqNumber,
    });
  };

  const handleCellEdit = async (
    recordId: string,
    colName: string,
    value: string
  ) => {
    const updatedRecords = project.records.map((rec) =>
      rec.id === recordId
        ? { ...rec, fields: { ...rec.fields, [colName]: value } }
        : rec
    );
    await onSaveProject({ ...project, records: updatedRecords });
  };

  const handleDuplicateRow = async (source: DataRecord) => {
    const { record, nextSeqNumber } = duplicateDataRecord(
      source,
      project.nextSeqNumber
    );
    await onSaveProject({
      ...project,
      records: [...project.records, record],
      nextSeqNumber,
    });
  };

  const handleDeleteRow = async (recordId: string) => {
    onChangeSelectedRecordIds(selectedRecordIds.filter((id) => id !== recordId));
    await onSaveProject({
      ...project,
      records: project.records.filter((r) => r.id !== recordId),
    });
  };

  const handleImportSpreadsheet = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const rawRows = await parseSpreadsheetFile(file);
      if (rawRows.length === 0) {
        setImportNotice('A planilha selecionada está vazia ou não possui cabeçalho válido.');
        return;
      }

      // Copy original imported list into project Listas/ folder
      const cleanName = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      await saveProjectBinaryFile(
        project.folderName,
        `Listas/${cleanName}`,
        file,
        file.type || 'application/octet-stream'
      );

      const imported = importRowsIntoProject(
        rawRows,
        project.columns,
        project.nextSeqNumber
      );

      await onSaveProject({
        ...project,
        columns: imported.columns,
        records: [...project.records, ...imported.newRecords],
        nextSeqNumber: imported.nextSeqNumber,
      });

      setImportNotice(
        `${imported.newRecords.length} registros importados de "${file.name}" e salvos em Listas/.`
      );
    } catch (err) {
      setImportNotice(
        err instanceof Error ? err.message : 'Erro ao importar planilha.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handlePasteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const rows = parseClipboardTsvOrCsv(pasteText);
    if (rows.length === 0) {
      setImportNotice(
        'Cole ao menos 1 linha de cabeçalho e 1 linha de dados separados por TAB, ponto e vírgula ou vírgula.'
      );
      return;
    }
    const imported = importRowsIntoProject(
      rows,
      project.columns,
      project.nextSeqNumber
    );
    await onSaveProject({
      ...project,
      columns: imported.columns,
      records: [...project.records, ...imported.newRecords],
      nextSeqNumber: imported.nextSeqNumber,
    });
    setPasteText('');
    setShowPasteModal(false);
    setImportNotice(`${imported.newRecords.length} registros colados com sucesso.`);
  };

  const handleExport = async (format: 'xlsx' | 'csv') => {
    const { bytes, mimeType, extension } = exportRecordsToSpreadsheetBytes(
      project.columns,
      project.records,
      format
    );
    const fileName = `${project.folderName}_lista.${extension}`;
    await saveProjectBinaryFile(
      project.folderName,
      `Listas/${fileName}`,
      bytes,
      mimeType
    );
    triggerBrowserDownload(bytes, fileName, mimeType);
  };

  const handleAddColumn = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newColName.trim();
    if (!clean) return;
    if (project.columns.some((c) => c.name.toLowerCase() === clean.toLowerCase())) {
      return;
    }
    const col = createColumn(clean);
    await onSaveProject({
      ...project,
      columns: [...project.columns, col],
      records: project.records.map((r) => ({
        ...r,
        fields: { ...r.fields, [col.name]: '' },
      })),
    });
    setNewColName('');
  };

  const handleRenameColumnSave = async (colId: string) => {
    const target = project.columns.find((c) => c.id === colId);
    const nextName = editingColName.trim();
    if (!target || !nextName) return;

    const oldName = target.name;
    const updatedCols = project.columns.map((c) =>
      c.id === colId ? { ...c, name: nextName } : c
    );
    const updatedRecords = project.records.map((r) => {
      const nextFields = { ...r.fields };
      nextFields[nextName] = nextFields[oldName] ?? '';
      if (oldName !== nextName) delete nextFields[oldName];
      return { ...r, fields: nextFields };
    });

    await onSaveProject({
      ...project,
      columns: updatedCols,
      records: updatedRecords,
    });
    setEditingColId(null);
    setEditingColName('');
  };

  const allFilteredSelected =
    filteredRecords.length > 0 &&
    filteredRecords.every((r) => selectedRecordIds.includes(r.id));

  const toggleAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredRecords.map((r) => r.id));
      onChangeSelectedRecordIds(
        selectedRecordIds.filter((id) => !filteredSet.has(id))
      );
    } else {
      const merged = new Set([
        ...selectedRecordIds,
        ...filteredRecords.map((r) => r.id),
      ]);
      onChangeSelectedRecordIds(Array.from(merged));
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-5">
      {/* Header & Main Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--pm-border)] pb-4">
        <div>
          <h2 className="text-xl font-bold text-[var(--pm-text-strong)]">Lista de Dados e Personalização</h2>
          <p className="text-xs text-[var(--pm-text-dim)] mt-0.5 tabular-nums">
            {project.records.length} registros cadastrados · {selectedRecordIds.length}{' '}
            selecionados · Campos disponíveis no Editor:{' '}
            <span className="font-mono text-blue-700 dark:text-blue-300">
              {project.columns.map((c) => `{{${c.name}}}`).join(' ')}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleAddRecord}
            className="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Adicionar Registro
          </button>

          <label className="px-3 py-2 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-strong)] text-xs font-medium rounded inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
            <Upload className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            Importar Excel / CSV
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleImportSpreadsheet}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={() => setShowPasteModal(true)}
            className="px-3 py-2 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-soft)] text-xs font-medium rounded inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            Colar Dados
          </button>

          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            className="px-3 py-2 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-soft)] text-xs font-medium rounded inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            Exportar Excel
          </button>

          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="px-3 py-2 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-soft)] text-xs font-medium rounded inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar CSV
          </button>

          <button
            type="button"
            onClick={() => setShowColumnsModal(true)}
            className="px-3 py-2 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-soft)] text-xs font-medium rounded inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Columns className="w-3.5 h-3.5" />
            Colunas ({project.columns.length})
          </button>

          <button
            type="button"
            onClick={onGoToEditor}
            className="px-3 py-2 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-blue-500/60 text-blue-700 dark:text-blue-300 text-xs font-semibold rounded cursor-pointer whitespace-nowrap"
          >
            Alinhar na Folha (Editor)
          </button>
        </div>
      </div>

      {importNotice && (
        <div className="px-4 py-2.5 bg-blue-50 dark:bg-blue-950/40 border border-blue-300 dark:border-blue-800/70 rounded text-xs text-blue-900 dark:text-blue-200 flex items-center justify-between">
          <span>{importNotice}</span>
          <button
            type="button"
            onClick={() => setImportNotice(null)}
            className="text-blue-700 dark:text-blue-300 hover:text-[var(--pm-text-strong)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Search, Filter & Selection Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--pm-panel)] border border-[var(--pm-border)] p-3 rounded-lg">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-[var(--pm-text-faint)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar em qualquer campo ou número..."
              aria-label="Pesquisar registros"
              className="w-full pl-8 pr-3 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-xs text-[var(--pm-text-strong)] placeholder-[var(--pm-text-faint)]"
            />
          </div>

          <select
            aria-label="Filtrar por status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'ALL' | PrintStatus)
            }
            className="px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-xs text-[var(--pm-text-strong)]"
          >
            <option value="ALL">Todos os status</option>
            {ALL_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setSortAsc((s) => !s)}
            className="px-2.5 py-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] rounded text-xs text-[var(--pm-text-soft)] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
            Ordem {sortAsc ? 'Crescente' : 'Decrescente'}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              onChangeSelectedRecordIds(
                project.records
                  .filter((r) => r.status === 'PENDENTE')
                  .map((r) => r.id)
              )
            }
            className="px-2.5 py-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] rounded text-xs text-[var(--pm-text-muted)] cursor-pointer"
          >
            Selecionar Pendentes
          </button>
          {selectedRecordIds.length > 0 && (
            <button
              type="button"
              onClick={onGoToPrintCentral}
              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 rounded text-xs font-semibold text-white cursor-pointer"
            >
              Enviar {selectedRecordIds.length} p/ Central de Impressão
            </button>
          )}
        </div>
      </div>

      {/* Editable Table */}
      <div className="bg-[var(--pm-panel)] border border-[var(--pm-border)] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[var(--pm-subpanel)] border-b border-[var(--pm-border)] text-[var(--pm-text-dim)]">
                <th className="p-3 w-10">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleAllFiltered}
                    aria-label="Selecionar todos os registros exibidos"
                    className="accent-blue-600 cursor-pointer"
                  />
                </th>
                <th className="p-3 font-semibold w-16">#</th>
                {project.columns.map((col) => (
                  <th key={col.id} className="p-3 font-semibold min-w-[180px]">
                    {col.name}
                  </th>
                ))}
                <th className="p-3 font-semibold min-w-[160px]">Status</th>
                <th className="p-3 font-semibold text-right w-24">Reimp.</th>
                <th className="p-3 font-semibold text-right w-28">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--pm-border)]">
              {filteredRecords.length === 0 ? (
                <tr>
                  <td
                    colSpan={project.columns.length + 5}
                    className="p-8 text-center text-[var(--pm-text-dim)]"
                  >
                    Nenhum registro encontrado. Clique em "Adicionar Registro" ou importe um arquivo
                    Excel/CSV.
                  </td>
                </tr>
              ) : (
                filteredRecords.map((rec) => {
                  const isChecked = selectedRecordIds.includes(rec.id);
                  return (
                    <tr
                      key={rec.id}
                      className={`hover:bg-[var(--pm-surface)]/70 ${
                        isChecked ? 'bg-blue-50 dark:bg-blue-950/20' : ''
                      }`}
                    >
                      <td className="p-2.5">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              onChangeSelectedRecordIds([
                                ...selectedRecordIds,
                                rec.id,
                              ]);
                            } else {
                              onChangeSelectedRecordIds(
                                selectedRecordIds.filter((id) => id !== rec.id)
                              );
                            }
                          }}
                          aria-label={`Selecionar registro ${rec.seqNumber}`}
                          className="accent-blue-600 cursor-pointer"
                        />
                      </td>
                      <td className="p-2.5 font-mono tabular-nums text-[var(--pm-text-muted)]">
                        {rec.seqNumber}
                      </td>
                      {project.columns.map((col) => (
                        <td key={col.id} className="p-1.5">
                          <input
                            type="text"
                            aria-label={`${col.name} do registro ${rec.seqNumber}`}
                            value={rec.fields[col.name] ?? ''}
                            onChange={(e) =>
                              handleCellEdit(rec.id, col.name, e.target.value)
                            }
                            className="w-full px-2 py-1 bg-transparent hover:bg-[var(--pm-input)] focus:bg-[var(--pm-input)] border border-transparent focus:border-blue-500 rounded text-[var(--pm-text-strong)] focus:outline-none"
                          />
                        </td>
                      ))}
                      <td className="p-2.5 font-medium whitespace-nowrap">
                        <span
                          className={
                            rec.status === 'IMPRESSO CONFIRMADO'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : rec.status === 'ERRO'
                              ? 'text-red-700 dark:text-red-400'
                              : rec.status === 'PDF GERADO'
                              ? 'text-blue-700 dark:text-blue-400'
                              : rec.status === 'ENVIADO PARA IMPRESSÃO'
                              ? 'text-cyan-700 dark:text-cyan-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }
                        >
                          {rec.status}
                        </span>
                      </td>
                      <td className="p-2.5 text-right font-mono tabular-nums text-[var(--pm-text-dim)]">
                        {rec.reprintCount}
                      </td>
                      <td className="p-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setHistoryRecord(rec)}
                            title="Ver histórico deste registro"
                            className="px-2 py-1 text-[11px] bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-muted)] cursor-pointer whitespace-nowrap"
                          >
                            Log ({rec.printHistory.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDuplicateRow(rec)}
                            title="Duplicar registro"
                            aria-label={`Duplicar registro ${rec.seqNumber}`}
                            className="p-1 text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)] cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(rec.id)}
                            title="Excluir registro"
                            aria-label={`Excluir registro ${rec.seqNumber}`}
                            className="p-1 text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Paste TSV/CSV */}
      {showPasteModal && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handlePasteSubmit}
            className="bg-[var(--pm-panel)] border border-[var(--pm-border-strong)] rounded-lg max-w-xl w-full p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-[var(--pm-text-strong)]">Colar Dados (Excel / CSV)</h3>
            <p className="text-xs text-[var(--pm-text-dim)]">
              Cole linhas copiadas diretamente do Excel ou CSV com a primeira linha contendo os
              nomes das colunas (ex.: NOME;EMPRESA;CARGO).
            </p>
            <textarea
              rows={8}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={'NOME\tCARGO\tEMPRESA\nAna Souza\tDiretora\tStudio A'}
              className="w-full p-3 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded font-mono text-xs text-[var(--pm-text-strong)]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPasteModal(false)}
                className="px-4 py-2 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-xs text-[var(--pm-text-soft)] rounded cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white rounded cursor-pointer"
              >
                Importar Dados Colados
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Manage Columns */}
      {showColumnsModal && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[var(--pm-panel)] border border-[var(--pm-border-strong)] rounded-lg max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--pm-text-strong)]">Gerenciar Colunas da Lista</h3>
              <button
                type="button"
                onClick={() => setShowColumnsModal(false)}
                className="text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddColumn} className="flex gap-2">
              <input
                type="text"
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                placeholder="Nome da nova coluna (ex.: DATA)"
                className="flex-1 px-3 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-xs text-[var(--pm-text-strong)]"
              />
              <button
                type="submit"
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white rounded cursor-pointer"
              >
                Criar
              </button>
            </form>

            <div className="divide-y divide-[var(--pm-border)] max-h-60 overflow-y-auto text-xs">
              {project.columns.map((col) => (
                <div
                  key={col.id}
                  className="py-2 flex items-center justify-between gap-2"
                >
                  {editingColId === col.id ? (
                    <div className="flex gap-2 flex-1">
                      <input
                        type="text"
                        value={editingColName}
                        onChange={(e) => setEditingColName(e.target.value)}
                        className="flex-1 px-2 py-1 bg-[var(--pm-input)] border border-blue-500 rounded text-[var(--pm-text-strong)]"
                      />
                      <button
                        type="button"
                        onClick={() => handleRenameColumnSave(col.id)}
                        className="px-2 py-1 bg-blue-600 text-white rounded cursor-pointer"
                      >
                        OK
                      </button>
                    </div>
                  ) : (
                    <>
                      <span className="font-mono text-[var(--pm-text-soft)]">{col.name}</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingColId(col.id);
                            setEditingColName(col.name);
                          }}
                          className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 cursor-pointer"
                        >
                          Renomear
                        </button>
                        {project.columns.length > 1 && (
                          <button
                            type="button"
                            onClick={async () => {
                              await onSaveProject({
                                ...project,
                                columns: project.columns.filter(
                                  (c) => c.id !== col.id
                                ),
                              });
                            }}
                            className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 cursor-pointer"
                          >
                            Remover
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Record Print History */}
      {historyRecord && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[var(--pm-panel)] border border-[var(--pm-border-strong)] rounded-lg max-w-lg w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--pm-text-strong)]">
                Histórico do Registro #{historyRecord.seqNumber}
              </h3>
              <button
                type="button"
                onClick={() => setHistoryRecord(null)}
                className="text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {historyRecord.printHistory.length === 0 ? (
              <p className="text-xs text-[var(--pm-text-dim)]">
                Nenhuma operação de PDF ou impressão registrada ainda para este item.
              </p>
            ) : (
              <div className="divide-y divide-[var(--pm-border)] max-h-72 overflow-y-auto text-xs">
                {historyRecord.printHistory.map((evt) => (
                  <div key={evt.id} className="py-2.5 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[var(--pm-text-strong)]">
                        {evt.status}
                        {evt.isReprint ? ' (Reimpressão)' : ''}
                      </span>
                      <span className="font-mono text-[var(--pm-text-dim)] tabular-nums">
                        Lote #{evt.batchNumber}
                      </span>
                    </div>
                    <p className="text-[var(--pm-text-dim)]">
                      {new Date(evt.timestamp).toLocaleString('pt-BR')}
                      {evt.pdfFileName ? ` · ${evt.pdfFileName}` : ''}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
