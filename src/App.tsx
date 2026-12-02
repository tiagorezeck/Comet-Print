import React, { useCallback, useEffect, useState } from 'react';
import {
  ArchiveRestore,
  Database,
  History,
  LayoutDashboard,
  Maximize2,
  Minimize2,
  Moon,
  PenTool,
  Printer,
  Sun,
} from 'lucide-react';
import {
  deleteProject,
  getDefaultPreferences,
  hydrateProjectAssetUrls,
  initializeLocalBrowserWorkspace,
  loadAllProjects,
  loadSavedWorkspaceState,
  saveProject,
  saveWorkspacePreferences,
  selectMainFolderViaFileSystemApi,
  type WorkspaceConnectResult,
} from './storage/localStorageEngine';
import { importProjectsFromZip } from './storage/backupService';
import { sanitizeFolderName } from './storage/seedProject';
import type {
  AppSection,
  PrintProject,
  WorkspacePreferences,
} from './types/printMaster';
import { FolderSetupScreen } from './components/FolderSetupScreen';
import { DashboardView } from './components/DashboardView';
import { PrintEditorView } from './components/PrintEditorView';
import { DataListView } from './components/DataListView';
import { PrintCentralView } from './components/PrintCentralView';
import { HistoryView } from './components/HistoryView';
import { BackupView } from './components/BackupView';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [workspaceConnected, setWorkspaceConnected] = useState(false);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [preferences, setPreferences] = useState<WorkspacePreferences>(() =>
    getDefaultPreferences()
  );
  const [projects, setProjects] = useState<PrintProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [section, setSection] = useState<AppSection>('dashboard');
  const [selectedRecordIds, setSelectedRecordIds] = useState<string[]>([]);
  const [isExpanded, setIsExpanded] = useState(false);
  const [autoOpenSystemPrint, setAutoOpenSystemPrint] = useState(false);
  const [toastError, setToastError] = useState<string | null>(null);

  const activeTheme = preferences.theme ?? 'dark';

  useEffect(() => {
    document.documentElement.dataset.theme = activeTheme;
    document.documentElement.style.colorScheme = activeTheme;
  }, [activeTheme]);

  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setIsExpanded(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const refreshProjects = useCallback(async (preferredId?: string) => {
    const loaded = await loadAllProjects();
    const hydrated = await Promise.all(
      loaded.map((p) => hydrateProjectAssetUrls(p))
    );
    setProjects(hydrated);
    if (preferredId) {
      setActiveProjectId(preferredId);
    } else if (hydrated.length > 0) {
      setActiveProjectId((cur) =>
        cur && hydrated.some((p) => p.id === cur) ? cur : hydrated[0].id
      );
    } else {
      setActiveProjectId(null);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const autostart = params.get('autostart') === '1';

        const saved = await loadSavedWorkspaceState();
        if (!mounted) return;

        if (saved && !saved.needsPermissionPrompt) {
          setPreferences(saved.preferences);
          setWorkspaceConnected(true);
          await refreshProjects();
        } else if (saved && saved.needsPermissionPrompt && !autostart) {
          setPreferences(saved.preferences);
          setNeedsReconnect(true);
          setWorkspaceConnected(false);
        } else if (autostart) {
          const res = await initializeLocalBrowserWorkspace(true);
          if (!mounted) return;
          setPreferences(res.preferences);
          setWorkspaceConnected(true);
          await refreshProjects();
        }
      } catch (err) {
        if (mounted) {
          setToastError(
            err instanceof Error ? err.message : 'Erro ao inicializar armazenamento local.'
          );
        }
      } finally {
        if (mounted) setBooting(false);
      }
    })();

    return () => {
      mounted = false;
    };
  }, [refreshProjects]);

  const handleWorkspaceConnected = async (res: WorkspaceConnectResult) => {
    setPreferences(res.preferences);
    setNeedsReconnect(false);
    setWorkspaceConnected(true);
    await refreshProjects();
  };

  const activeProject =
    projects.find((p) => p.id === activeProjectId) ?? null;

  const handleSaveProject = async (next: PrintProject) => {
    const saved = await saveProject(next);
    const hydrated = await hydrateProjectAssetUrls(saved);
    setProjects((prev) =>
      prev.map((p) => (p.id === hydrated.id ? hydrated : p))
    );
  };

  const handleCreateProject = async (newProj: PrintProject) => {
    const saved = await saveProject(newProj);
    setProjects((prev) => [saved, ...prev]);
    setActiveProjectId(saved.id);
    setSelectedRecordIds([]);
  };

  const handleRenameProject = async (projectId: string, newName: string) => {
    const target = projects.find((p) => p.id === projectId);
    if (!target) return;
    await handleSaveProject({ ...target, name: newName });
  };

  const handleDuplicateProject = async (projectId: string) => {
    const target = projects.find((p) => p.id === projectId);
    if (!target) return;
    const now = new Date().toISOString();
    const dupName = `${target.name} (Cópia)`;
    const dup: PrintProject = {
      ...target,
      id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: dupName,
      folderName: `${sanitizeFolderName(dupName)}_${Date.now().toString().slice(-4)}`,
      createdAt: now,
      updatedAt: now,
    };
    const saved = await saveProject(dup);
    setProjects((prev) => [saved, ...prev]);
    setActiveProjectId(saved.id);
  };

  const handleArchiveProject = async (projectId: string, archived: boolean) => {
    const target = projects.find((p) => p.id === projectId);
    if (!target) return;
    await handleSaveProject({ ...target, archived });
  };

  const handleDeleteProject = async (projectId: string) => {
    const target = projects.find((p) => p.id === projectId);
    if (!target) return;
    await deleteProject(target);
    const remaining = projects.filter((p) => p.id !== projectId);
    setProjects(remaining);
    if (activeProjectId === projectId) {
      setActiveProjectId(remaining[0]?.id ?? null);
      setSection('dashboard');
    }
  };

  const handleImportZip = async (file: File) => {
    const imported = await importProjectsFromZip(file, projects);
    await refreshProjects(imported[0]?.id);
  };

  const handleUpdatePreferences = async (next: WorkspacePreferences) => {
    setPreferences(next);
    await saveWorkspacePreferences(next);
  };

  const handleChangeRootFolder = async () => {
    try {
      const res = await selectMainFolderViaFileSystemApi();
      setPreferences(res.preferences);
      await refreshProjects();
    } catch (err) {
      setToastError(
        err instanceof Error
          ? err.message
          : 'Não foi possível selecionar nova pasta principal.'
      );
    }
  };

  const handleToggleTheme = async () => {
    const nextTheme = activeTheme === 'dark' ? 'light' : 'dark';
    await handleUpdatePreferences({ ...preferences, theme: nextTheme });
  };

  const handleToggleExpandScreen = async () => {
    const next = !isExpanded;
    setIsExpanded(next);
    try {
      if (next && document.fullscreenEnabled && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else if (!next && document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen permission rejections in embedded contexts; expanded workspace mode still applies
    }
  };

  if (booting) {
    return (
      <div className="min-h-screen bg-[var(--pm-app)] text-[var(--pm-text-dim)] flex items-center justify-center text-sm">
        Carregando espaço de trabalho local Comet Impress...
      </div>
    );
  }

  if (!workspaceConnected) {
    return (
      <FolderSetupScreen
        needsReconnect={needsReconnect}
        savedFolderName={preferences.rootFolderName}
        theme={activeTheme}
        onToggleTheme={handleToggleTheme}
        onConnected={handleWorkspaceConnected}
        onImportZipInstead={handleImportZip}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[var(--pm-app)] text-[var(--pm-text)] flex flex-col">
      {/* Clean 3-Zone Top Bar */}
      <header className="h-[52px] bg-[var(--pm-panel)] border-b border-[var(--pm-border)] px-4 flex items-center justify-between gap-4 shrink-0">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => setSection('dashboard')}
          className="text-base font-bold tracking-tight text-[var(--pm-text-strong)] whitespace-nowrap shrink-0 cursor-pointer"
        >
          COMET IMPRESS
        </button>

        {/* Zone 2: Primary Navigation Links */}
        <nav
          aria-label="Navegação principal"
          className="flex items-center gap-1 sm:gap-3 overflow-x-auto text-xs font-medium"
        >
          <button
            type="button"
            onClick={() => setSection('dashboard')}
            className={`px-2.5 py-1.5 rounded inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              section === 'dashboard'
                ? 'text-[var(--pm-text-strong)] bg-[var(--pm-hover)]'
                : 'text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)]'
            }`}
          >
            <LayoutDashboard className="w-3.5 h-3.5" />
            Painel
          </button>

          <button
            type="button"
            disabled={!activeProject}
            onClick={() => setSection('editor')}
            className={`px-2.5 py-1.5 rounded inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-40 ${
              section === 'editor'
                ? 'text-[var(--pm-text-strong)] bg-[var(--pm-hover)]'
                : 'text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)]'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            Editor
          </button>

          <button
            type="button"
            disabled={!activeProject}
            onClick={() => setSection('data')}
            className={`px-2.5 py-1.5 rounded inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-40 ${
              section === 'data'
                ? 'text-[var(--pm-text-strong)] bg-[var(--pm-hover)]'
                : 'text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)]'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            Lista de Dados
          </button>

          <button
            type="button"
            disabled={!activeProject}
            onClick={() => setSection('print-central')}
            className={`px-2.5 py-1.5 rounded inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-40 ${
              section === 'print-central'
                ? 'text-[var(--pm-text-strong)] bg-[var(--pm-hover)]'
                : 'text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)]'
            }`}
          >
            <Printer className="w-3.5 h-3.5" />
            Central de Impressão
          </button>

          <button
            type="button"
            onClick={() => setSection('history')}
            className={`px-2.5 py-1.5 rounded inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              section === 'history'
                ? 'text-[var(--pm-text-strong)] bg-[var(--pm-hover)]'
                : 'text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)]'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Histórico
          </button>

          <button
            type="button"
            onClick={() => setSection('backup')}
            className={`px-2.5 py-1.5 rounded inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              section === 'backup'
                ? 'text-[var(--pm-text-strong)] bg-[var(--pm-hover)]'
                : 'text-[var(--pm-text-dim)] hover:text-[var(--pm-text-strong)]'
            }`}
          >
            <ArchiveRestore className="w-3.5 h-3.5" />
            Backup
          </button>
        </nav>

        {/* Zone 3: Theme Toggle, Expand/Collapse Screen & Active Project Selector */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleToggleTheme}
            title={activeTheme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
            aria-label={activeTheme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
            className="p-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-soft)] rounded cursor-pointer transition-colors"
          >
            {activeTheme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-blue-600" />
            )}
          </button>

          <button
            type="button"
            onClick={handleToggleExpandScreen}
            title={isExpanded ? 'Recolher tela' : 'Expandir tela'}
            aria-label={isExpanded ? 'Recolher tela' : 'Expandir tela'}
            className={`p-1.5 border rounded cursor-pointer transition-colors ${
              isExpanded
                ? 'bg-blue-600 border-blue-600 text-white'
                : 'bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border-[var(--pm-border-strong)] text-[var(--pm-text-soft)]'
            }`}
          >
            {isExpanded ? (
              <Minimize2 className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
          </button>

          {projects.length > 0 && (
            <select
              aria-label="Projeto ativo"
              value={activeProjectId ?? ''}
              onChange={(e) => {
                setActiveProjectId(e.target.value);
                setSelectedRecordIds([]);
              }}
              className="max-w-[200px] px-2.5 py-1 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-xs text-[var(--pm-text-strong)] truncate"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </header>

      {toastError && (
        <div className="bg-red-50 dark:bg-red-950/70 border-b border-red-300 dark:border-red-800 px-4 py-2 text-xs text-red-800 dark:text-red-200 flex items-center justify-between">
          <span>{toastError}</span>
          <button
            type="button"
            onClick={() => setToastError(null)}
            className="underline cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <div className={`flex-1 min-h-0 ${isExpanded ? 'w-full' : ''}`}>
        {section === 'dashboard' && (
          <DashboardView
            projects={projects}
            onOpenProject={(id) => {
              setActiveProjectId(id);
              setSelectedRecordIds([]);
              setSection('editor');
            }}
            onCreateProject={handleCreateProject}
            onRenameProject={handleRenameProject}
            onDuplicateProject={handleDuplicateProject}
            onArchiveProject={handleArchiveProject}
            onDeleteProject={handleDeleteProject}
            onImportZip={handleImportZip}
          />
        )}

        {section === 'editor' && activeProject && (
          <PrintEditorView
            project={activeProject}
            preferences={preferences}
            isExpanded={isExpanded}
            onUpdatePreferences={handleUpdatePreferences}
            onSaveProject={handleSaveProject}
            onGoToDataList={() => setSection('data')}
            onGoToPrintCentral={() => setSection('print-central')}
            onOpenSystemPrint={() => {
              setAutoOpenSystemPrint(true);
              setSection('print-central');
            }}
          />
        )}

        {section === 'data' && activeProject && (
          <DataListView
            project={activeProject}
            selectedRecordIds={selectedRecordIds}
            onChangeSelectedRecordIds={setSelectedRecordIds}
            onSaveProject={handleSaveProject}
            onGoToEditor={() => setSection('editor')}
            onGoToPrintCentral={() => setSection('print-central')}
          />
        )}

        {section === 'print-central' && activeProject && (
          <PrintCentralView
            project={activeProject}
            selectedRecordIds={selectedRecordIds}
            onChangeSelectedRecordIds={setSelectedRecordIds}
            onSaveProject={handleSaveProject}
            autoOpenSystemPrint={autoOpenSystemPrint}
            onConsumeAutoOpenSystemPrint={() => setAutoOpenSystemPrint(false)}
          />
        )}

        {section === 'history' && (
          <HistoryView projects={projects} activeProject={activeProject} />
        )}

        {section === 'backup' && (
          <BackupView
            projects={projects}
            activeProject={activeProject}
            preferences={preferences}
            onImportZip={handleImportZip}
            onDuplicateProject={handleDuplicateProject}
            onChangeRootFolder={handleChangeRootFolder}
          />
        )}
      </div>
    </div>
  );
}
