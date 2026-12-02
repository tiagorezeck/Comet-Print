import JSZip from 'jszip';
import type { PrintProject } from '../types/printMaster';
import {
  listVirtualFilesForProject,
  readProjectBinaryFile,
  saveBackupFileToDisk,
  saveProject,
  saveProjectBinaryFile,
} from './localStorageEngine';
import { sanitizeFolderName } from './seedProject';
import { triggerBrowserDownload } from './excelService';

async function appendProjectToZipFolder(
  zipFolder: JSZip,
  project: PrintProject
): Promise<void> {
  const cleanProject: PrintProject = {
    ...project,
    assets: project.assets.map((a) => ({ ...a, previewUrl: undefined })),
  };

  zipFolder.file('projeto.json', JSON.stringify(cleanProject, null, 2));
  zipFolder.folder('Modelo')?.file('frente.json', JSON.stringify(project.front, null, 2));
  zipFolder.folder('Modelo')?.file('verso.json', JSON.stringify(project.back, null, 2));
  zipFolder.folder('Historico')?.file('historico.json', JSON.stringify(project.history, null, 2));

  // Ensure standard directories exist inside ZIP even if empty
  zipFolder.folder('Imagens');
  zipFolder.folder('Documentos');
  zipFolder.folder('Listas');
  zipFolder.folder('PDFs')?.folder('Frente');
  zipFolder.folder('PDFs')?.folder('Verso');
  zipFolder.folder('PDFs')?.folder('Completos');
  zipFolder.folder('PDFs')?.folder('Reimpressao');

  // Include all binary assets
  for (const asset of project.assets) {
    const bytes = await readProjectBinaryFile(project.folderName, asset.relativePath);
    if (bytes) {
      zipFolder.file(asset.relativePath, bytes);
    }
  }

  // Include any saved lists, PDFs, or virtual files stored for this project
  const virtualFiles = await listVirtualFilesForProject(project.folderName);
  for (const vf of virtualFiles) {
    if (
      vf.relativePath === 'projeto.json' ||
      vf.relativePath === 'Modelo/frente.json' ||
      vf.relativePath === 'Modelo/verso.json' ||
      vf.relativePath === 'Historico/historico.json'
    ) {
      continue;
    }
    const buf = new Uint8Array(await vf.blob.arrayBuffer());
    zipFolder.file(vf.relativePath, buf);
  }
}

export async function exportSingleProjectZip(project: PrintProject): Promise<string> {
  const zip = new JSZip();
  const root = zip.folder(project.folderName);
  if (!root) throw new Error('Falha ao criar pasta ZIP do projeto.');

  await appendProjectToZipFolder(root, project);

  const blob = await zip.generateAsync({ type: 'blob' });
  const fileName = `${project.folderName}_backup_${new Date().toISOString().slice(0, 10)}.zip`;
  await saveBackupFileToDisk(fileName, blob);
  triggerBrowserDownload(blob, fileName, 'application/zip');
  return fileName;
}

export async function exportAllProjectsZip(projects: PrintProject[]): Promise<string> {
  const zip = new JSZip();
  const root = zip.folder('PRINT_MASTER_BACKUP');
  if (!root) throw new Error('Falha ao criar arquivo ZIP completo.');

  const projetosFolder = root.folder('Projetos');
  if (!projetosFolder) throw new Error('Falha ao criar pasta Projetos no ZIP.');

  for (const project of projects) {
    const projFolder = projetosFolder.folder(project.folderName);
    if (projFolder) {
      await appendProjectToZipFolder(projFolder, project);
    }
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const fileName = `Comet_Impress_backup_completo_${new Date().toISOString().slice(0, 10)}.zip`;
  await saveBackupFileToDisk(fileName, blob);
  triggerBrowserDownload(blob, fileName, 'application/zip');
  return fileName;
}

export async function importProjectsFromZip(
  file: File,
  existingProjects: PrintProject[]
): Promise<PrintProject[]> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const projectJsonEntries: { path: string; folderPrefix: string; file: JSZip.JSZipObject }[] = [];

  zip.forEach((relativePath, entry) => {
    if (!entry.dir && relativePath.endsWith('projeto.json')) {
      const folderPrefix = relativePath.slice(0, -'projeto.json'.length);
      projectJsonEntries.push({ path: relativePath, folderPrefix, file: entry });
    }
  });

  if (projectJsonEntries.length === 0) {
    throw new Error('Arquivo ZIP inválido: nenhum projeto.json encontrado.');
  }

  const imported: PrintProject[] = [];
  const existingIds = new Set(existingProjects.map((p) => p.id));

  for (const entry of projectJsonEntries) {
    const rawText = await entry.file.async('text');
    const parsed = JSON.parse(rawText) as PrintProject;

    // Avoid overwriting existing project ID collision; create clean restored copy if ID already exists
    let targetId = parsed.id;
    let targetName = parsed.name;
    let targetFolder = parsed.folderName || sanitizeFolderName(parsed.name);

    if (existingIds.has(targetId)) {
      targetId = `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      targetName = `${parsed.name} (Restaurado)`;
      targetFolder = `${sanitizeFolderName(targetName)}_${Date.now().toString().slice(-4)}`;
    }

    const restoredProject: PrintProject = {
      ...parsed,
      id: targetId,
      name: targetName,
      folderName: targetFolder,
      updatedAt: new Date().toISOString(),
    };

    // Restore all binary files under this project's prefix
    const allFiles: { rel: string; obj: JSZip.JSZipObject }[] = [];
    zip.forEach((relPath, zipObj) => {
      if (
        !zipObj.dir &&
        relPath.startsWith(entry.folderPrefix) &&
        !relPath.endsWith('projeto.json')
      ) {
        const innerRel = relPath.slice(entry.folderPrefix.length);
        if (innerRel) allFiles.push({ rel: innerRel, obj: zipObj });
      }
    });

    for (const f of allFiles) {
      const bytes = await f.obj.async('uint8array');
      await saveProjectBinaryFile(restoredProject.folderName, f.rel, bytes);
    }

    await saveProject(restoredProject);
    imported.push(restoredProject);
    existingIds.add(restoredProject.id);
  }

  return imported;
}
