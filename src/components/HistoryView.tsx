import React, { useMemo, useState } from 'react';
import { Download, History, Search } from 'lucide-react';
import { triggerBrowserDownload } from '../storage/excelService';
import type { HistoryEntry, PrintProject } from '../types/printMaster';

interface HistoryViewProps {
  projects: PrintProject[];
  activeProject: PrintProject | null;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  projects,
  activeProject,
}) => {
  const [scope, setScope] = useState<'project' | 'all'>(
    activeProject ? 'project' : 'all'
  );
  const [search, setSearch] = useState('');

  const entries = useMemo(() => {
    const raw: HistoryEntry[] =
      scope === 'project' && activeProject
        ? activeProject.history
        : projects.flatMap((p) => p.history);

    const q = search.trim().toLowerCase();
    return raw.filter((item) => {
      if (!q) return true;
      return (
        item.projectName.toLowerCase().includes(q) ||
        item.pdfFileName.toLowerCase().includes(q) ||
        item.status.toLowerCase().includes(q) ||
        String(item.batchNumber).includes(q)
      );
    });
  }, [activeProject, projects, scope, search]);

  const handleExportCsv = () => {
    const header =
      'Data;Horario;Projeto;Lote;Registros;Folhas;Paginas;PDF;Categoria;Status;Reimpressao;Ocorrencias\n';
    const lines = entries
      .map(
        (e) =>
          `${e.date};${e.time};"${e.projectName}";${e.batchNumber};"${e.recordNumbers.join(
            ','
          )}";${e.sheetCount};${e.pageCount};"${e.pdfFileName}";${
            e.pdfCategory
          };${e.status};${e.isReprint ? 'Sim' : 'Não'};"${e.occurrences}"`
      )
      .join('\n');
    const bytes = new TextEncoder().encode('\uFEFF' + header + lines);
    triggerBrowserDownload(bytes, 'Comet_Impress_historico.csv', 'text/csv;charset=utf-8');
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--pm-border)] pb-4">
        <div>
          <h2 className="text-xl font-bold text-[var(--pm-text-strong)] flex items-center gap-2">
            <History className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            Histórico de Impressões e PDFs
          </h2>
          <p className="text-sm text-[var(--pm-text-dim)] mt-0.5">
            Registro permanente de lotes, reimpressões e arquivos gerados localmente.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {activeProject && (
            <div className="flex items-center gap-1 p-1 bg-[var(--pm-panel)] border border-[var(--pm-border)] rounded text-xs">
              <button
                type="button"
                onClick={() => setScope('project')}
                className={`px-3 py-1 rounded cursor-pointer ${
                  scope === 'project'
                    ? 'bg-blue-600 text-white'
                    : 'text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)]'
                }`}
              >
                Projeto Atual
              </button>
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`px-3 py-1 rounded cursor-pointer ${
                  scope === 'all'
                    ? 'bg-blue-600 text-white'
                    : 'text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)]'
                }`}
              >
                Todos os Projetos
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={entries.length === 0}
            className="px-3 py-2 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] disabled:opacity-40 border border-[var(--pm-border-strong)] text-xs font-medium text-[var(--pm-text-strong)] rounded inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar Histórico CSV
          </button>
        </div>
      </div>

      <div className="relative max-w-sm">
        <Search className="w-3.5 h-3.5 text-[var(--pm-text-faint)] absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filtrar por projeto, lote ou PDF..."
          aria-label="Filtrar histórico"
          className="w-full pl-8 pr-3 py-2 bg-[var(--pm-panel)] border border-[var(--pm-border)] rounded text-xs text-[var(--pm-text-strong)]"
        />
      </div>

      <div className="bg-[var(--pm-panel)] border border-[var(--pm-border)] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs tabular-nums">
            <thead>
              <tr className="bg-[var(--pm-subpanel)] border-b border-[var(--pm-border)] text-[var(--pm-text-dim)]">
                <th className="p-3">Data / Hora</th>
                <th className="p-3">Projeto</th>
                <th className="p-3">Lote</th>
                <th className="p-3">Registros</th>
                <th className="p-3 text-right">Folhas / Págs.</th>
                <th className="p-3">PDF Gerado</th>
                <th className="p-3">Status</th>
                <th className="p-3">Ocorrências</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--pm-border)]">
              {entries.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-[var(--pm-text-dim)]">
                    Nenhum registro no histórico ainda. Os lotes gerados na Central de Impressão
                    aparecerão aqui automaticamente sem apagar registros anteriores.
                  </td>
                </tr>
              ) : (
                entries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[var(--pm-surface)]/60">
                    <td className="p-3 whitespace-nowrap text-[var(--pm-text-muted)]">
                      {entry.date} · {entry.time}
                    </td>
                    <td className="p-3 text-[var(--pm-text-strong)] font-medium">
                      {entry.projectName}
                    </td>
                    <td className="p-3 font-mono">
                      #{entry.batchNumber}
                      {entry.isReprint ? ' (Reimp.)' : ''}
                    </td>
                    <td className="p-3 font-mono text-[var(--pm-text-muted)] max-w-[160px] truncate">
                      {entry.recordNumbers.map((n) => `#${n}`).join(', ')}
                    </td>
                    <td className="p-3 text-right font-mono">
                      {entry.sheetCount}f / {entry.pageCount}p
                    </td>
                    <td className="p-3 font-mono text-[var(--pm-text-dim)] max-w-[220px] truncate">
                      {entry.pdfFileName}
                    </td>
                    <td className="p-3 font-medium whitespace-nowrap">
                      <span
                        className={
                          entry.status === 'IMPRESSO CONFIRMADO'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : entry.status === 'ERRO'
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-blue-700 dark:text-blue-400'
                        }
                      >
                        {entry.status}
                      </span>
                    </td>
                    <td className="p-3 text-[var(--pm-text-dim)]">{entry.occurrences}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
