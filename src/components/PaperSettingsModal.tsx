import React, { useState } from 'react';
import { Settings2, X } from 'lucide-react';
import { A4_HEIGHT_MM, A4_WIDTH_MM } from '../engine/layoutEngine';
import type {
  DuplexFlipEdge,
  PaperConfig,
  PaperOrientation,
  PaperPreset,
} from '../types/printMaster';

interface PaperSettingsModalProps {
  paper: PaperConfig;
  onSave: (nextPaper: PaperConfig) => void;
  onClose: () => void;
}

export const PaperSettingsModal: React.FC<PaperSettingsModalProps> = ({
  paper,
  onSave,
  onClose,
}) => {
  const [draft, setDraft] = useState<PaperConfig>({ ...paper });

  const handlePresetChange = (preset: PaperPreset) => {
    if (preset === 'A4') {
      setDraft((d) => ({ ...d, preset, widthMm: A4_WIDTH_MM, heightMm: A4_HEIGHT_MM }));
    } else if (preset === 'A5') {
      setDraft((d) => ({ ...d, preset, widthMm: 148, heightMm: 210 }));
    } else if (preset === 'Carta') {
      setDraft((d) => ({ ...d, preset, widthMm: 215.9, heightMm: 279.4 }));
    } else {
      setDraft((d) => ({ ...d, preset }));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(draft);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-[var(--pm-panel)] border border-[var(--pm-border-strong)] rounded-lg max-w-xl w-full overflow-hidden flex flex-col max-h-[90vh] shadow-2xl"
      >
        <div className="px-5 py-4 border-b border-[var(--pm-border)] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Settings2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h3 className="text-base font-bold text-[var(--pm-text-strong)]">
              Configuração da Folha e Frente/Verso
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar configuração da folha"
            className="p-1 text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)] rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[var(--pm-text-muted)] mb-1">Formato</label>
              <select
                value={draft.preset}
                onChange={(e) => handlePresetChange(e.target.value as PaperPreset)}
                className="w-full px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)]"
              >
                <option value="A4">A4 (210 × 297 mm)</option>
                <option value="A5">A5 (148 × 210 mm)</option>
                <option value="Carta">Carta</option>
                <option value="Personalizado">Personalizado</option>
              </select>
            </div>
            <div>
              <label className="block text-[var(--pm-text-muted)] mb-1">Orientação</label>
              <select
                value={draft.orientation}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, orientation: e.target.value as PaperOrientation }))
                }
                className="w-full px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)]"
              >
                <option value="portrait">Retrato</option>
                <option value="landscape">Paisagem</option>
              </select>
            </div>
            <div>
              <label className="block text-[var(--pm-text-muted)] mb-1">Largura base (mm)</label>
              <input
                type="number"
                step="0.5"
                min={50}
                value={draft.widthMm}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    preset: 'Personalizado',
                    widthMm: Math.max(50, Number(e.target.value) || 210),
                  }))
                }
                className="w-full px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[var(--pm-text-muted)] mb-1">Altura base (mm)</label>
              <input
                type="number"
                step="0.5"
                min={50}
                value={draft.heightMm}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    preset: 'Personalizado',
                    heightMm: Math.max(50, Number(e.target.value) || 297),
                  }))
                }
                className="w-full px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)] tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[var(--pm-text-muted)] mb-1">
                Área não imprimível (mm)
              </label>
              <input
                type="number"
                step="0.5"
                min={0}
                value={draft.nonPrintableMarginMm}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    nonPrintableMarginMm: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-full px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[var(--pm-text-muted)] mb-1">
                Sangria opcional (mm)
              </label>
              <input
                type="number"
                step="0.5"
                min={0}
                value={draft.bleedMm}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, bleedMm: Math.max(0, Number(e.target.value) || 0) }))
                }
                className="w-full px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[var(--pm-text-muted)] mb-1">
                Virada Frente/Verso
              </label>
              <select
                value={draft.duplexFlipEdge}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    duplexFlipEdge: e.target.value as DuplexFlipEdge,
                  }))
                }
                className="w-full px-2.5 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)]"
              >
                <option value="long">Borda Longa</option>
                <option value="short">Borda Curta</option>
              </select>
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-[var(--pm-border)]">
            <label className="flex items-center gap-2.5 text-[var(--pm-text-soft)] cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showRegistrationMarks}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, showRegistrationMarks: e.target.checked }))
                }
                className="accent-blue-600"
              />
              <span>Exibir e imprimir marcas de corte / registro nas unidades</span>
            </label>
            <label className="flex items-center gap-2.5 text-[var(--pm-text-soft)] cursor-pointer">
              <input
                type="checkbox"
                checked={draft.mirrorBackHorizontally}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, mirrorBackHorizontally: e.target.checked }))
                }
                className="accent-blue-600"
              />
              <span>
                Espelhamento horizontal opcional do verso (desligado por padrão para preservar leitura)
              </span>
            </label>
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
            Salvar Configurações da Folha
          </button>
        </div>
      </form>
    </div>
  );
};
