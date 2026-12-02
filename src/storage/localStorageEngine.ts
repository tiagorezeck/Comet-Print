import type {
  PrintProject,
  StorageBackendMode,
  WorkspacePreferences,
} from '../types/printMaster';
import { createSeedDemoProject } from './seedProject';

const DB_NAME = 'print_master_local_db';
const DB_VERSION = 1;
const STORE_META = 'meta';
const STORE_PROJECTS = 'projects';
const STORE_FILES = 'files';

const ROOT_HANDLE_KEY = 'root_directory_handle';
const PREFS_KEY = 'workspace_preferences';
const PRINT_MASTER_ROOT = 'PRINT_MASTER';

// Minimal TypeScript declarations for File System Access API
interface FsPermissionDescriptor {
  mode?: 'read' | 'readwrite';
}

interface FsWritable {
  write(data: BufferSource | Blob | string): Promise<void>;
  close(): Promise<void>;
}

interface FsFileHandle {
  kind: 'file';
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<FsWritable>;
}

export interface FsDirectoryHandle {
  kind: 'directory';
  name: string;
  getDirectoryHandle(
    name: string,
    options?: { create?: boolean }
  ): Promise<FsDirectoryHandle>;
  getFileHandle(
    name: string,
    options?: { create?: boolean }
  ): Promise<FsFileHandle>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
  values(): AsyncIterableIterator<FsDirectoryHandle | FsFileHandle>;
  queryPermission(desc?: FsPermissionDescriptor): Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission(desc?: FsPermissionDescriptor): Promise<'granted' | 'denied' | 'prompt'>;
}

declare global {
  interface Window {
    showDirectoryPicker?: (options?: {
      id?: string;
      mode?: 'read' | 'readwrite';
    }) => Promise<FsDirectoryHandle>;
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META);
      }
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet<T>(storeName: string, key: string, value: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    if (storeName === STORE_PROJECTS) {
      store.put(value);
    } else {
      store.put(value, key);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    store.delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbGetAllProjects(): Promise<PrintProject[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const store = tx.objectStore(STORE_PROJECTS);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as PrintProject[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

export function isFileSystemAccessSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

export function getDefaultPreferences(
  mode: StorageBackendMode = 'indexeddb-local',
  rootFolderName = PRINT_MASTER_ROOT
): WorkspacePreferences {
  return {
    mode,
    rootFolderName,
    unitDisplay: 'mm',
    showGrid: true,
    gridSizeMm: 5,
    showRulers: true,
    showGuides: true,
    snapToGrid: true,
    defaultBatchSize: 4,
    theme: 'dark',
  };
}

let activeRootHandle: FsDirectoryHandle | null = null;

async function ensureDirectoryPath(
  base: FsDirectoryHandle,
  segments: string[]
): Promise<FsDirectoryHandle> {
  let current = base;
  for (const seg of segments) {
    if (!seg) continue;
    current = await current.getDirectoryHandle(seg, { create: true });
  }
  return current;
}

async function writeFileToFsHandle(
  root: FsDirectoryHandle,
  pathSegments: string[],
  fileName: string,
  content: Blob | Uint8Array | string
): Promise<void> {
  const dir = await ensureDirectoryPath(root, pathSegments);
  const fileHandle = await dir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  if (content instanceof Uint8Array) {
    const copy = new Uint8Array(content.byteLength);
    copy.set(content);
    await writable.write(copy.buffer);
  } else {
    await writable.write(content);
  }
  await writable.close();
}

async function ensurePrintMasterRootStructure(
  pickedHandle: FsDirectoryHandle,
  prefs: WorkspacePreferences
): Promise<FsDirectoryHandle> {
  const pmRoot = await pickedHandle.getDirectoryHandle(PRINT_MASTER_ROOT, {
    create: true,
  });
  await pmRoot.getDirectoryHandle('Projetos', { create: true });
  await pmRoot.getDirectoryHandle('Backup', { create: true });
  await pmRoot.getDirectoryHandle('Configuracoes', { create: true });

  await writeFileToFsHandle(
    pmRoot,
    ['Configuracoes'],
    'preferencias.json',
    JSON.stringify(prefs, null, 2)
  );
  return pmRoot;
}

export async function ensureProjectFolderTreeOnDisk(
  pmRoot: FsDirectoryHandle,
  folderName: string
): Promise<void> {
  const base = ['Projetos', folderName];
  await ensureDirectoryPath(pmRoot, [...base, 'Modelo']);
  await ensureDirectoryPath(pmRoot, [...base, 'Imagens']);
  await ensureDirectoryPath(pmRoot, [...base, 'Documentos']);
  await ensureDirectoryPath(pmRoot, [...base, 'Listas']);
  await ensureDirectoryPath(pmRoot, [...base, 'PDFs', 'Frente']);
  await ensureDirectoryPath(pmRoot, [...base, 'PDFs', 'Verso']);
  await ensureDirectoryPath(pmRoot, [...base, 'PDFs', 'Completos']);
  await ensureDirectoryPath(pmRoot, [...base, 'PDFs', 'Reimpressao']);
  await ensureDirectoryPath(pmRoot, [...base, 'Historico']);
}

export interface WorkspaceConnectResult {
  mode: StorageBackendMode;
  preferences: WorkspacePreferences;
  needsPermissionPrompt: boolean;
  errorMessage?: string;
}

export async function loadSavedWorkspaceState(): Promise<WorkspaceConnectResult | null> {
  const prefs = await idbGet<WorkspacePreferences>(STORE_META, PREFS_KEY);
  const savedHandle = await idbGet<FsDirectoryHandle>(STORE_META, ROOT_HANDLE_KEY);

  if (!prefs) return null;

  if (prefs.mode === 'fs-access' && savedHandle) {
    try {
      const perm = await savedHandle.queryPermission({ mode: 'readwrite' });
      if (perm === 'granted') {
        activeRootHandle = await ensurePrintMasterRootStructure(savedHandle, prefs);
        return {
          mode: 'fs-access',
          preferences: prefs,
          needsPermissionPrompt: false,
        };
      }
      return {
        mode: 'fs-access',
        preferences: prefs,
        needsPermissionPrompt: true,
      };
    } catch {
      return {
        mode: 'fs-access',
        preferences: prefs,
        needsPermissionPrompt: true,
      };
    }
  }

  return {
    mode: prefs.mode,
    preferences: prefs,
    needsPermissionPrompt: false,
  };
}

export async function reconnectSavedDirectoryPermission(): Promise<WorkspaceConnectResult> {
  const savedHandle = await idbGet<FsDirectoryHandle>(STORE_META, ROOT_HANDLE_KEY);
  const prefs =
    (await idbGet<WorkspacePreferences>(STORE_META, PREFS_KEY)) ??
    getDefaultPreferences('fs-access');

  if (!savedHandle) {
    return {
      mode: 'indexeddb-local',
      preferences: { ...prefs, mode: 'indexeddb-local' },
      needsPermissionPrompt: false,
      errorMessage: 'Nenhuma pasta anterior encontrada. Selecione a pasta principal novamente.',
    };
  }

  const perm = await savedHandle.requestPermission({ mode: 'readwrite' });
  if (perm !== 'granted') {
    return {
      mode: 'fs-access',
      preferences: prefs,
      needsPermissionPrompt: true,
      errorMessage: 'Permissão de leitura/gravação na pasta não concedida pelo usuário.',
    };
  }

  activeRootHandle = await ensurePrintMasterRootStructure(savedHandle, prefs);
  return {
    mode: 'fs-access',
    preferences: prefs,
    needsPermissionPrompt: false,
  };
}

export async function selectMainFolderViaFileSystemApi(): Promise<WorkspaceConnectResult> {
  if (!isFileSystemAccessSupported() || !window.showDirectoryPicker) {
    throw new Error(
      'Este navegador não oferece suporte à File System Access API (showDirectoryPicker).'
    );
  }

  const pickedHandle = await window.showDirectoryPicker({
    id: 'print-master-workspace',
    mode: 'readwrite',
  });

  const prefs = getDefaultPreferences('fs-access', `${pickedHandle.name}/${PRINT_MASTER_ROOT}`);
  const pmRoot = await ensurePrintMasterRootStructure(pickedHandle, prefs);
  activeRootHandle = pmRoot;

  await idbSet(STORE_META, ROOT_HANDLE_KEY, pickedHandle);
  await idbSet(STORE_META, PREFS_KEY, prefs);

  // Sync any existing projects in DB onto disk
  const existingProjects = await loadAllProjects();
  if (existingProjects.length === 0) {
    const seed = createSeedDemoProject();
    await saveProject(seed);
  } else {
    for (const proj of existingProjects) {
      await writeProjectJsonFilesToDisk(pmRoot, proj);
    }
  }

  return {
    mode: 'fs-access',
    preferences: prefs,
    needsPermissionPrompt: false,
  };
}

export async function initializeLocalBrowserWorkspace(
  seedDemo = true
): Promise<WorkspaceConnectResult> {
  const prefs = getDefaultPreferences('indexeddb-local', 'Armazenamento Local (IndexedDB)');
  await idbSet(STORE_META, PREFS_KEY, prefs);
  await idbSet(
    STORE_FILES,
    `${PRINT_MASTER_ROOT}/Configuracoes/preferencias.json`,
    new Blob([JSON.stringify(prefs, null, 2)], { type: 'application/json' })
  );

  const existing = await idbGetAllProjects();
  if (existing.length === 0 && seedDemo) {
    const seed = createSeedDemoProject();
    await saveProject(seed);
  }

  return {
    mode: 'indexeddb-local',
    preferences: prefs,
    needsPermissionPrompt: false,
  };
}

export async function saveWorkspacePreferences(
  prefs: WorkspacePreferences
): Promise<void> {
  await idbSet(STORE_META, PREFS_KEY, prefs);
  const json = JSON.stringify(prefs, null, 2);
  await idbSet(
    STORE_FILES,
    `${PRINT_MASTER_ROOT}/Configuracoes/preferencias.json`,
    new Blob([json], { type: 'application/json' })
  );
  if (activeRootHandle) {
    await writeFileToFsHandle(activeRootHandle, ['Configuracoes'], 'preferencias.json', json);
  }
}

async function writeProjectJsonFilesToDisk(
  pmRoot: FsDirectoryHandle,
  project: PrintProject
): Promise<void> {
  await ensureProjectFolderTreeOnDisk(pmRoot, project.folderName);

  // Strip transient runtime previewUrls before writing JSON to disk
  const cleanProject: PrintProject = {
    ...project,
    assets: project.assets.map((a) => ({ ...a, previewUrl: undefined })),
  };

  await writeFileToFsHandle(
    pmRoot,
    ['Projetos', project.folderName],
    'projeto.json',
    JSON.stringify(cleanProject, null, 2)
  );

  await writeFileToFsHandle(
    pmRoot,
    ['Projetos', project.folderName, 'Modelo'],
    'frente.json',
    JSON.stringify(project.front, null, 2)
  );

  await writeFileToFsHandle(
    pmRoot,
    ['Projetos', project.folderName, 'Modelo'],
    'verso.json',
    JSON.stringify(project.back, null, 2)
  );

  await writeFileToFsHandle(
    pmRoot,
    ['Projetos', project.folderName, 'Historico'],
    'historico.json',
    JSON.stringify(project.history, null, 2)
  );
}

/**
 * Persists project cleanly to both IndexedDB and local disk folder (when active),
 * resolving only after disk writable.close() completes.
 */
export async function saveProject(project: PrintProject): Promise<PrintProject> {
  const updated: PrintProject = {
    ...project,
    updatedAt: new Date().toISOString(),
  };

  // Strip transient object URLs from persisted DB record
  const persistable: PrintProject = {
    ...updated,
    assets: updated.assets.map((a) => ({ ...a, previewUrl: undefined })),
  };

  await idbSet(STORE_PROJECTS, persistable.id, persistable);

  if (activeRootHandle) {
    await writeProjectJsonFilesToDisk(activeRootHandle, persistable);
  }

  // Also mirror JSON files inside virtual file store for consistent ZIP export
  const basePath = `${PRINT_MASTER_ROOT}/Projetos/${persistable.folderName}`;
  await idbSet(
    STORE_FILES,
    `${basePath}/projeto.json`,
    new Blob([JSON.stringify(persistable, null, 2)], { type: 'application/json' })
  );
  await idbSet(
    STORE_FILES,
    `${basePath}/Modelo/frente.json`,
    new Blob([JSON.stringify(persistable.front, null, 2)], { type: 'application/json' })
  );
  await idbSet(
    STORE_FILES,
    `${basePath}/Modelo/verso.json`,
    new Blob([JSON.stringify(persistable.back, null, 2)], { type: 'application/json' })
  );
  await idbSet(
    STORE_FILES,
    `${basePath}/Historico/historico.json`,
    new Blob([JSON.stringify(persistable.history, null, 2)], { type: 'application/json' })
  );

  return updated;
}

export async function saveProjectBinaryFile(
  folderName: string,
  relativePath: string,
  data: Blob | Uint8Array,
  mimeType = 'application/octet-stream'
): Promise<void> {
  const blob =
    data instanceof Blob
      ? data
      : new Blob([new Uint8Array(data)], { type: mimeType });

  const fileKey = `${PRINT_MASTER_ROOT}/Projetos/${folderName}/${relativePath}`;
  await idbSet(STORE_FILES, fileKey, blob);

  if (activeRootHandle) {
    const parts = relativePath.split('/').filter(Boolean);
    const fileName = parts.pop();
    if (fileName) {
      await ensureProjectFolderTreeOnDisk(activeRootHandle, folderName);
      await writeFileToFsHandle(
        activeRootHandle,
        ['Projetos', folderName, ...parts],
        fileName,
        data
      );
    }
  }
}

export async function saveBackupFileToDisk(
  fileName: string,
  blob: Blob
): Promise<void> {
  await idbSet(STORE_FILES, `${PRINT_MASTER_ROOT}/Backup/${fileName}`, blob);
  if (activeRootHandle) {
    await writeFileToFsHandle(activeRootHandle, ['Backup'], fileName, blob);
  }
}

export async function readProjectBinaryFile(
  folderName: string,
  relativePath: string
): Promise<Uint8Array | null> {
  // Try File System Access API handle first if connected
  if (activeRootHandle) {
    try {
      const parts = ['Projetos', folderName, ...relativePath.split('/').filter(Boolean)];
      const fileName = parts.pop();
      if (fileName) {
        let dir = activeRootHandle;
        for (const seg of parts) {
          dir = await dir.getDirectoryHandle(seg, { create: false });
        }
        const fh = await dir.getFileHandle(fileName, { create: false });
        const file = await fh.getFile();
        return new Uint8Array(await file.arrayBuffer());
      }
    } catch {
      // Fallback to virtual file store below
    }
  }

  const fileKey = `${PRINT_MASTER_ROOT}/Projetos/${folderName}/${relativePath}`;
  const blob = await idbGet<Blob>(STORE_FILES, fileKey);
  if (!blob) return null;
  return new Uint8Array(await blob.arrayBuffer());
}

export async function readProjectBlobUrl(
  folderName: string,
  relativePath: string
): Promise<string | undefined> {
  const bytes = await readProjectBinaryFile(folderName, relativePath);
  if (!bytes) return undefined;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const mime = relativePath.toLowerCase().endsWith('.png')
    ? 'image/png'
    : relativePath.toLowerCase().endsWith('.webp')
    ? 'image/webp'
    : relativePath.toLowerCase().endsWith('.pdf')
    ? 'application/pdf'
    : 'image/jpeg';
  const blob = new Blob([copy.buffer], { type: mime });
  return URL.createObjectURL(blob);
}

export async function loadAllProjects(): Promise<PrintProject[]> {
  // If FS Access API is active, also scan Projetos/ folder for any projects created externally
  if (activeRootHandle) {
    try {
      const projRoot = await activeRootHandle.getDirectoryHandle('Projetos', {
        create: true,
      });
      for await (const entry of projRoot.values()) {
        if (entry.kind === 'directory') {
          try {
            const projFile = await entry.getFileHandle('projeto.json', {
              create: false,
            });
            const file = await projFile.getFile();
            const parsed = JSON.parse(await file.text()) as PrintProject;
            if (parsed?.id) {
              await idbSet(STORE_PROJECTS, parsed.id, parsed);
            }
          } catch {
            // Ignore incomplete folders
          }
        }
      }
    } catch {
      // Ignore scan failures
    }
  }

  const projects = await idbGetAllProjects();
  return projects.sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export async function hydrateProjectAssetUrls(
  project: PrintProject
): Promise<PrintProject> {
  const hydratedAssets = await Promise.all(
    project.assets.map(async (asset) => {
      if (asset.previewUrl) return asset;
      const url = await readProjectBlobUrl(project.folderName, asset.relativePath);
      return { ...asset, previewUrl: url };
    })
  );
  return { ...project, assets: hydratedAssets };
}

export async function deleteProject(project: PrintProject): Promise<void> {
  await idbDelete(STORE_PROJECTS, project.id);

  // Clean virtual files
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, 'readwrite');
    const store = tx.objectStore(STORE_FILES);
    const prefix = `${PRINT_MASTER_ROOT}/Projetos/${project.folderName}/`;
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        if (typeof cursor.key === 'string' && cursor.key.startsWith(prefix)) {
          cursor.delete();
        }
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  if (activeRootHandle) {
    try {
      const projDir = await activeRootHandle.getDirectoryHandle('Projetos', {
        create: false,
      });
      await projDir.removeEntry(project.folderName, { recursive: true });
    } catch {
      // Folder may not exist on disk
    }
  }
}

export async function listVirtualFilesForProject(
  folderName: string
): Promise<{ relativePath: string; blob: Blob }[]> {
  const db = await openDb();
  const prefix = `${PRINT_MASTER_ROOT}/Projetos/${folderName}/`;
  return new Promise((resolve, reject) => {
    const results: { relativePath: string; blob: Blob }[] = [];
    const tx = db.transaction(STORE_FILES, 'readonly');
    const store = tx.objectStore(STORE_FILES);
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        if (typeof cursor.key === 'string' && cursor.key.startsWith(prefix)) {
          const rel = cursor.key.slice(prefix.length);
          results.push({ relativePath: rel, blob: cursor.value as Blob });
        }
        cursor.continue();
      } else {
        resolve(results);
      }
    };
    req.onerror = () => reject(req.error);
  });
}

export function getActiveDirectoryHandle(): FsDirectoryHandle | null {
  return activeRootHandle;
}
