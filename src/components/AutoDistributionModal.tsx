import React, { useMemo, useState } from 'react';
import { Grid, X } from 'lucide-react';
import {
  calculateAutoDistribution,
  computeBackSlotsFromFront,
} from '../engine/layoutEngine';
import type {
  LayoutDistributionConfig,
  PaperConfig,
  PaperOrientation,
  SlotBox,
} from '../types/printMaster';

interface AutoDistributionModalProps {
  paper: PaperConfig;
  distribution: LayoutDistributionConfig;
  recordsCount: number;
  onApply: (
    nextPaper: PaperConfig,
    nextDistribution: LayoutDistributionConfig,
    frontSlots: SlotBox[],
    backSlots: SlotBox[]
  ) => void;
  onClose: () => void;
}

export const AutoDistributionModal: React.FC<AutoDistributionModalProps> = ({
  paper,
  distribution,
  recordsCount,
  onApply,
  onClose,
}) => {
  const [draftPaper, setDraftPaper] = useState<PaperConfig>({ ...paper });
  const [draftDist, setDraftDist] = useState<LayoutDistributionConfig>({
    ...distribution,
  });

  const preview = useMemo(
    () => calculateAutoDistribution(draftPaper, draftDist, recordsCount),
    [draftPaper, draftDist, recordsCount]
  );

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    const frontSlots = preview.slots;
    const backSlots = computeBackSlotsFromFront(frontSlots, draftPaper);
    onApply(
      draftPaper,
      {
        ...draftDist,
        columns: preview.columns,
        rows: preview.rows,
        unitWidthMm: preview.unitWidthMm,
        unitHeightMm: preview.unitHeightMm,
      },
      frontSlots,
      backSlots
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/75 flex items-center justify-center p-4">
      <form
        onSubmit={handleApply}
        className="bg-[var(--pm-panel)] border border-[var(--pm-border-strong)] rounded-lg max-w-2xl w-full overflow-hidden flex flex-col max-h-[90vh] shadow-xl"
      >
        <div className="px-5 py-4 border-b border-[var(--pm-border)] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Grid className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h3 className="text-base font-bold text-[var(--pm-text-strong)]">DISTRIBUIÇÃO AUTOMÁTICA</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar distribuição automática"
            className="p-1 text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)] rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-xs">
          {/* Mode toggle */}
          <div className="flex items-center justify-between gap-4 bg-[var(--pm-input)] p-3 rounded border border-[var(--pm-border)]">
            <div>
              <p className="font-semibold text-[var(--pm-text-strong)]">Modo de Cálculo</p>
              <p className="text-[var(--pm-text-dim)]">
                Automático calcula quantas unidades cabem na folha respeitando as margens.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-[var(--pm-panel)] rounded border border-[var(--pm-border)]">
              <button
                type="button"
                onClick={() => setDraftDist((d) => ({ ...d, mode: 'auto' }))}
                className={`px-3 py-1.5 rounded font-semibold cursor-pointer ${
                  draftDist.mode === 'auto'
                    ? 'bg-blue-600 text-white'
                    : 'text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)]'
                }`}
              >
                AUTOMÁTICO
              </button>
              <button
                type="button"
                onClick={() => setDraftDist((d) => ({ ...d, mode: 'manual' }))}
                className={`px-3 py-1.5 rounded font-semibold cursor-pointer ${
                  draftDist.mode === 'manual'
                    ? 'bg-blue-600 text-white'
                    : 'text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)]'
                }`}
              >
                MANUAL
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[var(--pm-text-muted)] mb-1">Largura unidade (mm)</label>
              <input
                type="number"
                step="0.5"
                min={10}
                value={draftDist.unitWidthMm}
                onChange={(e) =>
                  setDraftDist((d) => ({
                    ...d,
                    unitWidthMm: Math.max(5, Number(e.target.value) || 10),
                  }))
                }
                className="w-full px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[var(--pm-text-muted)] mb-1">Altura unidade (mm)</label>
              <input
                type="number"
                step="0.5"
                min={10}
                value={draftDist.unitHeightMm}
                onChange={(e) =>
                  setDraftDist((d) => ({
                    ...d,
                    unitHeightMm: Math.max(5, Number(e.target.value) || 10),
                  }))
                }
                className="w-full px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[var(--pm-text-muted)] mb-1">Espaço horizontal (mm)</label>
              <input
                type="number"
                step="0.5"
                min={0}
                value={draftDist.gapXMm}
                onChange={(e) =>
                  setDraftDist((d) => ({
                    ...d,
                    gapXMm: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-full px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[var(--pm-text-muted)] mb-1">Espaço vertical (mm)</label>
              <input
                type="number"
                step="0.5"
                min={0}
                value={draftDist.gapYMm}
                onChange={(e) =>
                  setDraftDist((d) => ({
                    ...d,
                    gapYMm: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-full px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)] tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[var(--pm-text-muted)] mb-1">Colunas</label>
              <input
                type="number"
                min={1}
                disabled={draftDist.mode === 'auto'}
                value={draftDist.mode === 'auto' ? preview.columns : draftDist.columns}
                onChange={(e) =>
                  setDraftDist((d) => ({
                    ...d,
                    columns: Math.max(1, Number(e.target.value) || 1),
                  }))
                }
                className="w-full px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)] tabular-nums disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-[var(--pm-text-muted)] mb-1">Linhas</label>
              <input
                type="number"
                min={1}
                disabled={draftDist.mode === 'auto'}
                value={draftDist.mode === 'auto' ? preview.rows : draftDist.rows}
                onChange={(e) =>
                  setDraftDist((d) => ({
                    ...d,
                    rows: Math.max(1, Number(e.target.value) || 1),
                  }))
                }
                className="w-full px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)] tabular-nums disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-[var(--pm-text-muted)] mb-1">Limite p/ folha (0 = máx)</label>
              <input
                type="number"
                min={0}
                value={draftDist.totalUnitsTarget}
                onChange={(e) =>
                  setDraftDist((d) => ({
                    ...d,
                    totalUnitsTarget: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-full px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[var(--pm-text-muted)] mb-1">Orientação</label>
              <select
                value={draftPaper.orientation}
                onChange={(e) =>
                  setDraftPaper((p) => ({
                    ...p,
                    orientation: e.target.value as PaperOrientation,
                  }))
                }
                className="w-full px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)]"
              >
                <option value="portrait">Retrato</option>
                <option value="landscape">Paisagem</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-3">
            <div>
              <label className="block text-[var(--pm-text-muted)] mb-1">Margem sup. (mm)</label>
              <input
                type="number"
                min={0}
                value={draftPaper.marginTopMm}
                onChange={(e) =>
                  setDraftPaper((p) => ({ ...p, marginTopMm: Number(e.target.value) || 0 }))
                }
                className="w-full px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[var(--pm-text-muted)] mb-1">Margem inf. (mm)</label>
              <input
                type="number"
                min={0}
                value={draftPaper.marginBottomMm}
                onChange={(e) =>
                  setDraftPaper((p) => ({
                    ...p,
                    marginBottomMm: Number(e.target.value) || 0,
                  }))
                }
                className="w-full px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[var(--pm-text-muted)] mb-1">Margem esq. (mm)</label>
              <input
                type="number"
                min={0}
                value={draftPaper.marginLeftMm}
                onChange={(e) =>
                  setDraftPaper((p) => ({ ...p, marginLeftMm: Number(e.target.value) || 0 }))
                }
                className="w-full px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[var(--pm-text-muted)] mb-1">Margem dir. (mm)</label>
              <input
                type="number"
                min={0}
                value={draftPaper.marginRightMm}
                onChange={(e) =>
                  setDraftPaper((p) => ({ ...p, marginRightMm: Number(e.target.value) || 0 }))
                }
                className="w-full px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)] tabular-nums"
              />
            </div>
          </div>

          {/* Calculated Summary */}
          <div className="bg-[var(--pm-input)] border border-[var(--pm-border)] rounded-md p-4 grid grid-cols-2 sm:grid-cols-5 gap-4 tabular-nums">
            <div>
              <p className="text-[var(--pm-text-dim)]">Quantidade por folha</p>
              <p className="text-lg font-bold text-blue-600 dark:text-blue-400">{preview.perSheet}</p>
            </div>
            <div>
              <p className="text-[var(--pm-text-dim)]">Grade (C × L)</p>
              <p className="text-lg font-bold text-[var(--pm-text-strong)]">
                {preview.columns} × {preview.rows}
              </p>
            </div>
            <div>
              <p className="text-[var(--pm-text-dim)]">Dimensão final</p>
              <p className="text-sm font-semibold text-[var(--pm-text-strong)] mt-1">
                {preview.unitWidthMm} × {preview.unitHeightMm} mm
              </p>
            </div>
            <div>
              <p className="text-[var(--pm-text-dim)]">Aproveitamento</p>
              <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
                {preview.utilizationPercent}%
              </p>
            </div>
            <div>
              <p className="text-[var(--pm-text-dim)]">Folhas p/ lista</p>
              <p className="text-lg font-bold text-[var(--pm-text-strong)]">{preview.sheetsRequired}</p>
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--pm-border)] flex items-center justify-end gap-2 bg-[var(--pm-subpanel)]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-xs font-medium text-[var(--pm-text-soft)] rounded cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white rounded cursor-pointer"
          >
            Aplicar Distribuição (Frente e Verso)
          </button>
        </div>
      </form>
    </div>
  );
};
