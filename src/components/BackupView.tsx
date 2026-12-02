import React, { useState } from 'react';
import {
  ArchiveRestore,
  Copy,
  Download,
  FolderOpen,
  HardDrive,
  Upload,
} from 'lucide-react';
import {
  exportAllProjectsZip,
  exportSingleProjectZip,
} from '../storage/backupService';
import type { PrintProject, WorkspacePreferences } from '../types/printMaster';

interface BackupViewProps {
  projects: PrintProject[];
  activeProject: PrintProject | null;
  preferences: WorkspacePreferences;
  onImportZip: (file: File) => Promise<void>;
  onDuplicateProject: (projectId: string) => Promise<void>;
  onChangeRootFolder: () => Promise<void>;
}

export const BackupView: React.FC<BackupViewProps> = ({
  projects,
  activeProject,
  preferences,
  onImportZip,
  onDuplicateProject,
  onChangeRootFolder,
}) => {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const handleExportSingle = async () => {
    if (!activeProject) return;
    setBusy(true);
    setMessage(null);
    try {
      const fileName = await exportSingleProjectZip(activeProject);
      setMessage(
        `Backup ZIP do projeto "${activeProject.name}" gerado e salvo como ${fileName}.`
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Falha ao gerar backup ZIP.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportAll = async () => {
    if (projects.length === 0) return;
    setBusy(true);
    setMessage(null);
    try {
      const fileName = await exportAllProjectsZip(projects);
      setMessage(
        `Backup completo com ${projects.length} projeto(s) salvo em ${fileName}.`
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Falha ao exportar todos os projetos.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setMessage(null);
    try {
      await onImportZip(file);
      setMessage(`Backup "${file.name}" restaurado com sucesso nos projetos locais.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Erro ao importar arquivo ZIP.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--pm-border)] pb-4">
        <div>
          <h2 className="text-xl font-bold text-[var(--pm-text-strong)] flex items-center gap-2">
            <ArchiveRestore className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            Backup, Portabilidade ZIP e Pasta Local
          </h2>
          <p className="text-sm text-[var(--pm-text-dim)] mt-0.5">
            Exporte projetos completos com artes, modelos, listas, PDFs e histórico para abrir em
            qualquer computador.
          </p>
        </div>

        <button
          type="button"
          onClick={onChangeRootFolder}
          className="px-3.5 py-2 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-xs font-medium text-[var(--pm-text-strong)] rounded inline-flex items-center gap-2 cursor-pointer"
        >
          <FolderOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          Alterar / Reconectar Pasta Principal
        </button>
      </div>

      {message && (
        <div className="p-3.5 bg-blue-50 dark:bg-blue-950/40 border border-blue-300 dark:border-blue-800/70 rounded text-xs text-blue-800 dark:text-blue-200">
          {message}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-[var(--pm-panel)] border border-[var(--pm-border)] rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-bold text-[var(--pm-text-strong)]">Exportar Backups (.ZIP)</h3>
          <p className="text-xs text-[var(--pm-text-dim)] leading-relaxed">
            Cada arquivo ZIP inclui os diretórios completos (Modelo/, Imagens/, Documentos/,
            Listas/, PDFs/, Historico/) com referências relativas preservadas.
          </p>

          <div className="space-y-2.5 pt-2">
            <button
              type="button"
              disabled={busy || !activeProject}
              onClick={handleExportSingle}
              className="w-full px-4 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-semibold rounded inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Exportar Projeto Atual ({activeProject ? activeProject.name : 'Nenhum aberto'})
            </button>

            <button
              type="button"
              disabled={busy || projects.length === 0}
              onClick={handleExportAll}
              className="w-full px-4 py-2.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] disabled:opacity-40 border border-[var(--pm-border-strong)] text-[var(--pm-text-strong)] text-xs font-semibold rounded inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              Backup Completo de Todos os Projetos ({projects.length})
            </button>

            {activeProject && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onDuplicateProject(activeProject.id)}
                className="w-full px-4 py-2.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-soft)] text-xs font-medium rounded inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Copy className="w-4 h-4" />
                Duplicar Projeto Atual Localmente
              </button>
            )}
          </div>
        </div>

        <div className="bg-[var(--pm-panel)] border border-[var(--pm-border)] rounded-lg p-5 space-y-4">
          <h3 className="text-sm font-bold text-[var(--pm-text-strong)]">
            Importar e Restaurar (.ZIP)
          </h3>
          <p className="text-xs text-[var(--pm-text-dim)] leading-relaxed">
            Restaure um projeto individual ou um backup completo exportado de outro computador sem
            sobrescrever projetos existentes.
          </p>

          <label className="w-full px-4 py-6 border-2 border-dashed border-[var(--pm-border-strong)] hover:border-blue-500 rounded-md flex flex-col items-center justify-center gap-2 text-xs text-[var(--pm-text-muted)] cursor-pointer transition-colors bg-[var(--pm-app)]">
            <Upload className="w-6 h-6 text-blue-600 dark:text-blue-400" />
            <span className="font-semibold">Selecionar arquivo .ZIP para restaurar</span>
            <span className="text-[var(--pm-text-faint)]">
              Suporta projeto único ou backup completo
            </span>
            <input
              type="file"
              accept=".zip"
              disabled={busy}
              onChange={handleImportFile}
              className="hidden"
            />
          </label>

          <div className="pt-2 border-t border-[var(--pm-border)] text-xs text-[var(--pm-text-dim)] space-y-1">
            <p className="font-semibold text-[var(--pm-text-soft)] flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              Local de Armazenamento Ativo
            </p>
            <p className="font-mono text-[var(--pm-text-muted)]">{preferences.rootFolderName}</p>
            <p>
              Modo:{' '}
              {preferences.mode === 'fs-access'
                ? 'Gravação Direta em Disco (File System Access API)'
                : 'Armazenamento Local Persistente do Navegador (IndexedDB)'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
