import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileDown,
  Printer,
  Scissors,
  X,
} from 'lucide-react';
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
  buildPrintablePages,
  parsePageRange,
  shouldRenderElementOnSheet,
  type PageRangeMode,
  type PrintablePageDescriptor,
  type PrintSidesMode,
} from '../engine/printEngine';
import type { DataRecord, PrintProject } from '../types/printMaster';

interface SystemPrintModalProps {
  project: PrintProject;
  records: DataRecord[];
  initialSidesMode: PrintSidesMode;
  initialOmitEmptySectors: boolean;
  onClose: () => void;
  onAfterSystemPrint?: (
    printedRecords: DataRecord[],
    sidesMode: PrintSidesMode,
    selectedPages: number[],
    sheetCount: number,
    markSent: boolean
  ) => Promise<void> | void;
  onGeneratePdfSubset?: (
    records: DataRecord[],
    sidesMode: PrintSidesMode,
    selectedPages: number[],
    omitEmptySectors: boolean
  ) => Promise<void> | void;
}

export const SystemPrintModal: React.FC<SystemPrintModalProps> = ({
  project,
  records,
  initialSidesMode,
  initialOmitEmptySectors,
  onClose,
  onAfterSystemPrint,
  onGeneratePdfSubset,
}) => {
  const [sidesMode, setSidesMode] = useState<PrintSidesMode>(initialSidesMode);
  const [rangeMode, setRangeMode] = useState<PageRangeMode>('all');
  const [rangeInput, setRangeInput] = useState<string>('1');
  const [omitEmptySectors, setOmitEmptySectors] = useState<boolean>(
    initialOmitEmptySectors
  );
  const [markAsSent, setMarkAsSent] = useState<boolean>(true);
  const [previewIdx, setPreviewIdx] = useState<number>(0);
  const [printingBusy, setPrintingBusy] = useState<boolean>(false);
  const [pdfBusy, setPdfBusy] = useState<boolean>(false);
  const [printNotice, setPrintNotice] = useState<string | null>(null);

  const printRootRef = useRef<HTMLDivElement | null>(null);

  const slotsPerSheet = useMemo(() => getEffectiveSlotsPerSheet(project), [project]);
  const effPaper = useMemo(
    () => getEffectivePaperDimensions(project.paper),
    [project.paper]
  );

  const sheets = useMemo(
    () => paginateRecordsIntoSheets(records, slotsPerSheet),
    [records, slotsPerSheet]
  );

  const allPages = useMemo(
    () => buildPrintablePages(sheets, sidesMode),
    [sheets, sidesMode]
  );

  const rangeResult = useMemo(
    () => parsePageRange(rangeMode, rangeInput, allPages.length),
    [rangeMode, rangeInput, allPages.length]
  );

  const selectedPages: PrintablePageDescriptor[] = useMemo(() => {
    const allowed = new Set(rangeResult.pages);
    return allPages.filter((p) => allowed.has(p.pageNumber));
  }, [allPages, rangeResult.pages]);

  const safePreviewIdx = Math.min(
    previewIdx,
    Math.max(0, selectedPages.length - 1)
  );
  const activePreviewPage = selectedPages[safePreviewIdx] ?? null;

  const hasOddPartialLastSheet =
    slotsPerSheet >= 2 &&
    records.length > 0 &&
    records.length % slotsPerSheet !== 0;

  // Keep @page paper dimensions synced to the active project sheet size
  useEffect(() => {
    const styleId = 'pm-dynamic-page-size';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `@page { size: ${effPaper.widthMm}mm ${effPaper.heightMm}mm; margin: 0; }`;
  }, [effPaper.widthMm, effPaper.heightMm]);

  const handlePrintNow = async () => {
    if (selectedPages.length === 0) return;
    setPrintingBusy(true);
    setPrintNotice(null);

    try {
      // Wait for paint and image decoding inside the print portal
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      if (printRootRef.current) {
        const imgs = Array.from(printRootRef.current.querySelectorAll('img'));
        await Promise.all(
          imgs.map(async (img) => {
            if (!img.complete) {
              await new Promise<void>((res) => {
                img.onload = () => res();
                img.onerror = () => res();
              });
            }
            if (typeof img.decode === 'function') {
              try {
                await img.decode();
              } catch {
                // ignore decode errors on fallback
              }
            }
          })
        );
      }

      window.print();

      const uniqueRecordIds = new Set<string>();
      for (const p of selectedPages) {
        for (const rec of p.slotRecords) {
          if (rec) uniqueRecordIds.add(rec.id);
        }
      }
      const printedRecords = records.filter((r) => uniqueRecordIds.has(r.id));
      const uniqueSheetCount = new Set(selectedPages.map((p) => p.sheetNumber)).size;

      if (onAfterSystemPrint) {
        await onAfterSystemPrint(
          printedRecords,
          sidesMode,
          rangeResult.pages,
          uniqueSheetCount,
          markAsSent
        );
      }

      setPrintNotice(
        `Diálogo de impressão aberto para ${selectedPages.length} ${
          selectedPages.length === 1 ? 'página' : 'páginas'
        }.`
      );
    } catch (err) {
      setPrintNotice(
        err instanceof Error ? err.message : 'Erro ao preparar páginas para impressão.'
      );
    } finally {
      setPrintingBusy(false);
    }
  };

  const handleExportPdf = async () => {
    if (!onGeneratePdfSubset || selectedPages.length === 0) return;
    setPdfBusy(true);
    setPrintNotice(null);
    try {
      await onGeneratePdfSubset(
        records,
        sidesMode,
        rangeResult.pages,
        omitEmptySectors
      );
      onClose();
    } catch (err) {
      setPrintNotice(
        err instanceof Error ? err.message : 'Erro ao gerar PDF das páginas selecionadas.'
      );
    } finally {
      setPdfBusy(false);
    }
  };

  const renderSheetContent = (
    pageDesc: PrintablePageDescriptor,
    scaleOrMm: { unit: 'px'; scale: number } | { unit: 'mm' }
  ) => {
    const tpl = pageDesc.side === 'front' ? project.front : project.back;
    const isMm = scaleOrMm.unit === 'mm';
    const mult = isMm ? 1 : scaleOrMm.scale;
    const lenUnit = isMm ? 'mm' : 'px';

    const sortedElements = [...tpl.elements]
      .filter((el) => el.visible)
      .sort((a, b) => a.zIndex - b.zIndex);

    return (
      <>
        {/* Registration Marks (only for active non-empty slots in multi-slot grid) */}
        {project.paper.showRegistrationMarks &&
          tpl.slots.length >= 2 &&
          tpl.slots
            .filter((slot) =>
              omitEmptySectors
                ? Boolean(pageDesc.slotRecords[slot.index - 1])
                : true
            )
            .map((slot) => (
              <div
                key={`reg_${slot.index}`}
                className="absolute border border-dashed border-slate-400/50 pointer-events-none"
                style={{
                  left: `${slot.xMm * mult}${lenUnit}`,
                  top: `${slot.yMm * mult}${lenUnit}`,
                  width: `${slot.widthMm * mult}${lenUnit}`,
                  height: `${slot.heightMm * mult}${lenUnit}`,
                }}
              />
            ))}

        {sortedElements.map((el) => {
          const { shouldRender, record: rec } = shouldRenderElementOnSheet(
            el,
            tpl.elements,
            tpl.slots,
            pageDesc.slotRecords,
            omitEmptySectors
          );
          if (!shouldRender) return null;

          const xMm =
            pageDesc.side === 'back' && project.paper.mirrorBackHorizontally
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

          const fontSizeCss =
            el.type === 'text'
              ? isMm
                ? `${fittedText?.fittedFontSizePt ?? el.fontSizePt}pt`
                : `${(((fittedText?.fittedFontSizePt ?? el.fontSizePt) * 25.4) / 72) * mult}px`
              : undefined;

          return (
            <div
              key={el.id}
              className="absolute overflow-hidden"
              style={{
                left: `${xMm * mult}${lenUnit}`,
                top: `${el.yMm * mult}${lenUnit}`,
                width: `${el.widthMm * mult}${lenUnit}`,
                height: `${el.heightMm * mult}${lenUnit}`,
                opacity: el.opacity,
                transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
                zIndex: el.zIndex,
              }}
            >
              {el.type === 'image' ? (
                asset?.previewUrl ? (
                  <img
                    src={asset.previewUrl}
                    alt={el.name}
                    decoding="sync"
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
                    padding: `${el.paddingMm * mult}${lenUnit}`,
                    fontFamily:
                      el.fontFamily === 'Courier'
                        ? 'JetBrains Mono, monospace'
                        : el.fontFamily === 'TimesRoman'
                        ? 'Georgia, serif'
                        : 'DM Sans, sans-serif',
                    fontSize: fontSizeCss,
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
                  <span className="w-full">{fittedText?.resolvedText ?? ''}</span>
                </div>
              )}
            </div>
          );
        })}
      </>
    );
  };

  const previewScale = 1.45;

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/65 dark:bg-black/80 flex items-center justify-center p-4">
        <div className="bg-[var(--pm-panel)] border border-[var(--pm-border-strong)] rounded-lg max-w-5xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
          {/* Header */}
          <div className="px-5 py-3.5 border-b border-[var(--pm-border)] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <Printer className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <div>
                <h3 className="text-base font-bold text-[var(--pm-text-strong)]">
                  Imprimir do Sistema
                </h3>
                <p className="text-xs text-[var(--pm-text-dim)] tabular-nums">
                  {records.length}{' '}
                  {records.length === 1 ? 'nome' : 'nomes'} · {slotsPerSheet} por folha ·{' '}
                  {sheets.length} {sheets.length === 1 ? 'folha' : 'folhas'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar janela de impressão"
              className="p-1.5 rounded text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)] hover:bg-[var(--pm-hover)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body: Left Controls + Right Live Print Preview */}
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
            {/* Controls Column */}
            <div className="lg:col-span-5 p-4 border-b lg:border-b-0 lg:border-r border-[var(--pm-border)] overflow-y-auto space-y-3.5 text-xs">
              {/* Sides Selector */}
              <div className="space-y-1.5">
                <p className="font-semibold text-[var(--pm-text-strong)]">
                  1. Lados da Impressão
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'front-only', label: 'Só de Frente' },
                      { id: 'back-only', label: 'Só de Verso' },
                      { id: 'both', label: 'Frente e Verso' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setSidesMode(opt.id);
                        setPreviewIdx(0);
                      }}
                      className={`px-2.5 py-2 rounded border font-semibold cursor-pointer transition-colors ${
                        sidesMode === opt.id
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border-[var(--pm-border-strong)] text-[var(--pm-text-soft)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Page Range Selector */}
              <div className="space-y-1.5">
                <p className="font-semibold text-[var(--pm-text-strong)]">
                  2. Páginas para Imprimir ({allPages.length} disponíveis)
                </p>
                <div className="space-y-1">
                  {(
                    [
                      {
                        id: 'all',
                        label: `Todas as páginas (1 a ${allPages.length})`,
                      },
                      {
                        id: 'first',
                        label: 'Somente a 1ª página (Página 1)',
                      },
                      {
                        id: 'range',
                        label: 'Intervalo personalizado (ex.: 1-3, 5)',
                      },
                      {
                        id: 'odd',
                        label: 'Somente páginas ímpares (1, 3, 5...)',
                      },
                      {
                        id: 'even',
                        label: 'Somente páginas pares (2, 4, 6...)',
                      },
                    ] as const
                  ).map((opt) => (
                    <label
                      key={opt.id}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded border cursor-pointer ${
                        rangeMode === opt.id
                          ? 'bg-blue-50 dark:bg-blue-950/35 border-blue-500 text-[var(--pm-text-strong)] font-medium'
                          : 'bg-[var(--pm-input)] border-[var(--pm-border)] text-[var(--pm-text-muted)] hover:border-[var(--pm-border-strong)]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="pm-print-range-mode"
                        checked={rangeMode === opt.id}
                        onChange={() => {
                          setRangeMode(opt.id);
                          setPreviewIdx(0);
                        }}
                        className="accent-blue-600"
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>

                {rangeMode === 'range' && (
                  <div className="pt-1">
                    <input
                      id="print-page-range-input"
                      type="text"
                      value={rangeInput}
                      onChange={(e) => {
                        setRangeInput(e.target.value);
                        setPreviewIdx(0);
                      }}
                      placeholder="Ex.: 1-3, 5"
                      className="w-full px-3 py-2 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-sm text-[var(--pm-text-strong)] font-mono"
                    />
                  </div>
                )}

                {rangeResult.error && (
                  <p className="text-red-600 dark:text-red-400 font-medium">
                    {rangeResult.error}
                  </p>
                )}
              </div>

              {/* Odd Half-Sheet Savings */}
              <div className="space-y-2 border-t border-[var(--pm-border)] pt-4">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={omitEmptySectors}
                    onChange={(e) => setOmitEmptySectors(e.target.checked)}
                    className="mt-0.5 accent-blue-600"
                  />
                  <span className="text-[var(--pm-text-soft)] leading-relaxed">
                    <strong className="text-[var(--pm-text-strong)]">
                      Economizar metade da folha em lista ímpar:
                    </strong>{' '}
                    quando sobrar setor vazio na última página, imprimir somente o 1º setor e
                    excluir os setores sem nome.
                  </span>
                </label>

                {hasOddPartialLastSheet && omitEmptySectors && (
                  <div className="p-2.5 rounded bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-300 dark:border-emerald-700/60 text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
                    <Scissors className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                    <span>
                      Lista ímpar ({records.length} nomes): a última folha imprimirá{' '}
                      <strong>somente o 1º setor</strong>, mantendo o restante da folha em branco.
                    </span>
                  </div>
                )}
              </div>

              {/* Register History Option */}
              <div className="border-t border-[var(--pm-border)] pt-3">
                <label className="flex items-center gap-2 cursor-pointer text-[var(--pm-text-muted)]">
                  <input
                    type="checkbox"
                    checked={markAsSent}
                    onChange={(e) => setMarkAsSent(e.target.checked)}
                    className="accent-blue-600"
                  />
                  <span>Registrar lote no histórico e marcar como Enviado para Impressão</span>
                </label>
              </div>

              {printNotice && (
                <div className="p-2.5 rounded bg-blue-50 dark:bg-blue-950/40 border border-blue-300 dark:border-blue-700/60 text-blue-900 dark:text-blue-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{printNotice}</span>
                </div>
              )}
            </div>

            {/* Live Preview Column */}
            <div className="lg:col-span-7 bg-[var(--pm-workspace)] p-4 flex flex-col min-h-[340px] overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 shrink-0 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-[var(--pm-text-strong)]">
                    Páginas que serão impressas: {selectedPages.length}
                  </span>
                  {activePreviewPage?.isPartialOddSheet && omitEmptySectors && (
                    <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[11px] font-medium">
                      Folha {activePreviewPage.sheetNumber} · Só 1º setor (economiza 1/2 folha)
                    </span>
                  )}
                </div>

                {selectedPages.length > 0 && (
                  <div className="flex items-center gap-1 bg-[var(--pm-panel)] border border-[var(--pm-border)] rounded px-2 py-1 tabular-nums">
                    <button
                      type="button"
                      disabled={safePreviewIdx === 0}
                      onClick={() => setPreviewIdx((i) => Math.max(0, i - 1))}
                      aria-label="Página anterior na prévia"
                      className="p-0.5 text-[var(--pm-text-muted)] disabled:opacity-30 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-1.5 text-[var(--pm-text-strong)] font-medium">
                      Pág. {activePreviewPage?.pageNumber} (Folha{' '}
                      {activePreviewPage?.sheetNumber} ·{' '}
                      {activePreviewPage?.side === 'front' ? 'Frente' : 'Verso'})
                    </span>
                    <button
                      type="button"
                      disabled={safePreviewIdx >= selectedPages.length - 1}
                      onClick={() =>
                        setPreviewIdx((i) => Math.min(selectedPages.length - 1, i + 1))
                      }
                      aria-label="Próxima página na prévia"
                      className="p-0.5 text-[var(--pm-text-muted)] disabled:opacity-30 cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-auto flex items-start justify-center py-2">
                {activePreviewPage ? (
                  <div
                    className="relative bg-white shadow-xl shrink-0 overflow-hidden"
                    style={{
                      width: effPaper.widthMm * previewScale,
                      height: effPaper.heightMm * previewScale,
                      backgroundColor:
                        (activePreviewPage.side === 'front'
                          ? project.front.backgroundColor
                          : project.back.backgroundColor) || '#FFFFFF',
                    }}
                  >
                    {renderSheetContent(activePreviewPage, {
                      unit: 'px',
                      scale: previewScale,
                    })}
                  </div>
                ) : (
                  <div className="self-center text-xs text-[var(--pm-text-dim)]">
                    Selecione ao menos uma página válida para visualizar.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="px-5 py-3.5 border-t border-[var(--pm-border)] bg-[var(--pm-subpanel)] flex flex-wrap items-center justify-between gap-3 shrink-0">
            <p className="text-xs text-[var(--pm-text-dim)] tabular-nums">
              Resumo: {selectedPages.length}{' '}
              {selectedPages.length === 1 ? 'página' : 'páginas'} · Papel {project.paper.preset}{' '}
              ({effPaper.widthMm}×{effPaper.heightMm} mm)
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-xs text-[var(--pm-text-soft)] rounded cursor-pointer"
              >
                Fechar
              </button>
              {onGeneratePdfSubset && (
                <button
                  type="button"
                  disabled={pdfBusy || selectedPages.length === 0}
                  onClick={handleExportPdf}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-xs font-semibold text-white rounded inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  {pdfBusy ? 'Gerando PDF...' : 'Gerar PDF destas páginas'}
                </button>
              )}
              <button
                type="button"
                disabled={printingBusy || selectedPages.length === 0}
                onClick={handlePrintNow}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-xs font-semibold text-white rounded inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                {printingBusy ? 'Preparando...' : 'IMPRIMIR AGORA'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Dedicated @media print Sheet Stack Portal */}
      {createPortal(
        <div id="print-master-print-root" ref={printRootRef}>
          {selectedPages.map((pageDesc) => {
            const tpl = pageDesc.side === 'front' ? project.front : project.back;
            return (
              <div
                key={`pm_print_page_${pageDesc.pageNumber}`}
                className="pm-print-page"
                style={{
                  width: `${effPaper.widthMm}mm`,
                  height: `${effPaper.heightMm}mm`,
                  backgroundColor: tpl.backgroundColor || '#FFFFFF',
                }}
              >
                {renderSheetContent(pageDesc, { unit: 'mm' })}
              </div>
            );
          })}
        </div>,
        document.body
      )}
    </>
  );
};
