import React, { useState } from 'react';
import { FolderOpen, HardDrive, Upload, RefreshCw, AlertCircle, Sun, Moon } from 'lucide-react';
import {
  isFileSystemAccessSupported,
  reconnectSavedDirectoryPermission,
  selectMainFolderViaFileSystemApi,
  initializeLocalBrowserWorkspace,
  type WorkspaceConnectResult,
} from '../storage/localStorageEngine';

interface FolderSetupScreenProps {
  needsReconnect?: boolean;
  savedFolderName?: string;
  theme?: 'dark' | 'light';
  onToggleTheme?: () => void;
  onConnected: (result: WorkspaceConnectResult) => void;
  onImportZipInstead: (file: File) => Promise<void>;
}

export const FolderSetupScreen: React.FC<FolderSetupScreenProps> = ({
  needsReconnect = false,
  savedFolderName,
  theme = 'dark',
  onToggleTheme,
  onConnected,
  onImportZipInstead,
}) => {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fsSupported = isFileSystemAccessSupported();

  const handleSelectFolder = async () => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const result = await selectMainFolderViaFileSystemApi();
      onConnected(result);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Não foi possível acessar a pasta selecionada.';
      if (msg.toLowerCase().includes('abort')) {
        setErrorMsg('Seleção cancelada pelo usuário. Escolha uma pasta para continuar.');
      } else if (
        msg.toLowerCase().includes('sub frame') ||
        msg.toLowerCase().includes('security') ||
        msg.toLowerCase().includes('not allowed')
      ) {
        setErrorMsg(
          'O navegador bloqueou o seletor nativo de pastas neste contexto incorporado. Utilize o Armazenamento Local Persistente + Exportação/Importação ZIP abaixo.'
        );
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleReconnect = async () => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await reconnectSavedDirectoryPermission();
      if (res.needsPermissionPrompt) {
        setErrorMsg(res.errorMessage ?? 'Permissão pendente para acessar a pasta.');
      } else {
        onConnected(res);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao reconectar pasta.');
    } finally {
      setLoading(false);
    }
  };

  const handleUseLocalStorage = async () => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await initializeLocalBrowserWorkspace(true);
      onConnected(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao inicializar banco local.');
    } finally {
      setLoading(false);
    }
  };

  const handleZipChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await initializeLocalBrowserWorkspace(false);
      await onImportZipInstead(file);
      onConnected(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao importar backup ZIP.');
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  };

  return (
    <div className="min-h-screen bg-[var(--pm-app)] text-[var(--pm-text)] flex flex-col justify-between p-6 md:p-12">
      <header className="max-w-4xl w-full mx-auto flex items-center justify-between border-b border-[var(--pm-border)] pb-5">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--pm-text-strong)]">
            COMET IMPRESS
          </h1>
          <p className="text-xs text-[var(--pm-text-dim)] tracking-wide mt-0.5">
            DIAGRAME. PERSONALIZE. IMPRIMA.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-[var(--pm-text-faint)] font-mono">
            Armazenamento 100% Local
          </span>
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              title={theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
              aria-label={theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
              className="p-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] rounded cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-blue-600" />
              )}
            </button>
          )}
        </div>
      </header>

      <main className="max-w-3xl w-full mx-auto my-auto py-10">
        <div className="bg-[var(--pm-panel)] border border-[var(--pm-border)] rounded-lg p-8">
          <p className="text-xs font-medium text-blue-600 dark:text-blue-400 tracking-wide mb-2">
            Configuração Inicial do Espaço de Trabalho
          </p>
          <h2 className="text-2xl font-bold text-[var(--pm-text-strong)] mb-2">
            {needsReconnect
              ? 'Reconectar pasta principal de projetos'
              : 'Escolha onde deseja salvar seus projetos.'}
          </h2>
          <p className="text-sm text-[var(--pm-text-dim)] leading-relaxed mb-6">
            Todos os projetos, modelos frente e verso, imagens, planilhas e PDFs gerados ficam
            gravados localmente no seu computador dentro da estrutura{' '}
            <span className="font-mono text-[var(--pm-text-soft)]">PRINT_MASTER/</span>, sem uso de
            nuvem ou servidores externos.
          </p>

          {errorMsg && (
            <div
              role="alert"
              className="mb-6 p-3.5 bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-800/70 rounded-md flex items-start gap-3 text-sm text-red-800 dark:text-red-200"
            >
              <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 mb-8">
            {needsReconnect && savedFolderName ? (
              <button
                type="button"
                onClick={handleReconnect}
                disabled={loading}
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold rounded-md inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                RECONECTAR PASTA ({savedFolderName})
              </button>
            ) : null}

            {fsSupported ? (
              <button
                type="button"
                onClick={handleSelectFolder}
                disabled={loading}
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold rounded-md inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FolderOpen className="w-4 h-4" />
                SELECIONAR PASTA PRINCIPAL
              </button>
            ) : null}

            <button
              type="button"
              onClick={handleUseLocalStorage}
              disabled={loading}
              className={`px-4 py-2.5 border text-sm font-medium rounded-md inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                fsSupported
                  ? 'bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border-[var(--pm-border-strong)] text-[var(--pm-text-soft)]'
                  : 'bg-blue-600 hover:bg-blue-700 border-blue-500 text-white'
              }`}
            >
              <HardDrive className="w-4 h-4" />
              {fsSupported
                ? 'Usar Armazenamento Local do Navegador + ZIP'
                : 'Iniciar com Armazenamento Local + Backup ZIP'}
            </button>

            <label className="px-4 py-2.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-soft)] text-sm font-medium rounded-md inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer">
              <Upload className="w-4 h-4" />
              Restaurar Backup (.ZIP)
              <input
                type="file"
                accept=".zip"
                onChange={handleZipChange}
                className="hidden"
              />
            </label>
          </div>

          {!fsSupported && (
            <p className="text-xs text-amber-700 dark:text-amber-300/90 mb-5">
              Seu navegador atual não disponibiliza a File System Access API para gravação direta em
              diretórios. O aplicativo utilizará armazenamento local persistente (IndexedDB) com
              exportação e importação completa em ZIP.
            </p>
          )}

          <div className="border-t border-[var(--pm-border)] pt-5 grid grid-cols-1 md:grid-cols-2 gap-6 text-xs text-[var(--pm-text-dim)]">
            <div>
              <p className="font-semibold text-[var(--pm-text-soft)] mb-2">
                Estrutura criada automaticamente
              </p>
              <pre className="font-mono text-[11px] leading-relaxed text-[var(--pm-text-dim)] bg-[var(--pm-app)] p-3 rounded border border-[var(--pm-border)]">
{`PRINT_MASTER/
├── Projetos/
├── Backup/
└── Configuracoes/
    └── preferencias.json`}
              </pre>
            </div>
            <div>
              <p className="font-semibold text-[var(--pm-text-soft)] mb-2">
                Organização por projeto
              </p>
              <pre className="font-mono text-[11px] leading-relaxed text-[var(--pm-text-dim)] bg-[var(--pm-app)] p-3 rounded border border-[var(--pm-border)]">
{`Projeto_Nome/
├── projeto.json
├── Modelo/ (frente.json, verso.json)
├── Imagens/ · Documentos/ · Listas/
├── PDFs/ (Frente, Verso, Completos, Reimpressao)
└── Historico/`}
              </pre>
            </div>
          </div>
        </div>
      </main>

      <footer className="max-w-4xl w-full mx-auto text-xs text-[var(--pm-text-faint)] flex items-center justify-between pt-4 border-t border-[var(--pm-border)]">
        <span>Comet Impress — Produção Gráfica Local</span>
        <span>Unidades físicas em milímetros e centímetros</span>
      </footer>
    </div>
  );
};
