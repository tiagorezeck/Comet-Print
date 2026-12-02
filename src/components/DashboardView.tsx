import React, { useMemo, useState } from 'react';
import {
  Archive,
  Copy,
  FolderPlus,
  FolderOpen,
  Pencil,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { calculatePrintStats } from '../engine/dataManager';
import { getEffectiveSlotsPerSheet } from '../engine/layoutEngine';
import type { PaperPreset, PrintProject } from '../types/printMaster';
import { createBlankProject } from '../storage/seedProject';

interface DashboardViewProps {
  projects: PrintProject[];
  onOpenProject: (projectId: string) => void;
  onCreateProject: (project: PrintProject) => Promise<void>;
  onRenameProject: (projectId: string, newName: string) => Promise<void>;
  onDuplicateProject: (projectId: string) => Promise<void>;
  onArchiveProject: (projectId: string, archived: boolean) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onImportZip: (file: File) => Promise<void>;
}

const MATERIAL_PRESETS = [
  { label: 'Certificados (A4 Paisagem)', type: 'Certificados', orientation: 'landscape' as const, w: 277, h: 190, cols: 1, rows: 1 },
  { label: 'Credenciais (4 por folha A4)', type: 'Credenciais', orientation: 'portrait' as const, w: 90, h: 130, cols: 2, rows: 2 },
  { label: 'Cartões de Visita (10 por folha A4)', type: 'Cartões', orientation: 'portrait' as const, w: 90, h: 50, cols: 2, rows: 5 },
  { label: 'Convites (2 por folha A4)', type: 'Convites', orientation: 'portrait' as const, w: 190, h: 130, cols: 1, rows: 2 },
  { label: 'Etiquetas (12 por folha A4)', type: 'Etiquetas', orientation: 'portrait' as const, w: 60, h: 65, cols: 3, rows: 4 },
  { label: 'Comunicados / Folders (1 por A4)', type: 'Comunicados', orientation: 'portrait' as const, w: 190, h: 277, cols: 1, rows: 1 },
  { label: 'Personalizado', type: 'Personalizado', orientation: 'portrait' as const, w: 90, h: 130, cols: 2, rows: 2 },
];

export const DashboardView: React.FC<DashboardViewProps> = ({
  projects,
  onOpenProject,
  onCreateProject,
  onRenameProject,
  onDuplicateProject,
  onArchiveProject,
  onDeleteProject,
  onImportZip,
}) => {
  const [filterMode, setFilterMode] = useState<'active' | 'archived' | 'all'>('active');
  const [searchQuery, setSearchQuery] = useState('');
  const [showNewModal, setShowNewModal] = useState(false);
  const [renameTarget, setRenameTarget] = useState<PrintProject | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<PrintProject | null>(null);

  // New project form state
  const [newName, setNewName] = useState('');
  const [selectedPresetIdx, setSelectedPresetIdx] = useState(1);
  const [paperPreset, setPaperPreset] = useState<PaperPreset>('A4');

  const aggregateStats = useMemo(() => {
    let totalRecords = 0;
    let totalPending = 0;
    let totalPrinted = 0;
    for (const p of projects) {
      const s = calculatePrintStats(p.records);
      totalRecords += s.total;
      totalPending += s.pendente;
      totalPrinted += s.impressoConfirmado;
    }
    return {
      totalProjects: projects.length,
      totalRecords,
      totalPending,
      totalPrinted,
    };
  }, [projects]);

  const recentJobs = useMemo(() => {
    return projects
      .flatMap((p) => p.history)
      .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`))
      .slice(0, 6);
  }, [projects]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (filterMode === 'active' && p.archived) return false;
      if (filterMode === 'archived' && !p.archived) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.materialType.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [projects, filterMode, searchQuery]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const preset = MATERIAL_PRESETS[selectedPresetIdx] ?? MATERIAL_PRESETS[0];
    const proj = createBlankProject(newName.trim(), preset.type, {
      orientation: preset.orientation,
      preset: paperPreset,
      unitWidthMm: preset.w,
      unitHeightMm: preset.h,
      columns: preset.cols,
      rows: preset.rows,
      mode: 'auto',
    });
    await onCreateProject(proj);
    setNewName('');
    setShowNewModal(false);
    onOpenProject(proj.id);
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    await onRenameProject(renameTarget.id, renameValue.trim());
    setRenameTarget(null);
    setRenameValue('');
  };

  const handleZipUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await onImportZip(file);
    e.target.value = '';
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Top Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--pm-border)] pb-5">
        <div>
          <h2 className="text-xl font-bold text-[var(--pm-text-strong)]">Painel Inicial</h2>
          <p className="text-sm text-[var(--pm-text-dim)] mt-0.5">
            Gerencie seus projetos gráficos locais, lotes pendentes e histórico de produção.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label className="px-4 py-2 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-soft)] text-sm font-medium rounded-md inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0">
            <Upload className="w-4 h-4" />
            Abrir Projeto (.ZIP)
            <input type="file" accept=".zip" onChange={handleZipUpload} className="hidden" />
          </label>
          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-md inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderPlus className="w-4 h-4" />
            Novo Projeto
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-[var(--pm-panel)] border border-[var(--pm-border)] rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-[var(--pm-border)]">
        <div className="p-5">
          <p className="text-xs text-[var(--pm-text-dim)]">Total de projetos</p>
          <p className="text-2xl font-bold text-[var(--pm-text-strong)] tabular-nums mt-1">
            {aggregateStats.totalProjects}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[var(--pm-text-dim)]">Total de registros</p>
          <p className="text-2xl font-bold text-[var(--pm-text-strong)] tabular-nums mt-1">
            {aggregateStats.totalRecords}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[var(--pm-text-dim)]">Registros pendentes</p>
          <p className="text-2xl font-bold text-amber-700 dark:text-amber-400 tabular-nums mt-1">
            {aggregateStats.totalPending}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[var(--pm-text-dim)]">Materiais impressos</p>
          <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1">
            {aggregateStats.totalPrinted}
          </p>
        </div>
      </div>

      {/* Projects & Quick Access Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 bg-[var(--pm-panel)] border border-[var(--pm-border)] rounded-lg overflow-hidden">
          <div className="p-4 border-b border-[var(--pm-border)] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-[var(--pm-input)] rounded-md border border-[var(--pm-border)]">
              <button
                type="button"
                onClick={() => setFilterMode('active')}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filterMode === 'active'
                    ? 'bg-blue-600 text-white'
                    : 'text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)]'
                }`}
              >
                Ativos
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('archived')}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filterMode === 'archived'
                    ? 'bg-blue-600 text-white'
                    : 'text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)]'
                }`}
              >
                Arquivados
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filterMode === 'all'
                    ? 'bg-blue-600 text-white'
                    : 'text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)]'
                }`}
              >
                Todos
              </button>
            </div>

            <div className="relative flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-[var(--pm-text-faint)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filtrar projetos..."
                aria-label="Filtrar projetos"
                className="w-full pl-8 pr-3 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border)] rounded-md text-xs text-[var(--pm-text-strong)] placeholder-[var(--pm-text-faint)] focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {filteredProjects.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm text-[var(--pm-text-dim)] mb-3">
                Nenhum projeto encontrado neste filtro.
              </p>
              <button
                type="button"
                onClick={() => setShowNewModal(true)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md cursor-pointer"
              >
                Criar Primeiro Projeto
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[var(--pm-border)]">
              {filteredProjects.map((project) => {
                const stats = calculatePrintStats(project.records);
                return (
                  <div
                    key={project.id}
                    className="p-4 hover:bg-[var(--pm-surface)]/70 transition-colors flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenProject(project.id)}
                          className="text-sm font-semibold text-[var(--pm-text-strong)] hover:text-blue-600 dark:hover:text-blue-400 text-left truncate cursor-pointer"
                        >
                          {project.name}
                        </button>
                        {project.archived && (
                          <span className="text-xs text-[var(--pm-text-dim)]">· Arquivado</span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--pm-text-dim)] mt-1 tabular-nums">
                        <span>{project.materialType}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {project.paper.preset}{' '}
                          {project.paper.orientation === 'landscape' ? 'Paisagem' : 'Retrato'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{getEffectiveSlotsPerSheet(project)} un./folha</span>
                        <span aria-hidden="true">·</span>
                        <span>{stats.total} registros</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-700 dark:text-amber-400">{stats.pendente} pendentes</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-700 dark:text-emerald-400">
                          {stats.impressoConfirmado} impressos
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenProject(project.id)}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        Abrir
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenameTarget(project);
                          setRenameValue(project.name);
                        }}
                        title="Renomear projeto"
                        aria-label={`Renomear ${project.name}`}
                        className="p-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-muted)] rounded cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDuplicateProject(project.id)}
                        title="Duplicar projeto"
                        aria-label={`Duplicar ${project.name}`}
                        className="p-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-muted)] rounded cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onArchiveProject(project.id, !project.archived)}
                        title={project.archived ? 'Desarquivar projeto' : 'Arquivar projeto'}
                        aria-label={
                          project.archived
                            ? `Desarquivar ${project.name}`
                            : `Arquivar ${project.name}`
                        }
                        className="p-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-muted)] rounded cursor-pointer"
                      >
                        <Archive className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(project)}
                        title="Excluir projeto"
                        aria-label={`Excluir ${project.name}`}
                        className="p-1.5 bg-[var(--pm-surface)] hover:bg-red-50 dark:hover:bg-red-950/60 border border-[var(--pm-border-strong)] hover:border-red-400 dark:hover:border-red-700 text-red-600 dark:text-red-400 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Jobs Column */}
        <div className="bg-[var(--pm-panel)] border border-[var(--pm-border)] rounded-lg overflow-hidden">
          <div className="p-4 border-b border-[var(--pm-border)]">
            <h3 className="text-sm font-semibold text-[var(--pm-text-strong)]">Últimos trabalhos realizados</h3>
          </div>
          {recentJobs.length === 0 ? (
            <div className="p-6 text-xs text-[var(--pm-text-dim)]">
              Nenhum lote de impressão ou PDF registrado ainda. Abra um projeto e gere o primeiro
              lote pela Central de Impressão.
            </div>
          ) : (
            <div className="divide-y divide-[var(--pm-border)]">
              {recentJobs.map((job) => (
                <div key={job.id} className="p-3.5 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[var(--pm-text-strong)] truncate">{job.projectName}</span>
                    <span className="text-[var(--pm-text-dim)] font-mono tabular-nums shrink-0">
                      Lote #{job.batchNumber}
                    </span>
                  </div>
                  <div className="text-[var(--pm-text-dim)] flex items-center gap-2 tabular-nums">
                    <span>{job.date}</span>
                    <span>·</span>
                    <span>{job.time}</span>
                    <span>·</span>
                    <span>{job.sheetCount} folhas</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-mono text-[var(--pm-text-muted)] truncate max-w-[180px]">
                      {job.pdfFileName}
                    </span>
                    <span
                      className={
                        job.status === 'IMPRESSO CONFIRMADO'
                          ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                          : job.status === 'ERRO'
                          ? 'text-red-700 dark:text-red-400 font-medium'
                          : 'text-blue-700 dark:text-blue-400 font-medium'
                      }
                    >
                      {job.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Modal: New Project */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateSubmit}
            className="bg-[var(--pm-panel)] border border-[var(--pm-border-strong)] rounded-lg max-w-lg w-full p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-lg font-bold text-[var(--pm-text-strong)]">Novo Projeto de Impressão</h3>

            <div>
              <label
                htmlFor="new-project-name"
                className="block text-xs font-medium text-[var(--pm-text-muted)] mb-1.5"
              >
                Nome do projeto
              </label>
              <input
                id="new-project-name"
                type="text"
                required
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ex.: Certificados Curso Técnico 2026"
                className="w-full px-3 py-2 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded-md text-sm text-[var(--pm-text-strong)] focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label
                htmlFor="new-project-preset"
                className="block text-xs font-medium text-[var(--pm-text-muted)] mb-1.5"
              >
                Tipo de material e distribuição inicial
              </label>
              <select
                id="new-project-preset"
                value={selectedPresetIdx}
                onChange={(e) => setSelectedPresetIdx(Number(e.target.value))}
                className="w-full px-3 py-2 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded-md text-sm text-[var(--pm-text-strong)] focus:outline-none focus:border-blue-500"
              >
                {MATERIAL_PRESETS.map((preset, idx) => (
                  <option key={preset.label} value={idx}>
                    {preset.label} ({preset.w} × {preset.h} mm)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="new-project-paper"
                className="block text-xs font-medium text-[var(--pm-text-muted)] mb-1.5"
              >
                Formato da folha
              </label>
              <select
                id="new-project-paper"
                value={paperPreset}
                onChange={(e) => setPaperPreset(e.target.value as PaperPreset)}
                className="w-full px-3 py-2 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded-md text-sm text-[var(--pm-text-strong)] focus:outline-none focus:border-blue-500"
              >
                <option value="A4">A4 (210 × 297 mm)</option>
                <option value="A5">A5 (148 × 210 mm)</option>
                <option value="Carta">Carta (215,9 × 279,4 mm)</option>
                <option value="Personalizado">Personalizado</option>
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--pm-border)]">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="px-4 py-2 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-sm text-[var(--pm-text-soft)] rounded-md cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-sm font-semibold text-white rounded-md cursor-pointer"
              >
                Criar e Abrir Editor
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Rename Project */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleRenameSubmit}
            className="bg-[var(--pm-panel)] border border-[var(--pm-border-strong)] rounded-lg max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-[var(--pm-text-strong)]">Renomear Projeto</h3>
            <div>
              <label
                htmlFor="rename-project-input"
                className="block text-xs font-medium text-[var(--pm-text-muted)] mb-1.5"
              >
                Novo nome
              </label>
              <input
                id="rename-project-input"
                type="text"
                required
                autoFocus
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                className="w-full px-3 py-2 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded-md text-sm text-[var(--pm-text-strong)] focus:outline-none focus:border-blue-500"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="px-4 py-2 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-sm text-[var(--pm-text-soft)] rounded-md cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-sm font-semibold text-white rounded-md cursor-pointer"
              >
                Salvar Nome
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Delete Confirmation */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 dark:bg-black/70 flex items-center justify-center p-4">
          <div className="bg-[var(--pm-panel)] border border-red-400 dark:border-red-800/70 rounded-lg max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-[var(--pm-text-strong)]">Confirmar Exclusão</h3>
            <p className="text-sm text-[var(--pm-text-muted)]">
              Deseja excluir permanentemente o projeto{' '}
              <span className="font-semibold text-[var(--pm-text-strong)]">{deleteTarget.name}</span> e seus arquivos
              locais? Esta ação não pode ser desfeita.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-sm text-[var(--pm-text-soft)] rounded-md cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onDeleteProject(deleteTarget.id);
                  setDeleteTarget(null);
                }}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-sm font-semibold text-white rounded-md cursor-pointer"
              >
                Excluir Projeto
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
