import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  FileDown,
  Grid,
  ImagePlus,
  Layers,
  Lock,
  Redo2,
  RotateCw,
  Ruler,
  Save,
  Settings2,
  Trash2,
  Type,
  Undo2,
  Unlock,
  ZoomIn,
  ZoomOut,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  CopyPlus,
  Database,
  Link2,
  List,
  ListOrdered,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Printer,
  Users,
} from 'lucide-react';
import { createRecord } from '../engine/dataManager';
import {
  alignElements,
  autoSequencePageElements,
  computeBackSlotsFromFront,
  formatUnit,
  getEffectivePaperDimensions,
  getEffectiveSlotsPerSheet,
  getPrintableBounds,
  replicateSlotElementsAcrossSheet,
  resolveElementSequenceSlot,
  snapValueMm,
} from '../engine/layoutEngine';
import {
  fitTextToBox,
  paginateRecordsIntoSheets,
  resolveTextForRecord,
} from '../engine/personalizationEngine';
import { saveProjectBinaryFile } from '../storage/localStorageEngine';
import type {
  CanvasElement,
  DataRecord,
  ImageElement,
  LayoutDistributionConfig,
  PageSide,
  PaperConfig,
  PrintProject,
  ProjectAsset,
  SlotBox,
  TextElement,
  WorkspacePreferences,
} from '../types/printMaster';
import { AutoDistributionModal } from './AutoDistributionModal';
import { PaperSettingsModal } from './PaperSettingsModal';

interface PrintEditorViewProps {
  project: PrintProject;
  preferences: WorkspacePreferences;
  isExpanded?: boolean;
  onUpdatePreferences: (next: WorkspacePreferences) => void;
  onSaveProject: (next: PrintProject) => Promise<void>;
  onGoToDataList: () => void;
  onGoToPrintCentral: () => void;
  onOpenSystemPrint?: () => void;
}

type ViewMode = 'front' | 'back' | 'both';

const BASE_PX_PER_MM = 3.2; // 100% zoom -> 210mm * 3.2 = 672px crisp desktop canvas

export const PrintEditorView: React.FC<PrintEditorViewProps> = ({
  project,
  preferences,
  isExpanded = false,
  onUpdatePreferences,
  onSaveProject,
  onGoToDataList,
  onGoToPrintCentral,
  onOpenSystemPrint,
}) => {
  const [draft, setDraft] = useState<PrintProject>(project);
  const [undoStack, setUndoStack] = useState<PrintProject[]>([]);
  const [redoStack, setRedoStack] = useState<PrintProject[]>([]);
  const [viewMode, setViewMode] = useState<ViewMode>('front');
  const [activeSide, setActiveSide] = useState<PageSide>('front');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [zoom, setZoom] = useState<number>(1);
  const [previewSheetIdx, setPreviewSheetIdx] = useState<number>(0);
  const [leftTab, setLeftTab] = useState<'layers' | 'records'>('records');
  const [leftCollapsed, setLeftCollapsed] = useState<boolean>(isExpanded);
  const [rightCollapsed, setRightCollapsed] = useState<boolean>(isExpanded);
  const [previewDataMode, setPreviewDataMode] = useState<'real' | 'tags'>('real');
  const [focusedRecordId, setFocusedRecordId] = useState<string | null>(
    project.records[0]?.id ?? null
  );
  const [pinFocusedToSlot1, setPinFocusedToSlot1] = useState<boolean>(false);
  const [quickRecordName, setQuickRecordName] = useState<string>('');
  const [showDistributionModal, setShowDistributionModal] = useState(false);
  const [showPaperModal, setShowPaperModal] = useState(false);
  const [savingStatus, setSavingStatus] = useState<'saved' | 'dirty' | 'saving'>('saved');
  const [dropActive, setDropActive] = useState(false);

  useEffect(() => {
    setLeftCollapsed(isExpanded);
    setRightCollapsed(isExpanded);
  }, [isExpanded]);

  const replaceImageInputRef = useRef<HTMLInputElement | null>(null);
  const insertImageInputRef = useRef<HTMLInputElement | null>(null);

  // Sync when switching active project from outside
  useEffect(() => {
    setDraft(project);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedIds([]);
    setPreviewSheetIdx(0);
    setFocusedRecordId(project.records[0]?.id ?? null);
    setSavingStatus('saved');
  }, [project.id]);

  const commitChange = useCallback((updater: (prev: PrintProject) => PrintProject) => {
    setDraft((prev) => {
      const next = updater(prev);
      setUndoStack((u) => [...u.slice(-39), prev]);
      setRedoStack([]);
      setSavingStatus('dirty');
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((u) => {
      if (u.length === 0) return u;
      const previous = u[u.length - 1];
      setRedoStack((r) => [...r, draft]);
      setDraft(previous);
      setSavingStatus('dirty');
      return u.slice(0, -1);
    });
  }, [draft]);

  const handleRedo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0) return r;
      const restored = r[r.length - 1];
      setUndoStack((u) => [...u, draft]);
      setDraft(restored);
      setSavingStatus('dirty');
      return r.slice(0, -1);
    });
  }, [draft]);

  const handleManualSave = useCallback(async () => {
    setSavingStatus('saving');
    try {
      await onSaveProject(draft);
      setSavingStatus('saved');
    } catch {
      setSavingStatus('dirty');
    }
  }, [draft, onSaveProject]);

  // Auto-save dirty draft cleanly so Lista de Dados & Central de Impressão stay in sync on tab switch
  useEffect(() => {
    if (savingStatus !== 'dirty') return;
    const timer = window.setTimeout(async () => {
      if (dragStateRef.current) return;
      setSavingStatus('saving');
      try {
        await onSaveProject(draft);
        setSavingStatus('saved');
      } catch {
        setSavingStatus('dirty');
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [draft, savingStatus, onSaveProject]);

  // Keyboard shortcuts (Ctrl+S, Ctrl+Z, Ctrl+Y, Delete, Arrow nudge)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleManualSave();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (selectedIds.length === 0) return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        commitChange((prev) => ({
          ...prev,
          [activeSide]: {
            ...prev[activeSide],
            elements: prev[activeSide].elements.filter(
              (el) => !selectedIds.includes(el.id) || el.locked
            ),
          },
        }));
        setSelectedIds([]);
        return;
      }

      const step = e.shiftKey ? 2 : 0.5;
      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowLeft') dx = -step;
      if (e.key === 'ArrowRight') dx = step;
      if (e.key === 'ArrowUp') dy = -step;
      if (e.key === 'ArrowDown') dy = step;

      if (dx !== 0 || dy !== 0) {
        e.preventDefault();
        commitChange((prev) => ({
          ...prev,
          [activeSide]: {
            ...prev[activeSide],
            elements: prev[activeSide].elements.map((el) =>
              selectedIds.includes(el.id) && !el.locked
                ? {
                    ...el,
                    xMm: Number((el.xMm + dx).toFixed(2)),
                    yMm: Number((el.yMm + dy).toFixed(2)),
                  }
                : el
            ),
          },
        }));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSide, commitChange, handleManualSave, handleRedo, handleUndo, selectedIds]);

  const effectivePaper = useMemo(
    () => getEffectivePaperDimensions(draft.paper),
    [draft.paper]
  );

  const printableBounds = useMemo(
    () => getPrintableBounds(draft.paper),
    [draft.paper]
  );

  const slotsPerSheet = useMemo(() => getEffectiveSlotsPerSheet(draft), [draft]);

  const sheets = useMemo(
    () => paginateRecordsIntoSheets(draft.records, slotsPerSheet),
    [draft.records, slotsPerSheet]
  );

  const safeSheetIdx = Math.min(previewSheetIdx, Math.max(0, sheets.length - 1));
  const currentSheetRecords = sheets[safeSheetIdx]?.slots ?? [];

  const focusedRecordIndex = useMemo(() => {
    if (draft.records.length === 0) return -1;
    const idx = draft.records.findIndex((r) => r.id === focusedRecordId);
    return idx >= 0 ? idx : 0;
  }, [draft.records, focusedRecordId]);

  const focusedRecord: DataRecord | null =
    focusedRecordIndex >= 0 ? draft.records[focusedRecordIndex] : null;

  const getRecordLabel = useCallback(
    (rec: DataRecord | null): string => {
      if (!rec) return '';
      const firstCol = draft.columns[0]?.name;
      if (firstCol && rec.fields[firstCol]) return rec.fields[firstCol];
      const firstNonEmpty = Object.values(rec.fields).find((v) => v && v.trim() !== '');
      return firstNonEmpty || `Registro #${rec.seqNumber}`;
    },
    [draft.columns]
  );

  const selectRecordForPreview = (recordIdx: number) => {
    const target = draft.records[recordIdx];
    if (!target) return;
    setFocusedRecordId(target.id);
    if (!pinFocusedToSlot1) {
      setPreviewSheetIdx(Math.floor(recordIdx / slotsPerSheet));
    }
  };

  const handleQuickAddRecord = () => {
    const trimmed = quickRecordName.trim();
    if (!trimmed) return;
    const primaryColName = draft.columns[0]?.name || 'NOME';
    const nextCols =
      draft.columns.length > 0
        ? draft.columns
        : [{ id: `col_${Date.now()}`, name: 'NOME', type: 'text' as const }];
    const fields: Record<string, string> = {};
    for (const c of nextCols) {
      fields[c.name] = c.name === primaryColName ? trimmed : '';
    }
    const { record, nextSeqNumber } = createRecord(fields, draft.nextSeqNumber);
    const newIndex = draft.records.length;

    commitChange((prev) => ({
      ...prev,
      columns: nextCols,
      records: [...prev.records, record],
      nextSeqNumber,
    }));

    setQuickRecordName('');
    setFocusedRecordId(record.id);
    setPreviewSheetIdx(Math.floor(newIndex / slotsPerSheet));
  };

  const activeTemplate = activeSide === 'front' ? draft.front : draft.back;
  const selectedElements = activeTemplate.elements.filter((e) =>
    selectedIds.includes(e.id)
  );
  const primarySelected = selectedElements.length === 1 ? selectedElements[0] : null;

  const pxPerMm = BASE_PX_PER_MM * zoom;

  const updateSelectedElements = (
    updater: (el: CanvasElement) => CanvasElement
  ) => {
    if (selectedIds.length === 0) return;
    commitChange((prev) => {
      const updatedElements = prev[activeSide].elements.map((el) =>
        selectedIds.includes(el.id) ? updater(el) : el
      );
      // Keep any TextElement linked to a modified ImageElement synced with that image's slotIndex
      const imgSlotMap = new Map<string, number | undefined>();
      for (const el of updatedElements) {
        if (el.type === 'image') {
          imgSlotMap.set(el.id, el.slotIndex);
        }
      }
      const syncedElements = updatedElements.map((el) => {
        if (el.type === 'text' && el.linkedImageId && imgSlotMap.has(el.linkedImageId)) {
          const targetSlot = imgSlotMap.get(el.linkedImageId);
          return targetSlot ? { ...el, slotIndex: targetSlot } : el;
        }
        return el;
      });
      const nextProj: PrintProject = {
        ...prev,
        [activeSide]: {
          ...prev[activeSide],
          elements: syncedElements,
        },
      };
      const nextSlots = getEffectiveSlotsPerSheet(nextProj);
      return {
        ...nextProj,
        activeBatchSize: Math.max(nextProj.activeBatchSize, nextSlots),
      };
    });
  };

  const handleInsertText = (targetImage?: ImageElement) => {
    const slots = activeTemplate.slots;
    const pageImages = activeTemplate.elements.filter(
      (el): el is ImageElement => el.type === 'image'
    );
    const pageTexts = activeTemplate.elements.filter(
      (el): el is TextElement => el.type === 'text'
    );

    let chosenImage: ImageElement | undefined = targetImage;
    let chosenSlotIndex: number | undefined;

    if (chosenImage) {
      if (chosenImage.slotIndex && chosenImage.slotIndex >= 1) {
        chosenSlotIndex = chosenImage.slotIndex;
      } else {
        const imgIdx = pageImages.findIndex((i) => i.id === chosenImage!.id);
        chosenSlotIndex = imgIdx >= 0 ? imgIdx + 1 : 1;
      }
    } else if (pageImages.length > 0) {
      // Find first image that does not yet have a text linked/assigned to its position
      chosenImage =
        pageImages.find((img, idx) => {
          const pos = img.slotIndex ?? idx + 1;
          return !pageTexts.some(
            (t) =>
              t.linkedImageId === img.id ||
              (t.isDynamic && t.slotIndex === pos)
          );
        }) ?? pageImages[0];
      const imgIdx = pageImages.findIndex((i) => i.id === chosenImage!.id);
      chosenSlotIndex = chosenImage.slotIndex ?? (imgIdx >= 0 ? imgIdx + 1 : 1);
    } else {
      // No images: pick first slot without a dynamic text
      const unpairedSlot =
        slots.find(
          (s) => !pageTexts.some((t) => t.isDynamic && t.slotIndex === s.index)
        ) ?? slots[0];
      chosenSlotIndex = unpairedSlot?.index ?? 1;
    }

    const slotBox = slots.find((s) => s.index === chosenSlotIndex) ?? slots[0];
    const xMm = chosenImage
      ? chosenImage.xMm + Math.min(8, chosenImage.widthMm * 0.1)
      : slotBox
      ? slotBox.xMm + 8
      : 20;
    const yMm = chosenImage
      ? chosenImage.yMm + Math.max(4, chosenImage.heightMm / 2 - 7)
      : slotBox
      ? slotBox.yMm + 12
      : 25;
    const widthMm = chosenImage
      ? Math.max(25, chosenImage.widthMm - Math.min(16, chosenImage.widthMm * 0.2))
      : slotBox
      ? Math.max(30, slotBox.widthMm - 16)
      : 80;

    const nextZ =
      activeTemplate.elements.reduce((m, e) => Math.max(m, e.zIndex), 0) + 1;

    const newText: TextElement = {
      id: `txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: `Texto ${pageTexts.length + 1}${chosenSlotIndex ? ` (${chosenSlotIndex}º)` : ''}`,
      type: 'text',
      side: activeSide,
      slotIndex: chosenSlotIndex,
      linkedImageId: chosenImage?.id,
      xMm: Number(xMm.toFixed(2)),
      yMm: Number(yMm.toFixed(2)),
      widthMm: Number(widthMm.toFixed(2)),
      heightMm: 14,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      zIndex: nextZ,
      text: draft.columns[0] ? `{{${draft.columns[0].name}}}` : 'Novo texto',
      isDynamic: Boolean(draft.columns[0]),
      boundColumn: draft.columns[0]?.name,
      fontFamily: 'Helvetica',
      fontSizePt: 14,
      color: '#0F172A',
      bold: false,
      italic: false,
      underline: false,
      align: 'center',
      verticalAlign: 'middle',
      wrapText: true,
      autoShrink: true,
      minFontSizePt: 8,
      letterSpacing: 0,
      paddingMm: 1,
    };

    commitChange((prev) => {
      const updatedElements = prev[activeSide].elements.map((el) => {
        if (
          chosenImage &&
          el.id === chosenImage.id &&
          (!el.slotIndex || el.slotIndex < 1) &&
          chosenSlotIndex
        ) {
          return { ...el, slotIndex: chosenSlotIndex };
        }
        return el;
      });
      const nextProj: PrintProject = {
        ...prev,
        [activeSide]: {
          ...prev[activeSide],
          elements: [...updatedElements, newText],
        },
      };
      const nextSlots = getEffectiveSlotsPerSheet(nextProj);
      return {
        ...nextProj,
        activeBatchSize: Math.max(nextProj.activeBatchSize, nextSlots),
      };
    });
    setSelectedIds([newText.id]);
  };

  const handleImportAssetFiles = async (
    files: FileList | File[],
    replaceElementId?: string
  ) => {
    const fileList = Array.from(files);
    const existingImages = activeTemplate.elements.filter((e) => e.type === 'image');
    let placedCount = existingImages.length;

    for (const file of fileList) {
      const lower = file.name.toLowerCase();
      const isPdf = file.type === 'application/pdf' || lower.endsWith('.pdf');
      const isImage =
        file.type.startsWith('image/') ||
        /\.(png|jpe?g|webp)$/i.test(lower);

      if (!isPdf && !isImage) continue;

      const folder = isPdf ? 'Documentos' : 'Imagens';
      const cleanName = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const relativePath = `${folder}/${cleanName}`;

      await saveProjectBinaryFile(draft.folderName, relativePath, file, file.type);
      const previewUrl = URL.createObjectURL(file);

      let widthPx: number | undefined;
      let heightPx: number | undefined;
      if (isImage) {
        try {
          const bmp = await createImageBitmap(file);
          widthPx = bmp.width;
          heightPx = bmp.height;
          bmp.close();
        } catch {
          // ignore
        }
      }

      const asset: ProjectAsset = {
        id: `ast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        fileName: file.name,
        relativePath,
        mimeType: file.type || (isPdf ? 'application/pdf' : 'image/png'),
        sizeBytes: file.size,
        widthPx,
        heightPx,
        kind: isPdf ? 'pdf' : 'image',
        previewUrl,
      };

      const targetSlotIndex = placedCount + 1;
      const matchingSlot =
        activeTemplate.slots.find((s) => s.index === targetSlotIndex) ??
        activeTemplate.slots[0];

      const isStackedSingleSlot =
        activeTemplate.slots.length <= 1 && (placedCount > 0 || fileList.length > 1);
      const splitRows = Math.max(2, placedCount + (fileList.length > 1 ? fileList.length - (placedCount - existingImages.length) : 1));

      const defaultW = matchingSlot ? matchingSlot.widthMm : printableBounds.widthMm;
      const maxSlotH = isStackedSingleSlot
        ? Math.max(30, (printableBounds.heightMm - (splitRows - 1) * 6) / 2)
        : matchingSlot
        ? matchingSlot.heightMm
        : 120;

      const naturalH =
        widthPx && heightPx
          ? Number(((defaultW * heightPx) / widthPx).toFixed(2))
          : maxSlotH;
      const finalH = Number(Math.min(maxSlotH, naturalH).toFixed(2));
      const finalW =
        widthPx && heightPx && naturalH > maxSlotH
          ? Number(((finalH * widthPx) / heightPx).toFixed(2))
          : Number(defaultW.toFixed(2));

      const finalX = matchingSlot ? matchingSlot.xMm : printableBounds.xMm;
      const finalY = isStackedSingleSlot
        ? Number((printableBounds.yMm + placedCount * (maxSlotH + 6)).toFixed(2))
        : matchingSlot
        ? matchingSlot.yMm
        : printableBounds.yMm;

      placedCount++;

      commitChange((prev) => {
        const nextAssets = [...prev.assets, asset];
        if (replaceElementId) {
          return {
            ...prev,
            assets: nextAssets,
            [activeSide]: {
              ...prev[activeSide],
              elements: prev[activeSide].elements.map((el) =>
                el.id === replaceElementId && el.type === 'image'
                  ? { ...el, assetId: asset.id, relativePath: asset.relativePath, name: file.name }
                  : el
              ),
            },
          };
        }

        const maxImageZ = prev[activeSide].elements
          .filter((e) => e.type === 'image')
          .reduce((m, e) => Math.max(m, e.zIndex), 0);
        const imgZ = maxImageZ + 1;
        const nonImages = prev[activeSide].elements.filter((e) => e.type !== 'image');
        const minNonImageZ =
          nonImages.length > 0
            ? nonImages.reduce((m, e) => Math.min(m, e.zIndex), Infinity)
            : Infinity;
        const textShift = minNonImageZ <= imgZ ? imgZ - minNonImageZ + 1 : 0;
        const adjustedElements =
          textShift > 0
            ? prev[activeSide].elements.map((el) =>
                el.type !== 'image' ? { ...el, zIndex: el.zIndex + textShift } : el
              )
            : prev[activeSide].elements;

        const imgEl: ImageElement = {
          id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          type: 'image',
          side: activeSide,
          slotIndex: targetSlotIndex,
          assetId: asset.id,
          relativePath: asset.relativePath,
          xMm: Number(finalX.toFixed(2)),
          yMm: Math.min(printableBounds.yMm + printableBounds.heightMm - finalH, Number(finalY.toFixed(2))),
          widthMm: finalW,
          heightMm: finalH,
          rotation: 0,
          opacity: 1,
          fitMode: 'contain',
          keepAspectRatio: true,
          locked: false,
          visible: true,
          zIndex: imgZ,
        };

        setSelectedIds([imgEl.id]);
        const nextProj: PrintProject = {
          ...prev,
          assets: nextAssets,
          [activeSide]: {
            ...prev[activeSide],
            elements: [...adjustedElements, imgEl],
          },
        };
        const nextSlots = getEffectiveSlotsPerSheet(nextProj);
        return {
          ...nextProj,
          activeBatchSize: Math.max(nextProj.activeBatchSize, nextSlots),
        };
      });
    }
  };

  const handleDuplicateSelected = () => {
    if (selectedIds.length === 0) return;
    const newIds: string[] = [];
    commitChange((prev) => {
      const additions: CanvasElement[] = [];
      let maxZ = prev[activeSide].elements.reduce((m, e) => Math.max(m, e.zIndex), 0);
      for (const el of prev[activeSide].elements) {
        if (!selectedIds.includes(el.id)) continue;
        maxZ++;
        const id = `dup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        newIds.push(id);
        additions.push({
          ...el,
          id,
          name: `${el.name} (Cópia)`,
          xMm: Number((el.xMm + 4).toFixed(2)),
          yMm: Number((el.yMm + 4).toFixed(2)),
          zIndex: maxZ,
        });
      }
      return {
        ...prev,
        [activeSide]: {
          ...prev[activeSide],
          elements: [...prev[activeSide].elements, ...additions],
        },
      };
    });
    setSelectedIds(newIds);
  };

  const handleReplicateSlot1 = () => {
    commitChange((prev) => ({
      ...prev,
      [activeSide]: {
        ...prev[activeSide],
        elements: replicateSlotElementsAcrossSheet(
          prev[activeSide].elements,
          prev[activeSide].slots,
          1
        ),
      },
    }));
  };

  const handleAutoSequence = () => {
    commitChange((prev) => {
      const { elements, assignedPositions } = autoSequencePageElements(
        prev[activeSide].elements
      );
      const nextProj: PrintProject = {
        ...prev,
        [activeSide]: {
          ...prev[activeSide],
          elements,
        },
      };
      const nextSlots = Math.max(assignedPositions, getEffectiveSlotsPerSheet(nextProj));
      return {
        ...nextProj,
        activeBatchSize: nextSlots,
      };
    });
  };

  const handleApplyDistribution = (
    nextPaper: PaperConfig,
    nextDistribution: LayoutDistributionConfig,
    frontSlots: SlotBox[],
    backSlots: SlotBox[]
  ) => {
    commitChange((prev) => ({
      ...prev,
      paper: nextPaper,
      distribution: nextDistribution,
      activeBatchSize: frontSlots.length,
      front: {
        ...prev.front,
        slots: frontSlots,
      },
      back: {
        ...prev.back,
        slots: backSlots,
      },
    }));
  };

  const handleApplyPaperSettings = (nextPaper: PaperConfig) => {
    commitChange((prev) => ({
      ...prev,
      paper: nextPaper,
      back: {
        ...prev.back,
        slots: computeBackSlotsFromFront(prev.front.slots, nextPaper),
      },
    }));
  };

  // Pointer drag/resize interaction state
  const dragStateRef = useRef<{
    mode: 'move' | 'resize';
    handle?: string;
    side: PageSide;
    startClientX: number;
    startClientY: number;
    initialBoxes: Map<string, { xMm: number; yMm: number; widthMm: number; heightMm: number }>;
  } | null>(null);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      if (!ds) return;
      const dxMm = (e.clientX - ds.startClientX) / pxPerMm;
      const dyMm = (e.clientY - ds.startClientY) / pxPerMm;

      setDraft((prev) => ({
        ...prev,
        [ds.side]: {
          ...prev[ds.side],
          elements: prev[ds.side].elements.map((el) => {
            const init = ds.initialBoxes.get(el.id);
            if (!init || el.locked) return el;

            if (ds.mode === 'move') {
              return {
                ...el,
                xMm: snapValueMm(
                  init.xMm + dxMm,
                  preferences.gridSizeMm,
                  preferences.snapToGrid && !e.altKey
                ),
                yMm: snapValueMm(
                  init.yMm + dyMm,
                  preferences.gridSizeMm,
                  preferences.snapToGrid && !e.altKey
                ),
              };
            }

            // Resize handle
            let { xMm, yMm, widthMm, heightMm } = init;
            const h = ds.handle ?? 'se';
            if (h.includes('e')) widthMm = Math.max(4, init.widthMm + dxMm);
            if (h.includes('s')) heightMm = Math.max(4, init.heightMm + dyMm);
            if (h.includes('w')) {
              const newW = Math.max(4, init.widthMm - dxMm);
              xMm = init.xMm + (init.widthMm - newW);
              widthMm = newW;
            }
            if (h.includes('n')) {
              const newH = Math.max(4, init.heightMm - dyMm);
              yMm = init.yMm + (init.heightMm - newH);
              heightMm = newH;
            }

            if (el.type === 'image' && el.keepAspectRatio && (h === 'se' || h === 'nw' || h === 'ne' || h === 'sw')) {
              const ratio = init.widthMm / Math.max(1, init.heightMm);
              heightMm = widthMm / ratio;
            }

            return {
              ...el,
              xMm: Number(xMm.toFixed(2)),
              yMm: Number(yMm.toFixed(2)),
              widthMm: Number(widthMm.toFixed(2)),
              heightMm: Number(heightMm.toFixed(2)),
            };
          }),
        },
      }));
      setSavingStatus('dirty');
    };

    const onPointerUp = () => {
      if (dragStateRef.current) {
        dragStateRef.current = null;
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [preferences.gridSizeMm, preferences.snapToGrid, pxPerMm]);

  const startElementPointerDrag = (
    e: React.PointerEvent,
    side: PageSide,
    el: CanvasElement,
    mode: 'move' | 'resize',
    handle?: string
  ) => {
    e.stopPropagation();
    setActiveSide(side);

    let nextSelected = selectedIds;
    if (side !== activeSide) {
      nextSelected = [el.id];
      setSelectedIds([el.id]);
    } else if (e.shiftKey) {
      nextSelected = selectedIds.includes(el.id)
        ? selectedIds
        : [...selectedIds, el.id];
      setSelectedIds(nextSelected);
    } else if (!selectedIds.includes(el.id)) {
      nextSelected = [el.id];
      setSelectedIds([el.id]);
    }

    if (el.locked) return;

    // Push snapshot to undo before drag mutates
    setUndoStack((u) => [...u.slice(-39), draft]);
    setRedoStack([]);

    const template = side === 'front' ? draft.front : draft.back;
    const initialBoxes = new Map<
      string,
      { xMm: number; yMm: number; widthMm: number; heightMm: number }
    >();
    for (const item of template.elements) {
      if (nextSelected.includes(item.id)) {
        initialBoxes.set(item.id, {
          xMm: item.xMm,
          yMm: item.yMm,
          widthMm: item.widthMm,
          heightMm: item.heightMm,
        });
      }
    }

    dragStateRef.current = {
      mode,
      handle,
      side,
      startClientX: e.clientX,
      startClientY: e.clientY,
      initialBoxes,
    };
  };

  const unitLabel = preferences.unitDisplay;
  const toDisplayUnit = (mm: number) =>
    unitLabel === 'cm' ? Number((mm / 10).toFixed(2)) : Number(mm.toFixed(1));
  const fromDisplayUnit = (val: number) =>
    unitLabel === 'cm' ? Number((val * 10).toFixed(2)) : Number(val.toFixed(2));

  const renderSheetCanvas = (side: PageSide) => {
    const template = side === 'front' ? draft.front : draft.back;
    const sheetW = effectivePaper.widthMm * pxPerMm;
    const sheetH = effectivePaper.heightMm * pxPerMm;
    const isCurrentSide = activeSide === side;

    const rulerTicksX: number[] = [];
    for (let m = 0; m <= effectivePaper.widthMm; m += 10) rulerTicksX.push(m);
    const rulerTicksY: number[] = [];
    for (let m = 0; m <= effectivePaper.heightMm; m += 10) rulerTicksY.push(m);

    return (
      <div key={side} className="inline-flex flex-col items-center">
        <div className="mb-2 flex items-center gap-3 text-xs">
          <span
            className={`font-semibold ${
              isCurrentSide ? 'text-blue-700 dark:text-blue-400' : 'text-[var(--pm-text-dim)]'
            }`}
          >
            {side === 'front' ? 'PÁGINA 1 — FRENTE' : 'PÁGINA 2 — VERSO'}
          </span>
          <span className="text-[var(--pm-text-faint)] font-mono tabular-nums">
            {effectivePaper.widthMm} × {effectivePaper.heightMm} mm
          </span>
          {side === 'back' && draft.paper.mirrorBackHorizontally && (
            <span className="text-amber-700 dark:text-amber-400">· Espelhado horizontal</span>
          )}
        </div>

        <div className="relative pl-6 pt-6 select-none">
          {/* Top Horizontal Ruler */}
          {preferences.showRulers && (
            <div
              className="absolute top-0 left-6 h-6 bg-[var(--pm-panel)] border-b border-r border-[var(--pm-border)] overflow-hidden"
              style={{ width: sheetW }}
            >
              {rulerTicksX.map((mm) => (
                <div
                  key={mm}
                  className="absolute top-0 bottom-0 border-l border-[var(--pm-border-strong)] text-[9px] font-mono text-[var(--pm-text-dim)] pl-0.5 tabular-nums"
                  style={{ left: mm * pxPerMm }}
                >
                  {mm % 20 === 0 ? mm : ''}
                </div>
              ))}
            </div>
          )}

          {/* Left Vertical Ruler */}
          {preferences.showRulers && (
            <div
              className="absolute top-6 left-0 w-6 bg-[var(--pm-panel)] border-r border-b border-[var(--pm-border)] overflow-hidden"
              style={{ height: sheetH }}
            >
              {rulerTicksY.map((mm) => (
                <div
                  key={mm}
                  className="absolute left-0 right-0 border-t border-[var(--pm-border-strong)] text-[9px] font-mono text-[var(--pm-text-dim)] pl-0.5 tabular-nums"
                  style={{ top: mm * pxPerMm }}
                >
                  {mm % 20 === 0 ? mm : ''}
                </div>
              ))}
            </div>
          )}

          {/* Physical Sheet Surface */}
          <div
            data-testid={`sheet-canvas-${side}`}
            onClick={() => {
              setActiveSide(side);
              setSelectedIds([]);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDropActive(true);
            }}
            onDragLeave={() => setDropActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDropActive(false);
              setActiveSide(side);
              if (e.dataTransfer.files.length > 0) {
                handleImportAssetFiles(e.dataTransfer.files);
              }
            }}
            className={`relative shadow-2xl overflow-hidden transition-shadow ${
              isCurrentSide ? 'ring-2 ring-blue-500/70' : 'ring-1 ring-[var(--pm-border-strong)]'
            } ${dropActive ? 'outline-2 outline-dashed outline-blue-400' : ''}`}
            style={{
              width: sheetW,
              height: sheetH,
              backgroundColor: template.backgroundColor || '#FFFFFF',
              transform:
                side === 'back' && draft.paper.mirrorBackHorizontally
                  ? 'scaleX(-1)'
                  : undefined,
            }}
          >
            {/* Optional Grid */}
            {preferences.showGrid && (
              <div
                className="absolute inset-0 pointer-events-none"
                style={{
                  backgroundImage:
                    'linear-gradient(to right, rgba(37,99,235,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(37,99,235,0.08) 1px, transparent 1px)',
                  backgroundSize: `${preferences.gridSizeMm * pxPerMm}px ${
                    preferences.gridSizeMm * pxPerMm
                  }px`,
                }}
              />
            )}

            {/* Printable Margin Guides */}
            {preferences.showGuides && (
              <div
                className="absolute border border-dashed border-cyan-500/45 pointer-events-none"
                style={{
                  left: printableBounds.xMm * pxPerMm,
                  top: printableBounds.yMm * pxPerMm,
                  width: printableBounds.widthMm * pxPerMm,
                  height: printableBounds.heightMm * pxPerMm,
                }}
              />
            )}

            {/* Unit Slot Boxes (Posição 1..N) */}
            {template.slots.map((slot) => {
              const slotRec =
                pinFocusedToSlot1 && slot.index === 1 && focusedRecord
                  ? focusedRecord
                  : currentSheetRecords[slot.index - 1] ?? null;
              const isFocusedSlot = Boolean(
                focusedRecord && slotRec && slotRec.id === focusedRecord.id
              );
              return (
                <div
                  key={slot.index}
                  className={`absolute border border-dashed pointer-events-none ${
                    isFocusedSlot
                      ? 'border-blue-500 ring-1 ring-blue-500/40'
                      : 'border-slate-400/70'
                  }`}
                  style={{
                    left: slot.xMm * pxPerMm,
                    top: slot.yMm * pxPerMm,
                    width: slot.widthMm * pxPerMm,
                    height: slot.heightMm * pxPerMm,
                  }}
                >
                  <span
                    className={`absolute -top-4 left-0 text-[9px] font-mono px-1 rounded-sm whitespace-nowrap ${
                      isFocusedSlot
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-500 bg-white/85'
                    }`}
                  >
                    Posição {slot.index} {side === 'front' ? 'Frente' : 'Verso'}
                    {slotRec ? ` · #${slotRec.seqNumber}` : ''}
                  </span>
                </div>
              );
            })}

            {/* Canvas Elements */}
            {[...template.elements]
              .filter((el) => el.visible)
              .sort((a, b) => a.zIndex - b.zIndex)
              .map((el) => {
                const isSelected = isCurrentSide && selectedIds.includes(el.id);
                const resolvedSlot = resolveElementSequenceSlot(el, template.elements);
                const slotRec =
                  pinFocusedToSlot1 && (!resolvedSlot || resolvedSlot === 1) && focusedRecord
                    ? focusedRecord
                    : resolvedSlot && resolvedSlot >= 1
                    ? currentSheetRecords[resolvedSlot - 1] ?? null
                    : focusedRecord ?? draft.records[0] ?? null;

                let overflowWarning = false;
                let fittedPt = 12;
                let renderedText = '';

                if (el.type === 'text') {
                  renderedText =
                    previewDataMode === 'tags'
                      ? el.isDynamic && el.boundColumn
                        ? `{{${el.boundColumn}}}`
                        : el.text
                      : resolveTextForRecord(el, slotRec);
                  const fit = fitTextToBox(
                    renderedText,
                    el.widthMm,
                    el.heightMm,
                    el.fontSizePt,
                    el.minFontSizePt,
                    el.paddingMm,
                    el.wrapText,
                    el.autoShrink,
                    el.letterSpacing
                  );
                  overflowWarning = fit.isOverflow;
                  fittedPt = fit.fittedFontSizePt;
                }

                const asset =
                  el.type === 'image'
                    ? draft.assets.find((a) => a.id === el.assetId)
                    : undefined;

                const isEmptyTrailingSlot =
                  previewDataMode === 'real' &&
                  Boolean(resolvedSlot && resolvedSlot >= 1) &&
                  !pinFocusedToSlot1 &&
                  slotRec === null;

                return (
                  <div
                    key={el.id}
                    onPointerDown={(e) => startElementPointerDrag(e, side, el, 'move')}
                    onClick={(e) => e.stopPropagation()}
                    className={`absolute group ${
                      el.locked ? 'cursor-not-allowed' : 'cursor-move'
                    } ${
                      isSelected
                        ? 'ring-2 ring-blue-600'
                        : 'hover:ring-1 hover:ring-blue-400/60'
                    }`}
                    style={{
                      left: el.xMm * pxPerMm,
                      top: el.yMm * pxPerMm,
                      width: el.widthMm * pxPerMm,
                      height: el.heightMm * pxPerMm,
                      opacity: isEmptyTrailingSlot ? el.opacity * 0.22 : el.opacity,
                      transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
                      zIndex: el.zIndex,
                    }}
                  >
                    {(isSelected || slotsPerSheet > 1 || isEmptyTrailingSlot) && (
                      <span
                        className={`pointer-events-none absolute -top-3.5 left-0 px-1 rounded-sm text-[8px] font-mono leading-tight whitespace-nowrap ${
                          isEmptyTrailingSlot
                            ? 'bg-emerald-700 text-white'
                            : isSelected
                            ? 'bg-blue-600 text-white'
                            : 'hidden group-hover:inline-block bg-slate-800/85 text-white'
                        }`}
                      >
                        {isEmptyTrailingSlot
                          ? `${resolvedSlot}º · Vazio (economiza 1/2 folha)`
                          : resolvedSlot
                          ? `${resolvedSlot}º${slotRec ? ` · #${slotRec.seqNumber}` : ''}`
                          : 'Fixo'}
                      </span>
                    )}
                    {el.type === 'image' ? (
                      asset?.kind === 'pdf' ? (
                        <div className="w-full h-full bg-slate-100 border border-slate-300 flex flex-col items-center justify-center text-slate-700 text-[10px] p-1 text-center">
                          <span className="font-mono font-semibold">PDF</span>
                          <span className="truncate max-w-full">{asset.fileName}</span>
                        </div>
                      ) : asset?.previewUrl ? (
                        <img
                          src={asset.previewUrl}
                          alt={el.name}
                          decoding="sync"
                          referrerPolicy="no-referrer"
                          draggable={false}
                          className="w-full h-full pointer-events-none"
                          style={{
                            imageRendering: 'auto',
                            objectFit:
                              el.fitMode === 'cover'
                                ? 'cover'
                                : el.fitMode === 'fill'
                                ? 'fill'
                                : 'contain',
                          }}
                        />
                      ) : (
                        <div className="w-full h-full bg-slate-200 border border-slate-300 flex items-center justify-center text-slate-600 text-[10px] p-1 text-center">
                          {el.name}
                        </div>
                      )
                    ) : (
                      <div
                        className="w-full h-full flex overflow-hidden whitespace-pre-wrap"
                        style={{
                          padding: el.paddingMm * pxPerMm,
                          fontFamily:
                            el.fontFamily === 'Courier'
                              ? 'JetBrains Mono, monospace'
                              : el.fontFamily === 'TimesRoman'
                              ? 'Georgia, serif'
                              : 'DM Sans, sans-serif',
                          fontSize: `${(fittedPt * 25.4) / 72 * pxPerMm}px`,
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
                        <span className="w-full">{renderedText}</span>
                      </div>
                    )}

                    {/* Overflow Alert Indicator */}
                    {overflowWarning && (
                      <div
                        title="Texto excede os limites da caixa"
                        className="absolute -top-2 -right-2 bg-amber-500 text-black rounded-full p-0.5 shadow"
                      >
                        <AlertTriangle className="w-3 h-3" />
                      </div>
                    )}

                    {/* 8 Resize Handles when selected & unlocked */}
                    {isSelected && !el.locked && (
                      <>
                        {(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const).map(
                          (h) => {
                            const posStyle: React.CSSProperties = {};
                            if (h.includes('n')) posStyle.top = -4;
                            else if (h.includes('s')) posStyle.bottom = -4;
                            else posStyle.top = 'calc(50% - 4px)';

                            if (h.includes('w')) posStyle.left = -4;
                            else if (h.includes('e')) posStyle.right = -4;
                            else posStyle.left = 'calc(50% - 4px)';

                            return (
                              <div
                                key={h}
                                onPointerDown={(e) =>
                                  startElementPointerDrag(e, side, el, 'resize', h)
                                }
                                className="absolute w-2 h-2 bg-white border border-blue-600 cursor-pointer"
                                style={posStyle}
                              />
                            );
                          }
                        )}
                      </>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="h-[calc(100vh-52px)] flex flex-col bg-[var(--pm-app)] overflow-hidden">
      {/* Editor Top Toolbar */}
      <div className="bg-[var(--pm-panel)] border-b border-[var(--pm-border)] px-3 py-1.5 flex flex-wrap items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleManualSave}
            className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            {savingStatus === 'saving'
              ? 'Salvando...'
              : savingStatus === 'dirty'
              ? 'Salvar*'
              : 'Salvo'}
          </button>

          <button
            type="button"
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            title="Desfazer (Ctrl+Z)"
            aria-label="Desfazer"
            className="p-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] disabled:opacity-40 border border-[var(--pm-border-strong)] text-[var(--pm-text-strong)] rounded cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            title="Refazer (Ctrl+Y)"
            aria-label="Refazer"
            className="p-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] disabled:opacity-40 border border-[var(--pm-border-strong)] text-[var(--pm-text-strong)] rounded cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <div className="h-5 w-px bg-[var(--pm-border)] mx-0.5" />

          {/* Zoom Controls */}
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.12).toFixed(2))))}
            aria-label="Diminuir zoom"
            className="p-1 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-strong)] rounded cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Ajustar zoom à tela"
            onClick={() => setZoom(viewMode === 'both' ? 0.56 : 0.9)}
            className="text-[11px] font-mono tabular-nums text-[var(--pm-text-soft)] px-1.5 py-1 hover:bg-[var(--pm-surface)] rounded cursor-pointer whitespace-nowrap"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.12).toFixed(2))))}
            aria-label="Aumentar zoom"
            className="p-1 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-strong)] rounded cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <div className="h-5 w-px bg-[var(--pm-border)] mx-0.5" />

          {/* View Aids */}
          <button
            type="button"
            onClick={() =>
              onUpdatePreferences({ ...preferences, showGrid: !preferences.showGrid })
            }
            className={`px-2 py-1.5 border text-xs rounded inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              preferences.showGrid
                ? 'bg-blue-600/15 border-blue-500 text-blue-700 dark:text-blue-300'
                : 'bg-[var(--pm-surface)] border-[var(--pm-border-strong)] text-[var(--pm-text-muted)]'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
            Grade
          </button>
          <button
            type="button"
            onClick={() =>
              onUpdatePreferences({ ...preferences, showRulers: !preferences.showRulers })
            }
            className={`px-2 py-1.5 border text-xs rounded inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              preferences.showRulers
                ? 'bg-blue-600/15 border-blue-500 text-blue-700 dark:text-blue-300'
                : 'bg-[var(--pm-surface)] border-[var(--pm-border-strong)] text-[var(--pm-text-muted)]'
            }`}
          >
            <Ruler className="w-3.5 h-3.5" />
            Réguas
          </button>

          <div className="h-5 w-px bg-[var(--pm-border)] mx-1" />

          <button
            type="button"
            onClick={() => insertImageInputRef.current?.click()}
            className="px-2 py-1 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-xs font-medium text-[var(--pm-text-strong)] rounded inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <ImagePlus className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            Imagem/PDF
          </button>
          <input
            ref={insertImageInputRef}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp,application/pdf"
            onChange={(e) => {
              if (e.target.files) handleImportAssetFiles(e.target.files);
              e.target.value = '';
            }}
            className="hidden"
          />
          <input
            ref={replaceImageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf"
            onChange={(e) => {
              if (e.target.files && primarySelected) {
                handleImportAssetFiles(e.target.files, primarySelected.id);
              }
              e.target.value = '';
            }}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => handleInsertText()}
            className="px-2 py-1 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-xs font-medium text-[var(--pm-text-strong)] rounded inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Type className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            Texto
          </button>

          <button
            type="button"
            onClick={handleAutoSequence}
            title="Vincular cada Imagem com seu Texto em sequência (1º, 2º, 3º... na folha)"
            className="px-2 py-1 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-xs font-medium text-[var(--pm-text-strong)] rounded inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <ListOrdered className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            Sequenciar ({slotsPerSheet}/folha)
          </button>

          <button
            type="button"
            onClick={() => setShowDistributionModal(true)}
            title="Distribuição Automática na folha"
            className="px-2 py-1 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-xs font-medium text-[var(--pm-text-strong)] rounded inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Grid className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            Distribuição
          </button>

          <button
            type="button"
            onClick={() => setShowPaperModal(true)}
            className="px-2 py-1 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-xs font-medium text-[var(--pm-text-strong)] rounded inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Settings2 className="w-3.5 h-3.5" />
            Folha
          </button>
        </div>

        {/* Right Toolbar: Preview Sheet Switcher & Generate PDF */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-0.5 p-0.5 bg-[var(--pm-input)] border border-[var(--pm-border)] rounded text-xs">
            <button
              type="button"
              onClick={() => {
                setViewMode('front');
                setActiveSide('front');
                if (zoom < 0.7) setZoom(0.95);
              }}
              className={`px-2 py-1 rounded cursor-pointer whitespace-nowrap ${
                viewMode === 'front' ? 'bg-blue-600 text-white' : 'text-[var(--pm-text-muted)]'
              }`}
            >
              Frente
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('back');
                setActiveSide('back');
                if (zoom < 0.7) setZoom(0.95);
              }}
              className={`px-2 py-1 rounded cursor-pointer whitespace-nowrap ${
                viewMode === 'back' ? 'bg-blue-600 text-white' : 'text-[var(--pm-text-muted)]'
              }`}
            >
              Verso
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('both');
                if (zoom > 0.65) setZoom(0.56);
              }}
              className={`px-2 py-1 rounded cursor-pointer whitespace-nowrap ${
                viewMode === 'both' ? 'bg-blue-600 text-white' : 'text-[var(--pm-text-muted)]'
              }`}
            >
              Simultânea
            </button>
          </div>

          {sheets.length > 0 && (
            <select
              aria-label="Visualizar folha da lista"
              value={safeSheetIdx}
              onChange={(e) => {
                const idx = Number(e.target.value);
                setPreviewSheetIdx(idx);
                const firstOnSheet = sheets[idx]?.slots.find(Boolean);
                if (firstOnSheet) setFocusedRecordId(firstOnSheet.id);
              }}
              className="max-w-[125px] px-2 py-1 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-xs text-[var(--pm-text-strong)] tabular-nums truncate"
            >
              {sheets.map((sh, idx) => (
                <option key={sh.sheetNumber} value={idx} className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]">
                  Folha {sh.sheetNumber} (
                  {sh.slots
                    .filter(Boolean)
                    .map((r) => `#${r!.seqNumber}`)
                    .join(', ')}
                  )
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={async () => {
              await handleManualSave();
              if (onOpenSystemPrint) {
                onOpenSystemPrint();
              } else {
                onGoToPrintCentral();
              }
            }}
            className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimir
          </button>

          <button
            type="button"
            onClick={async () => {
              await handleManualSave();
              onGoToPrintCentral();
            }}
            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            Gerar PDF
          </button>
        </div>
      </div>

      {/* Main 3-Column Editor Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Sidebar: Records List / Slots & Layers */}
        {!leftCollapsed && (
        <aside className="w-64 bg-[var(--pm-panel)] border-r border-[var(--pm-border)] flex flex-col shrink-0 overflow-hidden">
          <div className="grid grid-cols-2 border-b border-[var(--pm-border)] bg-[var(--pm-subpanel)] text-xs font-medium shrink-0">
            <button
              type="button"
              onClick={() => setLeftTab('records')}
              className={`py-2.5 px-2 inline-flex items-center justify-center gap-1.5 border-b-2 cursor-pointer whitespace-nowrap ${
                leftTab === 'records'
                  ? 'border-blue-500 text-[var(--pm-text-strong)] bg-[var(--pm-panel)]'
                  : 'border-transparent text-[var(--pm-text-muted)] hover:text-[var(--pm-text-strong)]'
              }`}
            >
              <Users className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              Lista ({draft.records.length})
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('layers')}
              className={`py-2.5 px-2 inline-flex items-center justify-center gap-1.5 border-b-2 cursor-pointer whitespace-nowrap ${
                leftTab === 'layers'
                  ? 'border-blue-500 text-[var(--pm-text-strong)] bg-[var(--pm-panel)]'
                  : 'border-transparent text-[var(--pm-text-muted)] hover:text-[var(--pm-text-strong)]'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              Camadas ({activeTemplate.elements.length})
            </button>
          </div>

          {leftTab === 'records' ? (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="p-3 border-b border-[var(--pm-border)] space-y-2">
                <p className="text-[11px] text-[var(--pm-text-muted)] leading-snug">
                  Clique em um nome da lista para vê-lo na folha e alinhar fonte, tamanho e cor.
                </p>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={quickRecordName}
                    onChange={(e) => setQuickRecordName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleQuickAddRecord();
                    }}
                    placeholder={`Adicionar ${draft.columns[0]?.name || 'NOME'}...`}
                    className="flex-1 min-w-0 px-2 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-xs text-[var(--pm-text-strong)]"
                  />
                  <button
                    type="button"
                    onClick={handleQuickAddRecord}
                    aria-label="Adicionar nome na lista"
                    className="px-2 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded text-xs font-semibold cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-[var(--pm-border)]">
                {draft.records.length === 0 ? (
                  <div className="p-4 text-xs text-[var(--pm-text-muted)] space-y-2">
                    <p>Nenhum registro na lista ainda.</p>
                    <p className="text-[11px] text-[var(--pm-text-dim)]">
                      Adicione um nome acima ou importe sua planilha Excel/CSV.
                    </p>
                  </div>
                ) : (
                  draft.records.map((rec, idx) => {
                    const isFocused = focusedRecord?.id === rec.id;
                    const sheetNum = Math.floor(idx / slotsPerSheet) + 1;
                    const slotNum = (idx % slotsPerSheet) + 1;
                    const label = getRecordLabel(rec);
                    const subCol = draft.columns[1]?.name;
                    const subVal = subCol ? rec.fields[subCol] : '';

                    return (
                      <button
                        key={rec.id}
                        type="button"
                        onClick={() => selectRecordForPreview(idx)}
                        className={`w-full text-left px-3 py-2 flex items-start justify-between gap-2 text-xs cursor-pointer transition-colors ${
                          isFocused
                            ? 'bg-blue-600/15 border-l-2 border-l-blue-500'
                            : 'hover:bg-[var(--pm-surface)]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[10px] text-[var(--pm-text-muted)] tabular-nums">
                              #{rec.seqNumber}
                            </span>
                            <span
                              className={`truncate ${
                                isFocused ? 'font-semibold text-[var(--pm-text-strong)]' : 'text-[var(--pm-text)]'
                              }`}
                            >
                              {label}
                            </span>
                          </div>
                          {subVal && (
                            <p className="text-[10px] text-[var(--pm-text-muted)] truncate mt-0.5">
                              {subVal}
                            </p>
                          )}
                        </div>
                        <span className="font-mono text-[10px] text-[var(--pm-text-dim)] tabular-nums whitespace-nowrap shrink-0 mt-0.5">
                          F{sheetNum}·P{slotNum}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="p-2.5 border-t border-[var(--pm-border)] bg-[var(--pm-subpanel)]">
                <button
                  type="button"
                  onClick={onGoToDataList}
                  className="w-full px-2.5 py-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-xs font-medium text-blue-700 dark:text-blue-300 rounded inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5" />
                  Abrir Tabela / Excel
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="p-3 border-b border-[var(--pm-border)] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--pm-text-strong)]">
                    Posições na Folha ({activeTemplate.slots.length})
                  </span>
                  <span className="text-[11px] font-mono text-[var(--pm-text-muted)]">
                    {activeSide === 'front' ? 'Frente' : 'Verso'}
                  </span>
                </div>

                <div className="max-h-36 overflow-y-auto space-y-1 text-[11px] font-mono tabular-nums">
                  {activeTemplate.slots.map((slot) => (
                    <div
                      key={slot.index}
                      className="px-2 py-1 bg-[var(--pm-input)] border border-[var(--pm-border)] rounded flex items-center justify-between text-[var(--pm-text-soft)]"
                    >
                      <span>Pos. {slot.index}</span>
                      <span className="text-[var(--pm-text-muted)]">
                        {slot.xMm}, {slot.yMm} mm
                      </span>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleAutoSequence}
                  className="w-full px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-[11px] font-semibold text-white rounded inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ListOrdered className="w-3.5 h-3.5" />
                  Vincular Sequência ({slotsPerSheet} por folha)
                </button>

                {activeTemplate.slots.length > 1 && (
                  <button
                    type="button"
                    onClick={handleReplicateSlot1}
                    className="w-full px-2.5 py-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[11px] font-medium text-blue-700 dark:text-blue-300 rounded inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <CopyPlus className="w-3.5 h-3.5" />
                    Replicar Posição 1 na Folha
                  </button>
                )}
              </div>

              {/* Layers List */}
              <div className="flex-1 flex flex-col min-h-0">
                <div className="px-3 py-2.5 border-b border-[var(--pm-border)] flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--pm-text-strong)] inline-flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    Camadas ({activeTemplate.elements.length})
                  </span>
                </div>
                <div className="flex-1 overflow-y-auto divide-y divide-[var(--pm-border)]">
                  {[...activeTemplate.elements]
                    .sort((a, b) => b.zIndex - a.zIndex)
                    .map((el) => {
                      const selected = selectedIds.includes(el.id);
                      const resolvedSlot = resolveElementSequenceSlot(
                        el,
                        activeTemplate.elements
                      );
                      return (
                        <div
                          key={el.id}
                          className={`px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                            selected ? 'bg-blue-600/15' : 'hover:bg-[var(--pm-surface)]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={(e) =>
                              setSelectedIds(
                                e.shiftKey
                                  ? [...selectedIds, el.id]
                                  : [el.id]
                              )
                            }
                            className="flex-1 min-w-0 text-left flex items-center gap-1.5 text-[var(--pm-text)] cursor-pointer"
                          >
                            <span
                              className={`px-1 py-0.5 rounded font-mono text-[9px] shrink-0 ${
                                resolvedSlot
                                  ? 'bg-blue-600/15 text-blue-700 dark:text-blue-300 border border-blue-500/30'
                                  : 'bg-[var(--pm-input)] text-[var(--pm-text-dim)] border border-[var(--pm-border)]'
                              }`}
                            >
                              {resolvedSlot ? `${resolvedSlot}º` : 'Fixo'}
                            </span>
                            <span className="truncate">{el.name}</span>
                            {el.type === 'text' && el.linkedImageId && (
                              <Link2 className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
                            )}
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                commitChange((prev) => ({
                                  ...prev,
                                  [activeSide]: {
                                    ...prev[activeSide],
                                    elements: prev[activeSide].elements.map((item) =>
                                      item.id === el.id
                                        ? { ...item, visible: !item.visible }
                                        : item
                                    ),
                                  },
                                }))
                              }
                              aria-label={el.visible ? `Ocultar ${el.name}` : `Mostrar ${el.name}`}
                              className="p-1 text-[var(--pm-text-muted)] hover:text-[var(--pm-text-strong)] cursor-pointer"
                            >
                              {el.visible ? (
                                <Eye className="w-3 h-3" />
                              ) : (
                                <EyeOff className="w-3 h-3 text-[var(--pm-text-faint)]" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                commitChange((prev) => ({
                                  ...prev,
                                  [activeSide]: {
                                    ...prev[activeSide],
                                    elements: prev[activeSide].elements.map((item) =>
                                      item.id === el.id
                                        ? { ...item, locked: !item.locked }
                                        : item
                                    ),
                                  },
                                }))
                              }
                              aria-label={el.locked ? `Desbloquear ${el.name}` : `Bloquear ${el.name}`}
                              className="p-1 text-[var(--pm-text-muted)] hover:text-[var(--pm-text-strong)] cursor-pointer"
                            >
                              {el.locked ? (
                                <Lock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                              ) : (
                                <Unlock className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            </>
          )}
        </aside>
        )}

        {/* Center Canvas Workspace */}
        <main className="flex-1 bg-[var(--pm-workspace)] flex flex-col min-w-0 overflow-hidden">
          {/* Live Data Preview Bar */}
          <div className="px-3 py-1.5 bg-[var(--pm-subpanel)] border-b border-[var(--pm-border)] flex items-center justify-between gap-2 text-xs shrink-0 overflow-x-auto">
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setLeftCollapsed((v) => !v)}
                aria-label={leftCollapsed ? 'Mostrar painel lateral esquerdo' : 'Recolher painel lateral esquerdo'}
                title={leftCollapsed ? 'Mostrar Lista e Camadas' : 'Recolher Lista e Camadas'}
                className="p-1 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-strong)] rounded cursor-pointer"
              >
                {leftCollapsed ? (
                  <PanelLeftOpen className="w-3.5 h-3.5" />
                ) : (
                  <PanelLeftClose className="w-3.5 h-3.5" />
                )}
              </button>

              <div className="flex items-center gap-0.5 p-0.5 bg-[var(--pm-input)] border border-[var(--pm-border)] rounded">
                <button
                  type="button"
                  onClick={() => setPreviewDataMode('real')}
                  className={`px-2 py-1 rounded cursor-pointer whitespace-nowrap ${
                    previewDataMode === 'real'
                      ? 'bg-blue-600 text-white'
                      : 'text-[var(--pm-text-muted)] hover:text-[var(--pm-text-strong)]'
                  }`}
                >
                  Nomes Reais na Folha
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDataMode('tags')}
                  className={`px-2 py-1 rounded cursor-pointer whitespace-nowrap ${
                    previewDataMode === 'tags'
                      ? 'bg-blue-600 text-white'
                      : 'text-[var(--pm-text-muted)] hover:text-[var(--pm-text-strong)]'
                  }`}
                >
                  Campos {'{{}}'}
                </button>
              </div>

              {draft.records.length > 0 && (
                <div className="flex items-center gap-1 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded px-1.5 py-0.5">
                  <button
                    type="button"
                    aria-label="Registro anterior"
                    disabled={focusedRecordIndex <= 0}
                    onClick={() => selectRecordForPreview(Math.max(0, focusedRecordIndex - 1))}
                    className="p-0.5 text-[var(--pm-text-soft)] hover:text-[var(--pm-text-strong)] disabled:opacity-35 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <select
                    aria-label="Pré-visualizar registro da lista"
                    value={focusedRecordIndex}
                    onChange={(e) => selectRecordForPreview(Number(e.target.value))}
                    className="bg-transparent text-[var(--pm-text-strong)] text-xs max-w-[165px] truncate outline-none"
                  >
                    {draft.records.map((rec, idx) => (
                      <option key={rec.id} value={idx} className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]">
                        #{rec.seqNumber} · {getRecordLabel(rec)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    aria-label="Próximo registro"
                    disabled={focusedRecordIndex >= draft.records.length - 1}
                    onClick={() =>
                      selectRecordForPreview(
                        Math.min(draft.records.length - 1, focusedRecordIndex + 1)
                      )
                    }
                    className="p-0.5 text-[var(--pm-text-soft)] hover:text-[var(--pm-text-strong)] disabled:opacity-35 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {draft.records.length > 0 && (
                <label className="inline-flex items-center gap-1.5 text-[var(--pm-text-soft)] cursor-pointer whitespace-nowrap pl-0.5">
                  <input
                    type="checkbox"
                    checked={pinFocusedToSlot1}
                    onChange={(e) => setPinFocusedToSlot1(e.target.checked)}
                    className="accent-blue-600"
                  />
                  Testar na Pos. 1
                </label>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setLeftCollapsed(false);
                  setLeftTab(leftTab === 'records' ? 'layers' : 'records');
                }}
                className="px-2 py-1 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text)] rounded inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <List className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                {leftTab === 'records' ? 'Camadas' : 'Lista de Nomes'}
              </button>
              <button
                type="button"
                onClick={onGoToDataList}
                className="px-2 py-1 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-blue-700 dark:text-blue-300 rounded inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Database className="w-3.5 h-3.5" />
                Editar Lista ({draft.records.length})
              </button>
              <button
                type="button"
                onClick={() => setRightCollapsed((v) => !v)}
                aria-label={rightCollapsed ? 'Mostrar painel de propriedades' : 'Recolher painel de propriedades'}
                title={rightCollapsed ? 'Mostrar Propriedades' : 'Recolher Propriedades'}
                className="p-1 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-strong)] rounded cursor-pointer"
              >
                {rightCollapsed ? (
                  <PanelRightOpen className="w-3.5 h-3.5" />
                ) : (
                  <PanelRightClose className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto p-8 flex items-start justify-center gap-10">
            {viewMode === 'front' && renderSheetCanvas('front')}
            {viewMode === 'back' && renderSheetCanvas('back')}
            {viewMode === 'both' && (
              <div className="flex flex-wrap items-start justify-center gap-10">
                {renderSheetCanvas('front')}
                {renderSheetCanvas('back')}
              </div>
            )}
          </div>
        </main>

        {/* Right Properties Inspector */}
        {!rightCollapsed && (
        <aside className="w-76 bg-[var(--pm-panel)] border-l border-[var(--pm-border)] flex flex-col shrink-0 overflow-y-auto text-xs">
          <div className="px-4 py-3 border-b border-[var(--pm-border)] flex items-center justify-between">
            <span className="font-semibold text-[var(--pm-text-strong)]">Propriedades</span>
            <button
              type="button"
              onClick={() =>
                onUpdatePreferences({
                  ...preferences,
                  unitDisplay: preferences.unitDisplay === 'mm' ? 'cm' : 'mm',
                })
              }
              className="px-2 py-0.5 bg-[var(--pm-surface)] border border-[var(--pm-border-strong)] rounded text-[11px] font-mono text-blue-700 dark:text-blue-300 cursor-pointer"
            >
              Unidade: {preferences.unitDisplay}
            </button>
          </div>

          {selectedElements.length === 0 ? (
            <div className="p-4 space-y-4 text-[var(--pm-text-muted)]">
              <p>Selecione um elemento na folha ou na lista de camadas para editar fonte, cor, tamanho e posição.</p>
              <div className="border-t border-[var(--pm-border)] pt-3 space-y-2">
                <p className="font-semibold text-[var(--pm-text)]">
                  Fundo da Folha ({activeSide === 'front' ? 'Frente' : 'Verso'})
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Cor de fundo da página"
                    value={activeTemplate.backgroundColor || '#FFFFFF'}
                    onChange={(e) =>
                      commitChange((prev) => ({
                        ...prev,
                        [activeSide]: {
                          ...prev[activeSide],
                          backgroundColor: e.target.value,
                        },
                      }))
                    }
                    className="w-8 h-7 bg-transparent border border-[var(--pm-border-strong)] rounded cursor-pointer"
                  />
                  <span className="font-mono text-[var(--pm-text-strong)]">
                    {(activeTemplate.backgroundColor || '#FFFFFF').toUpperCase()}
                  </span>
                </div>
              </div>
              <div className="border-t border-[var(--pm-border)] pt-3 space-y-1.5 tabular-nums">
                <p className="font-semibold text-[var(--pm-text)]">Resumo da Folha</p>
                <p>
                  Formato: {draft.paper.preset} (
                  {formatUnit(effectivePaper.widthMm, unitLabel)} ×{' '}
                  {formatUnit(effectivePaper.heightMm, unitLabel)})
                </p>
                <p>
                  Orientação:{' '}
                  {draft.paper.orientation === 'landscape' ? 'Paisagem' : 'Retrato'}
                </p>
                <p>Unidades por folha: {slotsPerSheet}</p>
                <p>
                  Duplex:{' '}
                  {draft.paper.duplexFlipEdge === 'long' ? 'Borda longa' : 'Borda curta'}
                </p>
              </div>
            </div>
          ) : (
            <div className="p-4 space-y-4 text-[var(--pm-text-strong)]">
              {/* Alignment Tools */}
              <div className="space-y-1.5">
                <p className="text-[var(--pm-text-muted)] font-medium">Alinhamento na Folha</p>
                <div className="grid grid-cols-6 gap-1">
                  <button
                    type="button"
                    title="Alinhar à esquerda"
                    onClick={() =>
                      commitChange((prev) => ({
                        ...prev,
                        [activeSide]: {
                          ...prev[activeSide],
                          elements: alignElements(
                            prev[activeSide].elements,
                            selectedIds,
                            'left',
                            prev.paper
                          ),
                        },
                      }))
                    }
                    className="p-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] rounded flex justify-center cursor-pointer"
                  >
                    <AlignLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Centralizar horizontalmente"
                    onClick={() =>
                      commitChange((prev) => ({
                        ...prev,
                        [activeSide]: {
                          ...prev[activeSide],
                          elements: alignElements(
                            prev[activeSide].elements,
                            selectedIds,
                            'center',
                            prev.paper
                          ),
                        },
                      }))
                    }
                    className="p-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] rounded flex justify-center cursor-pointer"
                  >
                    <AlignCenter className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Alinhar à direita"
                    onClick={() =>
                      commitChange((prev) => ({
                        ...prev,
                        [activeSide]: {
                          ...prev[activeSide],
                          elements: alignElements(
                            prev[activeSide].elements,
                            selectedIds,
                            'right',
                            prev.paper
                          ),
                        },
                      }))
                    }
                    className="p-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] rounded flex justify-center cursor-pointer"
                  >
                    <AlignRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Alinhar ao topo"
                    onClick={() =>
                      commitChange((prev) => ({
                        ...prev,
                        [activeSide]: {
                          ...prev[activeSide],
                          elements: alignElements(
                            prev[activeSide].elements,
                            selectedIds,
                            'top',
                            prev.paper
                          ),
                        },
                      }))
                    }
                    className="p-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] rounded flex justify-center cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Alinhar à base"
                    onClick={() =>
                      commitChange((prev) => ({
                        ...prev,
                        [activeSide]: {
                          ...prev[activeSide],
                          elements: alignElements(
                            prev[activeSide].elements,
                            selectedIds,
                            'bottom',
                            prev.paper
                          ),
                        },
                      }))
                    }
                    className="p-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] rounded flex justify-center cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Duplicar seleção"
                    onClick={handleDuplicateSelected}
                    className="p-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] rounded flex justify-center cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {primarySelected && (
                <>
                  {/* Name & Slot Assignment */}
                  <div className="space-y-2 border-t border-[var(--pm-border)] pt-3">
                    <div>
                      <label className="block text-[var(--pm-text-muted)] mb-1">Nome da camada</label>
                      <input
                        type="text"
                        value={primarySelected.name}
                        onChange={(e) =>
                          updateSelectedElements((el) => ({
                            ...el,
                            name: e.target.value,
                          }))
                        }
                        className="w-full px-2 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)]"
                      />
                    </div>

                    <div>
                      <label className="block text-[var(--pm-text-muted)] mb-1">
                        Sequência na folha (qual nome recebe)
                      </label>
                      <select
                        value={
                          resolveElementSequenceSlot(
                            primarySelected,
                            activeTemplate.elements
                          ) ?? 0
                        }
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          updateSelectedElements((el) => ({
                            ...el,
                            slotIndex: val > 0 ? val : undefined,
                            ...(el.type === 'text' ? { linkedImageId: undefined } : {}),
                          }));
                        }}
                        className="w-full px-2 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)]"
                      >
                        <option value={0} className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]">
                          Elemento fixo da folha inteira
                        </option>
                        {Array.from(
                          { length: Math.max(2, slotsPerSheet + 1) },
                          (_, i) => i + 1
                        ).map((pos) => (
                          <option
                            key={pos}
                            value={pos}
                            className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]"
                          >
                            {pos}º da folha (Posição {pos} · {activeSide === 'front' ? 'Frente' : 'Verso'})
                          </option>
                        ))}
                      </select>
                      <p className="text-[10px] text-[var(--pm-text-dim)] mt-1">
                        Atualmente paginando de {slotsPerSheet} em {slotsPerSheet} por folha.
                      </p>
                    </div>

                    {primarySelected.type === 'text' && (() => {
                      const pageImages = activeTemplate.elements.filter(
                        (item): item is ImageElement => item.type === 'image'
                      );
                      if (pageImages.length === 0) return null;
                      return (
                        <div>
                          <label className="block text-[var(--pm-text-muted)] mb-1">
                            Vincular à Imagem (segue a sequência)
                          </label>
                          <select
                            value={primarySelected.linkedImageId ?? ''}
                            onChange={(e) => {
                              const imgId = e.target.value;
                              if (!imgId) {
                                updateSelectedElements((el) =>
                                  el.type === 'text' ? { ...el, linkedImageId: undefined } : el
                                );
                                return;
                              }
                              const imgIndex = pageImages.findIndex((i) => i.id === imgId);
                              const targetImg = pageImages[imgIndex];
                              const assignedSlot =
                                targetImg?.slotIndex && targetImg.slotIndex >= 1
                                  ? targetImg.slotIndex
                                  : Math.max(1, imgIndex + 1);

                              commitChange((prev) => {
                                const updated = prev[activeSide].elements.map((el) => {
                                  if (el.id === imgId && (!el.slotIndex || el.slotIndex < 1)) {
                                    return { ...el, slotIndex: assignedSlot };
                                  }
                                  if (selectedIds.includes(el.id) && el.type === 'text') {
                                    return {
                                      ...el,
                                      linkedImageId: imgId,
                                      slotIndex: assignedSlot,
                                    };
                                  }
                                  return el;
                                });
                                const nextProj: PrintProject = {
                                  ...prev,
                                  [activeSide]: {
                                    ...prev[activeSide],
                                    elements: updated,
                                  },
                                };
                                return {
                                  ...nextProj,
                                  activeBatchSize: Math.max(
                                    nextProj.activeBatchSize,
                                    getEffectiveSlotsPerSheet(nextProj)
                                  ),
                                };
                              });
                            }}
                            className="w-full px-2 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)]"
                          >
                            <option value="" className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]">
                              Sem vínculo direto (usar posição acima)
                            </option>
                            {pageImages.map((img, idx) => (
                              <option
                                key={img.id}
                                value={img.id}
                                className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]"
                              >
                                {img.name} ({img.slotIndex ? `${img.slotIndex}º da folha` : `${idx + 1}º`})
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Coordinates & Dimensions */}
                  <div className="grid grid-cols-2 gap-2 border-t border-[var(--pm-border)] pt-3 tabular-nums">
                    <div>
                      <label className="block text-[var(--pm-text-muted)] mb-1">X ({unitLabel})</label>
                      <input
                        type="number"
                        step="0.5"
                        value={toDisplayUnit(primarySelected.xMm)}
                        onChange={(e) =>
                          updateSelectedElements((el) => ({
                            ...el,
                            xMm: fromDisplayUnit(Number(e.target.value) || 0),
                          }))
                        }
                        className="w-full px-2 py-1 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[var(--pm-text-muted)] mb-1">Y ({unitLabel})</label>
                      <input
                        type="number"
                        step="0.5"
                        value={toDisplayUnit(primarySelected.yMm)}
                        onChange={(e) =>
                          updateSelectedElements((el) => ({
                            ...el,
                            yMm: fromDisplayUnit(Number(e.target.value) || 0),
                          }))
                        }
                        className="w-full px-2 py-1 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[var(--pm-text-muted)] mb-1">Largura ({unitLabel})</label>
                      <input
                        type="number"
                        step="0.5"
                        min={1}
                        value={toDisplayUnit(primarySelected.widthMm)}
                        onChange={(e) =>
                          updateSelectedElements((el) => ({
                            ...el,
                            widthMm: Math.max(2, fromDisplayUnit(Number(e.target.value) || 10)),
                          }))
                        }
                        className="w-full px-2 py-1 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[var(--pm-text-muted)] mb-1">Altura ({unitLabel})</label>
                      <input
                        type="number"
                        step="0.5"
                        min={1}
                        value={toDisplayUnit(primarySelected.heightMm)}
                        onChange={(e) =>
                          updateSelectedElements((el) => ({
                            ...el,
                            heightMm: Math.max(2, fromDisplayUnit(Number(e.target.value) || 10)),
                          }))
                        }
                        className="w-full px-2 py-1 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[var(--pm-text-muted)] mb-1">Rotação (°)</label>
                      <input
                        type="number"
                        step="1"
                        value={primarySelected.rotation}
                        onChange={(e) =>
                          updateSelectedElements((el) => ({
                            ...el,
                            rotation: Number(e.target.value) || 0,
                          }))
                        }
                        className="w-full px-2 py-1 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[var(--pm-text-muted)] mb-1">Opacidade (%)</label>
                      <input
                        type="number"
                        min={5}
                        max={100}
                        value={Math.round(primarySelected.opacity * 100)}
                        onChange={(e) =>
                          updateSelectedElements((el) => ({
                            ...el,
                            opacity: Math.min(1, Math.max(0.05, (Number(e.target.value) || 100) / 100)),
                          }))
                        }
                        className="w-full px-2 py-1 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)]"
                      />
                    </div>
                  </div>

                  {/* Text Specific Properties */}
                  {primarySelected.type === 'text' && (
                    <div className="space-y-3 border-t border-[var(--pm-border)] pt-3">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[var(--pm-text-strong)]">Texto e Dados</span>
                        <label className="inline-flex items-center gap-1.5 text-[var(--pm-text-soft)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={primarySelected.isDynamic}
                            onChange={(e) =>
                              updateSelectedElements((el) =>
                                el.type === 'text'
                                  ? {
                                      ...el,
                                      isDynamic: e.target.checked,
                                      boundColumn:
                                        el.boundColumn || draft.columns[0]?.name,
                                    }
                                  : el
                              )
                            }
                            className="accent-blue-600"
                          />
                          Campo dinâmico
                        </label>
                      </div>

                      {primarySelected.isDynamic ? (
                        <div>
                          <label className="block text-[var(--pm-text-muted)] mb-1">
                            Coluna da lista vinculada
                          </label>
                          <select
                            value={primarySelected.boundColumn ?? ''}
                            onChange={(e) =>
                              updateSelectedElements((el) =>
                                el.type === 'text'
                                  ? {
                                      ...el,
                                      boundColumn: e.target.value,
                                      text: `{{${e.target.value}}}`,
                                    }
                                  : el
                              )
                            }
                            className="w-full px-2 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)]"
                          >
                            <option value="NUMERO_SEQUENCIAL" className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]">NUMERO_SEQUENCIAL (#)</option>
                            {draft.columns.map((col) => (
                              <option key={col.id} value={col.name} className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]">
                                {col.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <div>
                          <label className="block text-[var(--pm-text-muted)] mb-1">
                            Conteúdo (aceita {'{{COLUNA}}'})
                          </label>
                          <textarea
                            rows={3}
                            value={primarySelected.text}
                            onChange={(e) =>
                              updateSelectedElements((el) =>
                                el.type === 'text' ? { ...el, text: e.target.value } : el
                              )
                            }
                            className="w-full px-2 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)]"
                          />
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {draft.columns.map((col) => (
                              <button
                                key={col.id}
                                type="button"
                                onClick={() =>
                                  updateSelectedElements((el) =>
                                    el.type === 'text'
                                      ? { ...el, text: `${el.text}{{${col.name}}}` }
                                      : el
                                  )
                                }
                                className="px-1.5 py-0.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] rounded font-mono text-[10px] text-blue-700 dark:text-blue-300 cursor-pointer"
                              >
                                +{col.name}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[var(--pm-text-muted)] mb-1">Fonte</label>
                          <select
                            value={primarySelected.fontFamily}
                            onChange={(e) =>
                              updateSelectedElements((el) =>
                                el.type === 'text'
                                  ? {
                                      ...el,
                                      fontFamily: e.target.value as TextElement['fontFamily'],
                                    }
                                  : el
                              )
                            }
                            className="w-full px-2 py-1 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)]"
                          >
                            <option value="Helvetica" className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]">Sans-Serif (Helvetica)</option>
                            <option value="TimesRoman" className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]">Serif (Times)</option>
                            <option value="Courier" className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]">Monospace (Courier)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[var(--pm-text-muted)] mb-1">Tamanho (pt)</label>
                          <input
                            type="number"
                            min={4}
                            max={120}
                            value={primarySelected.fontSizePt}
                            onChange={(e) =>
                              updateSelectedElements((el) =>
                                el.type === 'text'
                                  ? {
                                      ...el,
                                      fontSizePt: Math.max(4, Number(e.target.value) || 12),
                                    }
                                  : el
                              )
                            }
                            className="w-full px-2 py-1 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)] tabular-nums"
                          />
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          aria-label="Cor do texto"
                          value={primarySelected.color}
                          onChange={(e) =>
                            updateSelectedElements((el) =>
                              el.type === 'text' ? { ...el, color: e.target.value } : el
                            )
                          }
                          className="w-8 h-7 bg-transparent border border-[var(--pm-border-strong)] rounded cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateSelectedElements((el) =>
                              el.type === 'text' ? { ...el, bold: !el.bold } : el
                            )
                          }
                          className={`px-2.5 py-1 border rounded font-bold cursor-pointer ${
                            primarySelected.bold
                              ? 'bg-blue-600 border-blue-500 text-white'
                              : 'bg-[var(--pm-surface)] border-[var(--pm-border-strong)] text-[var(--pm-text-soft)]'
                          }`}
                        >
                          N
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateSelectedElements((el) =>
                              el.type === 'text' ? { ...el, italic: !el.italic } : el
                            )
                          }
                          className={`px-2.5 py-1 border rounded italic cursor-pointer ${
                            primarySelected.italic
                              ? 'bg-blue-600 border-blue-500 text-white'
                              : 'bg-[var(--pm-surface)] border-[var(--pm-border-strong)] text-[var(--pm-text-soft)]'
                          }`}
                        >
                          I
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateSelectedElements((el) =>
                              el.type === 'text' ? { ...el, underline: !el.underline } : el
                            )
                          }
                          className={`px-2.5 py-1 border rounded underline cursor-pointer ${
                            primarySelected.underline
                              ? 'bg-blue-600 border-blue-500 text-white'
                              : 'bg-[var(--pm-surface)] border-[var(--pm-border-strong)] text-[var(--pm-text-soft)]'
                          }`}
                        >
                          S
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[var(--pm-text-muted)] mb-1">Alinh. Horiz.</label>
                          <select
                            value={primarySelected.align}
                            onChange={(e) =>
                              updateSelectedElements((el) =>
                                el.type === 'text'
                                  ? { ...el, align: e.target.value as TextElement['align'] }
                                  : el
                              )
                            }
                            className="w-full px-2 py-1 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)]"
                          >
                            <option value="left" className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]">Esquerda</option>
                            <option value="center" className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]">Centro</option>
                            <option value="right" className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]">Direita</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[var(--pm-text-muted)] mb-1">Alinh. Vert.</label>
                          <select
                            value={primarySelected.verticalAlign}
                            onChange={(e) =>
                              updateSelectedElements((el) =>
                                el.type === 'text'
                                  ? {
                                      ...el,
                                      verticalAlign: e.target
                                        .value as TextElement['verticalAlign'],
                                    }
                                  : el
                              )
                            }
                            className="w-full px-2 py-1 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)]"
                          >
                            <option value="top" className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]">Topo</option>
                            <option value="middle" className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]">Meio</option>
                            <option value="bottom" className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]">Base</option>
                          </select>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="flex items-center gap-2 text-[var(--pm-text-soft)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={primarySelected.wrapText}
                            onChange={(e) =>
                              updateSelectedElements((el) =>
                                el.type === 'text' ? { ...el, wrapText: e.target.checked } : el
                              )
                            }
                            className="accent-blue-600"
                          />
                          Quebra automática de linha
                        </label>
                        <label className="flex items-center gap-2 text-[var(--pm-text-soft)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={primarySelected.autoShrink}
                            onChange={(e) =>
                              updateSelectedElements((el) =>
                                el.type === 'text'
                                  ? { ...el, autoShrink: e.target.checked }
                                  : el
                              )
                            }
                            className="accent-blue-600"
                          />
                          Ajuste automático de fonte (textos longos)
                        </label>
                      </div>
                    </div>
                  )}

                  {/* Image Specific Properties */}
                  {primarySelected.type === 'image' && (() => {
                    const selectedAsset = draft.assets.find(
                      (a) => a.id === primarySelected.assetId
                    );
                    const dpiX =
                      selectedAsset?.widthPx && primarySelected.widthMm > 0
                        ? Math.round(selectedAsset.widthPx / (primarySelected.widthMm / 25.4))
                        : null;
                    const dpiY =
                      selectedAsset?.heightPx && primarySelected.heightMm > 0
                        ? Math.round(selectedAsset.heightPx / (primarySelected.heightMm / 25.4))
                        : null;
                    const effectiveDpi =
                      dpiX !== null && dpiY !== null ? Math.min(dpiX, dpiY) : null;

                    return (
                      <div className="space-y-3 border-t border-[var(--pm-border)] pt-3">
                        <p className="font-semibold text-[var(--pm-text-strong)]">Arte / Imagem</p>

                        {selectedAsset && (
                          <div className="p-2.5 bg-[var(--pm-input)] border border-[var(--pm-border)] rounded space-y-1 tabular-nums text-[11px]">
                            <div className="flex items-center justify-between text-[var(--pm-text-soft)]">
                              <span>Resolução original:</span>
                              <span className="font-mono text-[var(--pm-text-strong)]">
                                {selectedAsset.widthPx && selectedAsset.heightPx
                                  ? `${selectedAsset.widthPx} × ${selectedAsset.heightPx} px`
                                  : 'PDF Vetorial / Original'}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[var(--pm-text-muted)]">
                              <span>Arquivo:</span>
                              <span className="font-mono">
                                {selectedAsset.sizeBytes >= 1024 * 1024
                                  ? `${(selectedAsset.sizeBytes / (1024 * 1024)).toFixed(2)} MB`
                                  : `${Math.max(1, Math.round(selectedAsset.sizeBytes / 1024))} KB`}
                              </span>
                            </div>
                            {effectiveDpi !== null && (
                              <div className="flex items-center justify-between">
                                <span className="text-[var(--pm-text-muted)]">Densidade na impressão:</span>
                                <span
                                  className={`font-mono font-semibold ${
                                    effectiveDpi >= 300
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : effectiveDpi >= 150
                                      ? 'text-blue-700 dark:text-blue-400'
                                      : 'text-amber-700 dark:text-amber-400'
                                  }`}
                                >
                                  ~{effectiveDpi} DPI
                                </span>
                              </div>
                            )}
                            <p className="text-[10px] text-emerald-700 dark:text-emerald-400 pt-1">
                              Qualidade original preservada sem compressão no PDF.
                            </p>
                          </div>
                        )}

                        <div>
                          <label className="block text-[var(--pm-text-muted)] mb-1">Modo de ajuste</label>
                          <select
                            value={primarySelected.fitMode}
                            onChange={(e) =>
                              updateSelectedElements((el) =>
                                el.type === 'image'
                                  ? {
                                      ...el,
                                      fitMode: e.target.value as ImageElement['fitMode'],
                                    }
                                  : el
                              )
                            }
                            className="w-full px-2 py-1.5 bg-[var(--pm-input)] border border-[var(--pm-border-strong)] rounded text-[var(--pm-text-strong)]"
                          >
                            <option value="contain" className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]">Ajustar à área (Conter)</option>
                            <option value="cover" className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]">Preencher área (Cobrir)</option>
                            <option value="fill" className="bg-[var(--pm-panel)] text-[var(--pm-text-strong)]">Esticar exato</option>
                          </select>
                        </div>

                        <label className="flex items-center gap-2 text-[var(--pm-text-soft)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={primarySelected.keepAspectRatio}
                            onChange={(e) =>
                              updateSelectedElements((el) =>
                                el.type === 'image'
                                  ? { ...el, keepAspectRatio: e.target.checked }
                                  : el
                              )
                            }
                            className="accent-blue-600"
                          />
                          Manter proporção ao redimensionar
                        </label>

                        {selectedAsset?.widthPx && selectedAsset?.heightPx && (
                          <button
                            type="button"
                            onClick={() =>
                              updateSelectedElements((el) =>
                                el.type === 'image'
                                  ? {
                                      ...el,
                                      heightMm: Number(
                                        (
                                          (el.widthMm * selectedAsset.heightPx!) /
                                          selectedAsset.widthPx!
                                        ).toFixed(2)
                                      ),
                                    }
                                  : el
                              )
                            }
                            className="w-full px-2.5 py-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-blue-700 dark:text-blue-300 rounded cursor-pointer"
                          >
                            Restaurar Proporção Original
                          </button>
                        )}

                        <div className="p-2.5 bg-[var(--pm-input)] border border-[var(--pm-border)] rounded space-y-2">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-[var(--pm-text-muted)]">Textos vinculados:</span>
                            <span className="font-mono text-[var(--pm-text-strong)]">
                              {
                                activeTemplate.elements.filter(
                                  (item) =>
                                    item.type === 'text' &&
                                    (item.linkedImageId === primarySelected.id ||
                                      (primarySelected.slotIndex &&
                                        item.slotIndex === primarySelected.slotIndex))
                                ).length
                              }
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleInsertText(primarySelected)}
                            className="w-full px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            Criar Texto vinculado a esta Imagem
                          </button>
                        </div>

                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              updateSelectedElements((el) => ({
                                ...el,
                                rotation: (el.rotation + 90) % 360,
                              }))
                            }
                            className="flex-1 px-2.5 py-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-strong)] rounded inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <RotateCw className="w-3.5 h-3.5" />
                            Girar 90°
                          </button>
                          <button
                            type="button"
                            onClick={() => replaceImageInputRef.current?.click()}
                            className="flex-1 px-2.5 py-1.5 bg-[var(--pm-surface)] hover:bg-[var(--pm-hover)] border border-[var(--pm-border-strong)] text-[var(--pm-text-strong)] rounded cursor-pointer"
                          >
                            Substituir
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Delete Selected */}
                  <div className="border-t border-[var(--pm-border)] pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        commitChange((prev) => ({
                          ...prev,
                          [activeSide]: {
                            ...prev[activeSide],
                            elements: prev[activeSide].elements.filter(
                              (el) => !selectedIds.includes(el.id) || el.locked
                            ),
                          },
                        }));
                        setSelectedIds([]);
                      }}
                      className="w-full px-3 py-1.5 bg-red-50 dark:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-900/60 border border-red-300 dark:border-red-800/70 text-red-700 dark:text-red-300 rounded inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Excluir Elemento Selecionado
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </aside>
        )}
      </div>

      {showDistributionModal && (
        <AutoDistributionModal
          paper={draft.paper}
          distribution={draft.distribution}
          recordsCount={draft.records.length}
          onApply={handleApplyDistribution}
          onClose={() => setShowDistributionModal(false)}
        />
      )}

      {showPaperModal && (
        <PaperSettingsModal
          paper={draft.paper}
          onSave={handleApplyPaperSettings}
          onClose={() => setShowPaperModal(false)}
        />
      )}
    </div>
  );
};
