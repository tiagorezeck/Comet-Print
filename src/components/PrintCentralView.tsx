import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileDown,
  Pause,
  Play,
  Printer,
  RotateCcw,
  X,
  XCircle,
} from 'lucide-react';
import {
  calculatePrintStats,
  getNextPendingBatch,
  updateRecordsStatus,
} from '../engine/dataManager';
import {
  getEffectivePaperDimensions,
  getEffectiveSlotsPerSheet,
} from '../engine/layoutEngine';
import {
  fitTextToBox,
  paginateRecordsIntoSheets,
  resolveTextForRecord,
} from '../engine/personalizationEngine';
import {
  shouldRenderElementOnSheet,
  type PrintSidesMode,
} from '../engine/printEngine';
import { triggerBrowserDownload } from '../storage/excelService';
import { saveProjectBinaryFile } from '../storage/localStorageEngine';
import { generateProjectPdf, type GeneratedPdfResult } from '../storage/pdfEngine';
import type {
  DataRecord,
  HistoryEntry,
  PageSide,
  PdfCategory,
  PrintProject,
} from '../types/printMaster';
import { SystemPrintModal } from './SystemPrintModal';

interface PrintCentralViewProps {
  project: PrintProject;
  selectedRecordIds: string[];
  onChangeSelectedRecordIds: (ids: string[]) => void;
  onSaveProject: (next: PrintProject) => Promise<void>;
  autoOpenSystemPrint?: boolean;
  onConsumeAutoOpenSystemPrint?: () => void;
}

interface PendingOperationPreview {
  actionLabel: string;
  records: DataRecord[];
  category: PdfCategory;
  duplexMode: 'both' | 'front-only' | 'back-only';
  isReprint: boolean;
  sheetCount: number;
  pageCount: number;
}

export const PrintCentralView: React.FC<PrintCentralViewProps> = ({
  project,
  selectedRecordIds,
  onChangeSelectedRecordIds,
  onSaveProject,
  autoOpenSystemPrint = false,
  onConsumeAutoOpenSystemPrint,
}) => {
  const slotsPerSheet = useMemo(() => getEffectiveSlotsPerSheet(project), [project]);
  const [batchSize, setBatchSize] = useState<number>(
    Math.max(slotsPerSheet, project.activeBatchSize || slotsPerSheet)
  );
  const [duplexOption, setDuplexOption] = useState<
    'both' | 'front-only' | 'back-only' | 'manual-2step'
  >(() => (project.back.elements.length > 0 ? 'both' : 'front-only'));
  const [recordScope, setRecordScope] = useState<'all' | 'pending' | 'selected'>('all');
  const [omitEmptySectors, setOmitEmptySectors] = useState<boolean>(true);
  const [showSystemPrintModal, setShowSystemPrintModal] = useState<boolean>(false);
  const [systemPrintRecords, setSystemPrintRecords] = useState<DataRecord[] | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [activeBatchRecordIds, setActiveBatchRecordIds] = useState<string[]>([]);
  const [activeBatchNumber, setActiveBatchNumber] = useState<number | null>(null);
  const [confirmOp, setConfirmOp] = useState<PendingOperationPreview | null>(null);
  const [generatedPdf, setGeneratedPdf] = useState<{
    result: GeneratedPdfResult;
    previewUrl: string;
    batchRecords: DataRecord[];
    secondaryBackResult?: GeneratedPdfResult;
    secondaryBackUrl?: string;
  } | null>(null);
  const [previewSheetIndex, setPreviewSheetIndex] = useState(0);
  const [previewSide, setPreviewSide] = useState<PageSide>('front');
  const [queueFilter, setQueueFilter] = useState<
    'ALL' | 'PENDENTE' | 'SELECTED' | 'IMPRESSO CONFIRMADO' | 'ERRO'
  >('ALL');
  const [generating, setGenerating] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  useEffect(() => {
    setBatchSize(Math.max(slotsPerSheet, project.activeBatchSize || slotsPerSheet));
  }, [project.id, project.activeBatchSize, slotsPerSheet]);

  useEffect(() => {
    setDuplexOption(project.back.elements.length > 0 ? 'both' : 'front-only');
  }, [project.id, project.back.elements.length]);

  useEffect(() => {
    if (selectedRecordIds.length > 0) {
      setRecordScope('selected');
    } else {
      setRecordScope((cur) => (cur === 'selected' ? 'all' : cur));
    }
  }, [selectedRecordIds.length]);

  useEffect(() => {
    if (autoOpenSystemPrint) {
      setSystemPrintRecords(null);
      setShowSystemPrintModal(true);
      onConsumeAutoOpenSystemPrint?.();
    }
  }, [autoOpenSystemPrint, onConsumeAutoOpenSystemPrint]);

  const stats = useMemo(() => calculatePrintStats(project.records), [project.records]);
  const remainingRecords = stats.pendente + stats.pdfGerado + stats.enviado + stats.erro;
  const estimatedSheets = Math.ceil(stats.pendente / slotsPerSheet);

  const selectedRecords = useMemo(
    () => project.records.filter((r) => selectedRecordIds.includes(r.id)),
    [project.records, selectedRecordIds]
  );

  const pendingRecords = useMemo(
    () => project.records.filter((r) => r.status === 'PENDENTE'),
    [project.records]
  );

  const activeScopeRecords = useMemo(() => {
    if (recordScope === 'selected' && selectedRecords.length > 0) {
      return selectedRecords;
    }
    if (recordScope === 'pending') {
      return pendingRecords;
    }
    return project.records;
  }, [recordScope, selectedRecords, pendingRecords, project.records]);

  const effectiveSidesMode: PrintSidesMode =
    duplexOption === 'manual-2step' ? 'front-only' : duplexOption;

  const hasOddRemainderInScope =
    slotsPerSheet >= 2 &&
    activeScopeRecords.length > 0 &&
    activeScopeRecords.length % slotsPerSheet !== 0;

  const openConfirmation = (
    actionLabel: string,
    records: DataRecord[],
    isReprint = false
  ) => {
    if (records.length === 0) {
      setStatusFeedback('Nenhum registro disponível para esta operação.');
      return;
    }

    const sheets = paginateRecordsIntoSheets(records, slotsPerSheet);
    const effectiveMode =
      duplexOption === 'manual-2step' ? 'front-only' : duplexOption;
    const category: PdfCategory = isReprint
      ? 'Reimpressao'
      : effectiveMode === 'front-only'
      ? 'Frente'
      : effectiveMode === 'back-only'
      ? 'Verso'
      : 'Completos';

    const pageMultiplier = duplexOption === 'both' ? 2 : 1;

    setConfirmOp({
      actionLabel,
      records,
      category,
      duplexMode: effectiveMode,
      isReprint,
      sheetCount: sheets.length,
      pageCount:
        duplexOption === 'manual-2step'
          ? sheets.length * 2
          : sheets.length * pageMultiplier,
    });
  };

  const executeConfirmedPdfGeneration = async () => {
    if (!confirmOp) return;
    setGenerating(true);
    setStatusFeedback(null);

    try {
      const batchNo = project.nextBatchNumber;
      const result = await generateProjectPdf({
        project,
        records: confirmOp.records,
        category: confirmOp.category,
        duplexMode: confirmOp.duplexMode,
        batchNumber: batchNo,
        isReprint: confirmOp.isReprint,
        omitEmptySectors,
      });

      await saveProjectBinaryFile(
        project.folderName,
        result.relativePath,
        result.pdfBytes,
        'application/pdf'
      );

      let secondaryBackResult: GeneratedPdfResult | undefined;
      let secondaryBackUrl: string | undefined;

      if (duplexOption === 'manual-2step') {
        secondaryBackResult = await generateProjectPdf({
          project,
          records: confirmOp.records,
          category: 'Verso',
          duplexMode: 'back-only',
          batchNumber: batchNo,
          isReprint: confirmOp.isReprint,
          omitEmptySectors,
        });
        await saveProjectBinaryFile(
          project.folderName,
          secondaryBackResult.relativePath,
          secondaryBackResult.pdfBytes,
          'application/pdf'
        );
        const backCopy = new Uint8Array(secondaryBackResult.pdfBytes.byteLength);
        backCopy.set(secondaryBackResult.pdfBytes);
        secondaryBackUrl = URL.createObjectURL(
          new Blob([backCopy.buffer], { type: 'application/pdf' })
        );
      }

      const copy = new Uint8Array(result.pdfBytes.byteLength);
      copy.set(result.pdfBytes);
      const previewUrl = URL.createObjectURL(
        new Blob([copy.buffer], { type: 'application/pdf' })
      );

      const targetIds = confirmOp.records.map((r) => r.id);

      // IMPORTANT: Never auto-mark as IMPRESSO CONFIRMADO when PDF is generated.
      // State becomes PDF GERADO until physical print confirmation by user.
      const updatedRecords = updateRecordsStatus(
        project.records,
        targetIds,
        'PDF GERADO',
        batchNo,
        {
          pdfFileName: result.fileName,
          isReprint: confirmOp.isReprint,
          note: confirmOp.actionLabel,
        }
      );

      const now = new Date();
      const historyEntry: HistoryEntry = {
        id: `hist_${Date.now()}`,
        date: now.toLocaleDateString('pt-BR'),
        time: now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
        projectId: project.id,
        projectName: project.name,
        batchNumber: batchNo,
        recordIds: targetIds,
        recordNumbers: confirmOp.records.map((r) => r.seqNumber),
        sheetCount: result.sheetCount,
        pageCount:
          result.pageCount + (secondaryBackResult ? secondaryBackResult.pageCount : 0),
        pdfFileName: result.fileName,
        pdfCategory: result.category,
        status: 'PDF GERADO',
        isReprint: confirmOp.isReprint,
        occurrences:
          duplexOption === 'manual-2step'
            ? 'Impressão manual em 2 etapas (Frente + Verso separados)'
            : confirmOp.actionLabel,
      };

      await onSaveProject({
        ...project,
        records: updatedRecords,
        history: [historyEntry, ...project.history],
        nextBatchNumber: batchNo + 1,
        activeBatchSize: batchSize,
      });

      setActiveBatchRecordIds(targetIds);
      setActiveBatchNumber(batchNo);
      setPreviewSheetIndex(0);
      setPreviewSide(confirmOp.duplexMode === 'back-only' ? 'back' : 'front');
      setGeneratedPdf({
        result,
        previewUrl,
        batchRecords: confirmOp.records,
        secondaryBackResult,
        secondaryBackUrl,
      });
      setConfirmOp(null);
      setStatusFeedback(
        `PDF "${result.fileName}" gerado e salvo em ${result.relativePath}. Aguardando confirmação física de impressão.`
      );
    } catch (err) {
      setStatusFeedback(
        err instanceof Error ? err.message : 'Erro ao gerar PDF.'
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleConfirmBatchStatus = async (
    newStatus: 'ENVIADO PARA IMPRESSÃO' | 'IMPRESSO CONFIRMADO' | 'ERRO'
  ) => {
    if (activeBatchRecordIds.length === 0 || activeBatchNumber === null) return;
    const updatedRecords = updateRecordsStatus(
      project.records,
      activeBatchRecordIds,
      newStatus,
      activeBatchNumber,
      { note: `Confirmação manual do usuário: ${newStatus}` }
    );

    const updatedHistory = project.history.map((h) =>
      h.batchNumber === activeBatchNumber ? { ...h, status: newStatus } : h
    );

    await onSaveProject({
      ...project,
      records: updatedRecords,
      history: updatedHistory,
    });
    setStatusFeedback(`Lote #${activeBatchNumber} atualizado para: ${newStatus}.`);
  };

  const handleResetControl = async () => {
    const resetRecords = project.records.map((r) => ({
      ...r,
      status: 'PENDENTE' as const,
    }));
    await onSaveProject({ ...project, records: resetRecords });
    setActiveBatchRecordIds([]);
    setActiveBatchNumber(null);
    setShowResetConfirm(false);
    setStatusFeedback('Controle de impressão zerado: todos os registros voltaram para PENDENTE (histórico preservado).');
  };

  const getPrimaryLabel = (rec: DataRecord) => {
    const firstCol = project.columns[0]?.name;
    return firstCol ? rec.fields[firstCol] || `Registro #${rec.seqNumber}` : `Registro #${rec.seqNumber}`;
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--pm-border)] pb-4">
        <div>
          <h2 className="text-xl font-bold text-[var(--pm-text-strong)]">Central de Impressão</h2>
          <p className="text-sm text-[var(--pm-text-dim)] mt-0.5 tabular-nums">
            Controle sequencial por lotes ({slotsPerSheet} posições por folha ·{' '}
            {project.paper.duplexFlipEdge === 'long' ? 'Borda longa' : 'Borda curta'})
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsPaused((p) => !p)}
            className={`px-3 py-2 border text-xs font-semibold rounded inline-flex items-center gap-1.5 cursor-pointer ${
              isPaused
                ? 'bg-amber-600 border-amber-500 text-white'
                : 'bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border-[var(--pm-border-strong)] text-[var(--pm-text-soft)]'
            }`}
          >
            {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            {isPaused ? 'RETOMAR' : 'PAUSAR'}
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveBatchRecordIds([]);
              setActiveBatchNumber(null);
              setGeneratedPdf(null);
              setStatusFeedback('Operação ativa cancelada.');
            }}
            className="px-3 py-2 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-soft)] text-xs font-medium rounded inline-flex items-center gap-1.5 cursor-pointer"
          >
            <XCircle className="w-3.5 h-3.5" />
            CANCELAR
          </button>

          <button
            type="button"
            onClick={() => setShowResetConfirm(true)}
            className="px-3 py-2 bg-[var(--pm-surface)] hover:bg-red-50 dark:hover:bg-red-950/60 border border-[var(--pm-border-strong)] hover:border-red-400 dark:hover:border-red-700 text-red-700 dark:text-red-300 text-xs font-medium rounded inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            ZERAR CONTROLE
          </button>
        </div>
      </div>

      {/* 7 Required Indicators */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 bg-[var(--pm-panel)] border border-[var(--pm-border)] rounded-lg divide-y md:divide-y-0 md:divide-x divide-[var(--pm-border)] tabular-nums">
        <div className="p-4">
          <p className="text-[11px] text-[var(--pm-text-dim)]">Total cadastrado</p>
          <p className="text-xl font-bold text-[var(--pm-text-strong)] mt-1">{stats.total}</p>
        </div>
        <div className="p-4">
          <p className="text-[11px] text-[var(--pm-text-dim)]">Total pendente</p>
          <p className="text-xl font-bold text-amber-700 dark:text-amber-400 mt-1">{stats.pendente}</p>
        </div>
        <div className="p-4">
          <p className="text-[11px] text-[var(--pm-text-dim)]">Impresso confirmado</p>
          <p className="text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">
            {stats.impressoConfirmado}
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] text-[var(--pm-text-dim)]">Com erro</p>
          <p className="text-xl font-bold text-red-700 dark:text-red-400 mt-1">{stats.erro}</p>
        </div>
        <div className="p-4">
          <p className="text-[11px] text-[var(--pm-text-dim)]">Selecionados</p>
          <p className="text-xl font-bold text-blue-700 dark:text-blue-400 mt-1">
            {selectedRecords.length}
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] text-[var(--pm-text-dim)]">Folhas estimadas</p>
          <p className="text-xl font-bold text-[var(--pm-text-strong)] mt-1">{estimatedSheets}</p>
        </div>
        <div className="p-4">
          <p className="text-[11px] text-[var(--pm-text-dim)]">Registros restantes</p>
          <p className="text-xl font-bold text-[var(--pm-text-muted)] mt-1">{remainingRecords}</p>
        </div>
      </div>

      {statusFeedback && (
        <div className="px-4 py-3 bg-blue-50 dark:bg-[var(--pm-panel)] border border-blue-300 dark:border-blue-700/60 rounded-md text-xs text-blue-900 dark:text-blue-200 flex items-center justify-between">
          <span>{statusFeedback}</span>
          <button
            type="button"
            onClick={() => setStatusFeedback(null)}
            className="text-blue-700 dark:text-blue-300 hover:text-[var(--pm-text-strong)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Batch Configuration & Action Deck */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-[var(--pm-panel)] border border-[var(--pm-border)] rounded-lg p-5 space-y-4">
          {/* 1. Lados da folha (Só Frente / Só Verso / Frente e Verso) */}
          <div className="space-y-1.5 text-xs">
            <span className="block font-medium text-[var(--pm-text-muted)]">
              Lados do PDF e Impressão
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  { id: 'front-only', label: 'Só de Frente' },
                  { id: 'back-only', label: 'Só de Verso' },
                  { id: 'both', label: 'Frente e Verso' },
                  { id: 'manual-2step', label: '2 Etapas (Frente + Verso)' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDuplexOption(opt.id)}
                  className={`px-3 py-2 rounded border font-semibold text-xs cursor-pointer transition-colors ${
                    duplexOption === opt.id
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border-[var(--pm-border-strong)] text-[var(--pm-text-soft)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* 2. Escopo de registros & Tamanho de lote */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <span className="block font-medium text-[var(--pm-text-muted)] mb-1.5">
                Nomes incluídos no PDF / Print
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 bg-[var(--pm-input)] border border-[var(--pm-border)] rounded">
                <button
                  type="button"
                  onClick={() => setRecordScope('all')}
                  className={`px-2 py-1.5 rounded text-xs font-medium cursor-pointer ${
                    recordScope === 'all'
                      ? 'bg-blue-600 text-white'
                      : 'text-[var(--pm-text-muted)] hover:text-[var(--pm-text-strong)]'
                  }`}
                >
                  Todos ({project.records.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRecordScope('pending')}
                  className={`px-2 py-1.5 rounded text-xs font-medium cursor-pointer ${
                    recordScope === 'pending'
                      ? 'bg-blue-600 text-white'
                      : 'text-[var(--pm-text-muted)] hover:text-[var(--pm-text-strong)]'
                  }`}
                >
                  Pendentes ({pendingRecords.length})
                </button>
                <button
                  type="button"
                  disabled={selectedRecords.length === 0}
                  onClick={() => setRecordScope('selected')}
                  className={`px-2 py-1.5 rounded text-xs font-medium cursor-pointer disabled:opacity-40 ${
                    recordScope === 'selected'
                      ? 'bg-blue-600 text-white'
                      : 'text-[var(--pm-text-muted)] hover:text-[var(--pm-text-strong)]'
                  }`}
                >
                  Marcados ({selectedRecords.length})
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="batch-size-input"
                className="block font-medium text-[var(--pm-text-muted)] mb-1.5"
              >
                Tamanho do lote sequencial (unidades)
              </label>
              <input
                id="batch-size-input"
                type="number"
                min={1}
                max={500}
                value={batchSize}
                onChange={(e) => setBatchSize(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3 py-2 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-sm text-[var(--pm-text-strong)] tabular-nums"
              />
            </div>
          </div>

          {/* 3. Odd Half-Sheet Savings Option */}
          <div className="space-y-2 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer text-[var(--pm-text-soft)]">
              <input
                type="checkbox"
                checked={omitEmptySectors}
                onChange={(e) => setOmitEmptySectors(e.target.checked)}
                className="accent-blue-600"
              />
              <span>
                Em lista ímpar, imprimir somente o 1º setor na última folha (omite setores vazios
                para economizar metade da folha)
              </span>
            </label>

            {hasOddRemainderInScope && omitEmptySectors && (
              <div className="px-3 py-2 rounded bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-300 dark:border-emerald-700/60 text-emerald-900 dark:text-emerald-200 tabular-nums">
                Lista ímpar ({activeScopeRecords.length} nomes · {slotsPerSheet} por folha): serão
                geradas{' '}
                <strong>{Math.ceil(activeScopeRecords.length / slotsPerSheet)} folhas</strong>, e na
                última folha apenas o <strong>1º setor</strong> será impresso.
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2.5 pt-3 border-t border-[var(--pm-border)]">
            <button
              type="button"
              onClick={() => {
                setSystemPrintRecords(activeScopeRecords);
                setShowSystemPrintModal(true);
              }}
              className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded inline-flex items-center gap-2 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              IMPRIMIR DO SISTEMA
            </button>

            <button
              type="button"
              onClick={() =>
                openConfirmation(
                  `Gerar PDF (${activeScopeRecords.length} ${
                    activeScopeRecords.length === 1 ? 'nome' : 'nomes'
                  } · ${slotsPerSheet}/folha)`,
                  activeScopeRecords
                )
              }
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded inline-flex items-center gap-2 cursor-pointer"
            >
              <FileDown className="w-4 h-4" />
              GERAR PDF
            </button>

            <button
              type="button"
              disabled={isPaused}
              onClick={() =>
                openConfirmation(
                  `Imprimir Próximo Lote (${batchSize} un.)`,
                  getNextPendingBatch(project.records, batchSize)
                )
              }
              className="px-4 py-2.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] disabled:opacity-40 border border-[var(--pm-border-strong)] text-[var(--pm-text-strong)] text-xs font-semibold rounded inline-flex items-center gap-2 cursor-pointer"
            >
              PRÓXIMO LOTE ({batchSize})
            </button>

            <button
              type="button"
              disabled={selectedRecords.length === 0}
              onClick={() =>
                openConfirmation(
                  `Reimpressão (${selectedRecords.length} un.)`,
                  selectedRecords,
                  true
                )
              }
              className="px-4 py-2.5 bg-amber-100 dark:bg-amber-600/20 hover:bg-amber-200 dark:hover:bg-amber-600/30 disabled:opacity-40 border border-amber-400 dark:border-amber-500/60 text-amber-800 dark:text-amber-300 text-xs font-semibold rounded cursor-pointer"
            >
              REIMPRIMIR SELECIONADOS ({selectedRecords.length})
            </button>
          </div>
        </div>

        {/* Physical Print Confirmation Panel */}
        <div className="bg-[var(--pm-panel)] border border-[var(--pm-border)] rounded-lg p-5 flex flex-col justify-between space-y-4">
          <div>
            <h3 className="text-sm font-bold text-[var(--pm-text-strong)]">Confirmação Física de Impressão</h3>
            <p className="text-xs text-[var(--pm-text-dim)] mt-1 leading-relaxed">
              Gerar o PDF não marca os itens como impressos automaticamente. Confirme abaixo após
              verificar as folhas na impressora.
            </p>
          </div>

          {activeBatchNumber !== null ? (
            <div className="space-y-2.5 text-xs">
              <div className="p-2.5 bg-[var(--pm-input)] border border-[var(--pm-border)] rounded tabular-nums">
                <p className="font-semibold text-[var(--pm-text-strong)]">
                  Lote #{activeBatchNumber} em acompanhamento
                </p>
                <p className="text-[var(--pm-text-dim)] mt-0.5">
                  {activeBatchRecordIds.length} registros vinculados
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleConfirmBatchStatus('ENVIADO PARA IMPRESSÃO')}
                className="w-full px-3 py-2 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-cyan-600/60 text-cyan-800 dark:text-cyan-300 font-medium rounded cursor-pointer"
              >
                Marcar como Enviado para Impressão
              </button>
              <button
                type="button"
                onClick={() => handleConfirmBatchStatus('IMPRESSO CONFIRMADO')}
                className="w-full px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                Confirmar Impresso
              </button>
              <button
                type="button"
                onClick={() => handleConfirmBatchStatus('ERRO')}
                className="w-full px-3 py-2 bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/70 border border-red-400 dark:border-red-700 text-red-700 dark:text-red-300 font-medium rounded inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                Registrar Erro de Impressão
              </button>
            </div>
          ) : (
            <div className="p-4 bg-[var(--pm-input)] border border-[var(--pm-border)] rounded text-xs text-[var(--pm-text-faint)]">
              Gere um PDF ao lado para habilitar a confirmação física do lote.
            </div>
          )}
        </div>
      </div>

      {/* Generated PDF Preview & Download Bar */}
      {generatedPdf && (() => {
        const previewSheets = paginateRecordsIntoSheets(
          generatedPdf.batchRecords,
          slotsPerSheet
        );
        const safeSheetIdx = Math.min(
          previewSheetIndex,
          Math.max(0, previewSheets.length - 1)
        );
        const activeSheet = previewSheets[safeSheetIdx];
        const effPaper = getEffectivePaperDimensions(project.paper);
        const scale = 1.9;
        const tpl = previewSide === 'front' ? project.front : project.back;

        return (
          <div className="bg-[var(--pm-panel)] border border-blue-500/70 dark:border-blue-700/70 rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-[var(--pm-border)] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[var(--pm-text-strong)] flex items-center gap-2">
                  <Eye className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Pré-visualização do PDF Gerado
                </h3>
                <p className="text-xs text-[var(--pm-text-dim)] font-mono tabular-nums">
                  {generatedPdf.result.relativePath} · {generatedPdf.result.sheetCount} folhas ·{' '}
                  {generatedPdf.result.pageCount} páginas
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {previewSheets.length > 0 && (
                  <div className="flex items-center gap-1 bg-[var(--pm-input)] border border-[var(--pm-border)] rounded px-2 py-1 text-xs tabular-nums">
                    <button
                      type="button"
                      disabled={safeSheetIdx === 0}
                      onClick={() => setPreviewSheetIndex((i) => Math.max(0, i - 1))}
                      aria-label="Folha anterior"
                      className="p-0.5 text-[var(--pm-text-muted)] disabled:opacity-30 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-1.5 text-[var(--pm-text-strong)]">
                      Folha {safeSheetIdx + 1} / {previewSheets.length}
                    </span>
                    <button
                      type="button"
                      disabled={safeSheetIdx >= previewSheets.length - 1}
                      onClick={() =>
                        setPreviewSheetIndex((i) =>
                          Math.min(previewSheets.length - 1, i + 1)
                        )
                      }
                      aria-label="Próxima folha"
                      className="p-0.5 text-[var(--pm-text-muted)] disabled:opacity-30 cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-1 p-0.5 bg-[var(--pm-input)] border border-[var(--pm-border)] rounded text-xs">
                  <button
                    type="button"
                    onClick={() => setPreviewSide('front')}
                    className={`px-2.5 py-1 rounded cursor-pointer ${
                      previewSide === 'front' ? 'bg-blue-600 text-white' : 'text-[var(--pm-text-dim)]'
                    }`}
                  >
                    Frente
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewSide('back')}
                    className={`px-2.5 py-1 rounded cursor-pointer ${
                      previewSide === 'back' ? 'bg-blue-600 text-white' : 'text-[var(--pm-text-dim)]'
                    }`}
                  >
                    Verso
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSystemPrintRecords(generatedPdf.batchRecords);
                    setShowSystemPrintModal(true);
                  }}
                  className="px-3 py-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-strong)] text-xs font-semibold rounded inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  Imprimir Estas Páginas
                </button>

                <button
                  type="button"
                  onClick={() =>
                    triggerBrowserDownload(
                      generatedPdf.result.pdfBytes,
                      generatedPdf.result.fileName,
                      'application/pdf'
                    )
                  }
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Baixar PDF ({generatedPdf.result.category})
                </button>

                {generatedPdf.secondaryBackResult && (
                  <button
                    type="button"
                    onClick={() =>
                      triggerBrowserDownload(
                        generatedPdf.secondaryBackResult!.pdfBytes,
                        generatedPdf.secondaryBackResult!.fileName,
                        'application/pdf'
                      )
                    }
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Etapa 2: Baixar PDF Verso
                  </button>
                )}
              </div>
            </div>

            {/* Crisp Visual Sheet Preview */}
            <div className="bg-[var(--pm-workspace)] p-6 flex justify-center overflow-x-auto">
              <div
                className="relative bg-white shadow-xl shrink-0 overflow-hidden"
                style={{
                  width: effPaper.widthMm * scale,
                  height: effPaper.heightMm * scale,
                  backgroundColor: tpl.backgroundColor || '#FFFFFF',
                }}
              >
                {tpl.slots
                  .filter((slot) =>
                    omitEmptySectors ? Boolean(activeSheet?.slots[slot.index - 1]) : true
                  )
                  .map((slot) => {
                    const rec = activeSheet?.slots[slot.index - 1] ?? null;
                    return (
                      <div
                        key={slot.index}
                        className="absolute border border-dashed border-slate-300 pointer-events-none"
                        style={{
                          left: slot.xMm * scale,
                          top: slot.yMm * scale,
                          width: slot.widthMm * scale,
                          height: slot.heightMm * scale,
                        }}
                      >
                        <span className="absolute -top-3.5 left-0 text-[9px] font-mono text-slate-400">
                          Pos. {slot.index} {rec ? `(#${rec.seqNumber})` : '(Vazia)'}
                        </span>
                      </div>
                    );
                  })}

                {[...tpl.elements]
                  .filter((el) => el.visible)
                  .sort((a, b) => a.zIndex - b.zIndex)
                  .map((el) => {
                    const { shouldRender, record: rec } = shouldRenderElementOnSheet(
                      el,
                      tpl.elements,
                      tpl.slots,
                      activeSheet?.slots ?? [],
                      omitEmptySectors
                    );
                    if (!shouldRender) return null;

                    const xMm =
                      previewSide === 'back' && project.paper.mirrorBackHorizontally
                        ? effPaper.widthMm - (el.xMm + el.widthMm)
                        : el.xMm;

                    const asset =
                      el.type === 'image'
                        ? project.assets.find((a) => a.id === el.assetId)
                        : undefined;

                    const fittedText =
                      el.type === 'text'
                        ? fitTextToBox(
                            resolveTextForRecord(el, rec),
                            el.widthMm,
                            el.heightMm,
                            el.fontSizePt,
                            el.minFontSizePt,
                            el.paddingMm,
                            el.wrapText,
                            el.autoShrink,
                            el.letterSpacing
                          )
                        : null;

                    return (
                      <div
                        key={el.id}
                        className="absolute overflow-hidden"
                        style={{
                          left: xMm * scale,
                          top: el.yMm * scale,
                          width: el.widthMm * scale,
                          height: el.heightMm * scale,
                          opacity: el.opacity,
                          transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
                        }}
                      >
                        {el.type === 'image' ? (
                          asset?.previewUrl ? (
                            <img
                              src={asset.previewUrl}
                              alt={el.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full"
                              style={{
                                objectFit:
                                  el.fitMode === 'cover'
                                    ? 'cover'
                                    : el.fitMode === 'fill'
                                    ? 'fill'
                                    : 'contain',
                              }}
                            />
                          ) : null
                        ) : (
                          <div
                            className="w-full h-full flex whitespace-pre-wrap"
                            style={{
                              padding: el.paddingMm * scale,
                              fontFamily:
                                el.fontFamily === 'Courier'
                                  ? 'JetBrains Mono, monospace'
                                  : el.fontFamily === 'TimesRoman'
                                  ? 'Georgia, serif'
                                  : 'DM Sans, sans-serif',
                              fontSize: `${(((fittedText?.fittedFontSizePt ?? el.fontSizePt) * 25.4) / 72) * scale}px`,
                              lineHeight: 1.25,
                              color: el.color,
                              fontWeight: el.bold ? 700 : 400,
                              fontStyle: el.italic ? 'italic' : 'normal',
                              textDecoration: el.underline ? 'underline' : 'none',
                              textAlign: el.align,
                              letterSpacing: `${el.letterSpacing}px`,
                              alignItems:
                                el.verticalAlign === 'middle'
                                  ? 'center'
                                  : el.verticalAlign === 'bottom'
                                  ? 'flex-end'
                                  : 'flex-start',
                              justifyContent:
                                el.align === 'center'
                                  ? 'center'
                                  : el.align === 'right'
                                  ? 'flex-end'
                                  : 'flex-start',
                            }}
                          >
                            <span className="w-full">
                              {fittedText?.resolvedText ?? ''}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Visible Lista de Impressão (Fila de Produção) */}
      <div className="bg-[var(--pm-panel)] border border-[var(--pm-border)] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--pm-border)] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[var(--pm-text-strong)]">Lista de Impressão (Fila de Produção)</h3>
            <p className="text-xs text-[var(--pm-text-dim)] mt-0.5 tabular-nums">
              Marque os registros para imprimir em seleção ou confira a folha/posição de cada item.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-0.5 bg-[var(--pm-input)] border border-[var(--pm-border)] rounded text-xs">
              {(
                [
                  { key: 'ALL', label: 'Todos' },
                  { key: 'PENDENTE', label: 'Pendentes' },
                  { key: 'SELECTED', label: `Selecionados (${selectedRecords.length})` },
                  { key: 'IMPRESSO CONFIRMADO', label: 'Impressos' },
                  { key: 'ERRO', label: 'Com Erro' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setQueueFilter(tab.key)}
                  className={`px-2.5 py-1 rounded cursor-pointer whitespace-nowrap ${
                    queueFilter === tab.key
                      ? 'bg-blue-600 text-white'
                      : 'text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                onChangeSelectedRecordIds(
                  getNextPendingBatch(project.records, batchSize).map((r) => r.id)
                )
              }
              className="px-2.5 py-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-xs text-blue-700 dark:text-blue-300 rounded cursor-pointer whitespace-nowrap"
            >
              Selecionar Próximo Lote ({batchSize})
            </button>

            <button
              type="button"
              onClick={() =>
                onChangeSelectedRecordIds(
                  project.records
                    .filter((r) => r.status === 'PENDENTE')
                    .map((r) => r.id)
                )
              }
              className="px-2.5 py-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-xs text-[var(--pm-text-muted)] rounded cursor-pointer whitespace-nowrap"
            >
              Selecionar Pendentes
            </button>

            {selectedRecordIds.length > 0 && (
              <button
                type="button"
                onClick={() => onChangeSelectedRecordIds([])}
                className="px-2.5 py-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-xs text-[var(--pm-text-dim)] rounded cursor-pointer whitespace-nowrap"
              >
                Limpar Seleção
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs tabular-nums">
            <thead className="sticky top-0 bg-[var(--pm-subpanel)] border-b border-[var(--pm-border)] text-[var(--pm-text-dim)]">
              <tr>
                <th className="p-3 w-10">
                  <input
                    type="checkbox"
                    checked={
                      project.records.length > 0 &&
                      project.records.every((r) => selectedRecordIds.includes(r.id))
                    }
                    onChange={(e) => {
                      if (e.target.checked) {
                        onChangeSelectedRecordIds(project.records.map((r) => r.id));
                      } else {
                        onChangeSelectedRecordIds([]);
                      }
                    }}
                    aria-label="Selecionar toda a lista de impressão"
                    className="accent-blue-600 cursor-pointer"
                  />
                </th>
                <th className="p-3 font-semibold w-14">#</th>
                {project.columns.slice(0, 4).map((col) => (
                  <th key={col.id} className="p-3 font-semibold">
                    {col.name}
                  </th>
                ))}
                <th className="p-3 font-semibold">Folha / Posição</th>
                <th className="p-3 font-semibold">Status</th>
                <th className="p-3 font-semibold text-right">Reimp.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--pm-border)]">
              {(() => {
                const filteredQueue = project.records.filter((r) => {
                  if (queueFilter === 'SELECTED') return selectedRecordIds.includes(r.id);
                  if (queueFilter !== 'ALL') return r.status === queueFilter;
                  return true;
                });

                if (filteredQueue.length === 0) {
                  return (
                    <tr>
                      <td
                        colSpan={Math.min(4, project.columns.length) + 5}
                        className="p-8 text-center text-[var(--pm-text-dim)]"
                      >
                        Nenhum registro neste filtro da lista de impressão.
                      </td>
                    </tr>
                  );
                }

                return filteredQueue.map((rec) => {
                  const originalIdx = project.records.findIndex((r) => r.id === rec.id);
                  const effectiveIdx = originalIdx >= 0 ? originalIdx : 0;
                  const checked = selectedRecordIds.includes(rec.id);
                  const sheetNum = Math.floor(effectiveIdx / slotsPerSheet) + 1;
                  const slotNum = (effectiveIdx % slotsPerSheet) + 1;
                  return (
                    <tr
                      key={rec.id}
                      className={`hover:bg-[var(--pm-surface)]/70 ${
                        checked ? 'bg-blue-50 dark:bg-blue-950/25' : ''
                      }`}
                    >
                      <td className="p-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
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
                          aria-label={`Marcar registro #${rec.seqNumber} para impressão`}
                          className="accent-blue-600 cursor-pointer"
                        />
                      </td>
                      <td className="p-2.5 font-mono text-[var(--pm-text-muted)]">{rec.seqNumber}</td>
                      {project.columns.slice(0, 4).map((col) => (
                        <td key={col.id} className="p-2.5 text-[var(--pm-text-strong)] max-w-[200px] truncate">
                          {rec.fields[col.name] || '—'}
                        </td>
                      ))}
                      <td className="p-2.5 font-mono text-[var(--pm-text-dim)]">
                        Folha {sheetNum} · Pos. {slotNum}
                      </td>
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
                      <td className="p-2.5 text-right font-mono text-[var(--pm-text-dim)]">
                        {rec.reprintCount}
                      </td>
                    </tr>
                  );
                });
              })()}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pre-Operation Confirmation Modal */}
      {confirmOp && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[var(--pm-panel)] border border-[var(--pm-border-strong)] rounded-lg max-w-xl w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-[var(--pm-text-strong)]">
              Confirmar Operação: {confirmOp.actionLabel}
            </h3>

            <div className="grid grid-cols-3 gap-3 bg-[var(--pm-input)] border border-[var(--pm-border)] p-3 rounded text-xs tabular-nums">
              <div>
                <p className="text-[var(--pm-text-dim)]">Registros</p>
                <p className="text-base font-bold text-[var(--pm-text-strong)]">{confirmOp.records.length}</p>
              </div>
              <div>
                <p className="text-[var(--pm-text-dim)]">Folhas A4</p>
                <p className="text-base font-bold text-blue-600 dark:text-blue-400">{confirmOp.sheetCount}</p>
              </div>
              <div>
                <p className="text-[var(--pm-text-dim)]">Páginas no PDF</p>
                <p className="text-base font-bold text-[var(--pm-text-strong)]">{confirmOp.pageCount}</p>
              </div>
            </div>

            <div className="text-xs text-[var(--pm-text-muted)] space-y-1">
              <p>
                Configuração:{' '}
                <span className="font-semibold text-[var(--pm-text-strong)]">
                  {duplexOption === 'both'
                    ? 'Frente e Verso Completo (intercalado para duplex)'
                    : duplexOption === 'manual-2step'
                    ? 'Impressão Manual em 2 Etapas (Frente e Verso separados)'
                    : duplexOption === 'front-only'
                    ? 'Somente Frente'
                    : 'Somente Verso'}
                </span>{' '}
                · Virada:{' '}
                {project.paper.duplexFlipEdge === 'long' ? 'Borda longa' : 'Borda curta'}
              </p>
            </div>

            <div className="max-h-44 overflow-y-auto bg-[var(--pm-input)] border border-[var(--pm-border)] rounded divide-y divide-[var(--pm-border)] text-xs">
              {confirmOp.records.map((r) => (
                <div key={r.id} className="px-3 py-1.5 flex items-center justify-between">
                  <span className="text-[var(--pm-text-strong)] truncate">{getPrimaryLabel(r)}</span>
                  <span className="font-mono text-[var(--pm-text-dim)] tabular-nums">
                    #{r.seqNumber} · {r.status}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--pm-border)]">
              <button
                type="button"
                onClick={() => setConfirmOp(null)}
                className="px-4 py-2 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-xs text-[var(--pm-text-soft)] rounded cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={generating}
                onClick={executeConfirmedPdfGeneration}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-xs font-semibold text-white rounded cursor-pointer"
              >
                {generating ? 'Gerando PDF...' : 'Confirmar e Gerar PDF'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Reset Control */}
      {showResetConfirm && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[var(--pm-panel)] border border-red-400 dark:border-red-800/70 rounded-lg max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-[var(--pm-text-strong)]">Zerar Controle de Impressão?</h3>
            <p className="text-xs text-[var(--pm-text-muted)]">
              Todos os registros deste projeto retornarão ao status{' '}
              <span className="font-semibold text-amber-700 dark:text-amber-400">PENDENTE</span>. O histórico anterior
              de lotes e PDFs será preservado.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                className="px-4 py-2 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-xs text-[var(--pm-text-soft)] rounded cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleResetControl}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-xs font-semibold text-white rounded cursor-pointer"
              >
                Confirmar Reset
              </button>
            </div>
          </div>
        </div>
      )}

      {/* System Print Modal */}
      {showSystemPrintModal && (
        <SystemPrintModal
          project={project}
          records={systemPrintRecords ?? activeScopeRecords}
          initialSidesMode={effectiveSidesMode}
          initialOmitEmptySectors={omitEmptySectors}
          onClose={() => setShowSystemPrintModal(false)}
          onAfterSystemPrint={async (
            printedRecords,
            sidesMode,
            selectedPages,
            sheetCount,
            markSent
          ) => {
            if (!markSent || printedRecords.length === 0) return;
            const batchNo = project.nextBatchNumber;
            const targetIds = printedRecords.map((r) => r.id);
            const category: PdfCategory =
              sidesMode === 'front-only'
                ? 'Frente'
                : sidesMode === 'back-only'
                ? 'Verso'
                : 'Completos';
            const updatedRecords = updateRecordsStatus(
              project.records,
              targetIds,
              'ENVIADO PARA IMPRESSÃO',
              batchNo,
              {
                note: `Impressão direta do sistema (${selectedPages.length} páginas)`,
              }
            );
            const now = new Date();
            const historyEntry: HistoryEntry = {
              id: `hist_${Date.now()}`,
              date: now.toLocaleDateString('pt-BR'),
              time: now.toLocaleTimeString('pt-BR', {
                hour: '2-digit',
                minute: '2-digit',
              }),
              projectId: project.id,
              projectName: project.name,
              batchNumber: batchNo,
              recordIds: targetIds,
              recordNumbers: printedRecords.map((r) => r.seqNumber),
              sheetCount,
              pageCount: selectedPages.length,
              pdfFileName: `impressao_sistema_lote_${String(batchNo).padStart(3, '0')}`,
              pdfCategory: category,
              status: 'ENVIADO PARA IMPRESSÃO',
              isReprint: false,
              occurrences: `Impressão do sistema (${
                sidesMode === 'front-only'
                  ? 'Só Frente'
                  : sidesMode === 'back-only'
                  ? 'Só Verso'
                  : 'Frente e Verso'
              } · Páginas: ${selectedPages.join(', ')})`,
            };
            await onSaveProject({
              ...project,
              records: updatedRecords,
              history: [historyEntry, ...project.history],
              nextBatchNumber: batchNo + 1,
            });
            setActiveBatchRecordIds(targetIds);
            setActiveBatchNumber(batchNo);
            setStatusFeedback(
              `Impressão do sistema registrada no Lote #${batchNo} (${selectedPages.length} páginas). Confirme abaixo após imprimir.`
            );
          }}
          onGeneratePdfSubset={async (
            targetRecords,
            sidesMode,
            selectedPages,
            omitEmpty
          ) => {
            const batchNo = project.nextBatchNumber;
            const category: PdfCategory =
              sidesMode === 'front-only'
                ? 'Frente'
                : sidesMode === 'back-only'
                ? 'Verso'
                : 'Completos';
            const result = await generateProjectPdf({
              project,
              records: targetRecords,
              category,
              duplexMode: sidesMode,
              batchNumber: batchNo,
              omitEmptySectors: omitEmpty,
              selectedPageNumbers: selectedPages,
            });
            await saveProjectBinaryFile(
              project.folderName,
              result.relativePath,
              result.pdfBytes,
              'application/pdf'
            );
            const copy = new Uint8Array(result.pdfBytes.byteLength);
            copy.set(result.pdfBytes);
            const previewUrl = URL.createObjectURL(
              new Blob([copy.buffer], { type: 'application/pdf' })
            );
            const targetIds = targetRecords.map((r) => r.id);
            const updatedRecords = updateRecordsStatus(
              project.records,
              targetIds,
              'PDF GERADO',
              batchNo,
              { pdfFileName: result.fileName, note: `PDF (${category})` }
            );
            const now = new Date();
            const historyEntry: HistoryEntry = {
              id: `hist_${Date.now()}`,
              date: now.toLocaleDateString('pt-BR'),
              time: now.toLocaleTimeString('pt-BR', {
                hour: '2-digit',
                minute: '2-digit',
              }),
              projectId: project.id,
              projectName: project.name,
              batchNumber: batchNo,
              recordIds: targetIds,
              recordNumbers: targetRecords.map((r) => r.seqNumber),
              sheetCount: result.sheetCount,
              pageCount: result.pageCount,
              pdfFileName: result.fileName,
              pdfCategory: result.category,
              status: 'PDF GERADO',
              isReprint: false,
              occurrences: `PDF ${category} (${result.pageCount} páginas selecionadas)`,
            };
            await onSaveProject({
              ...project,
              records: updatedRecords,
              history: [historyEntry, ...project.history],
              nextBatchNumber: batchNo + 1,
            });
            setActiveBatchRecordIds(targetIds);
            setActiveBatchNumber(batchNo);
            setPreviewSheetIndex(0);
            setPreviewSide(sidesMode === 'back-only' ? 'back' : 'front');
            setGeneratedPdf({
              result,
              previewUrl,
              batchRecords: targetRecords,
            });
            setStatusFeedback(
              `PDF "${result.fileName}" gerado (${result.pageCount} páginas) e salvo em ${result.relativePath}.`
            );
          }}
        />
      )}
    </div>
  );
};
