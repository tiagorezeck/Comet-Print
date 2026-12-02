export type PrintStatus =
  | 'PENDENTE'
  | 'PDF GERADO'
  | 'ENVIADO PARA IMPRESSÃO'
  | 'IMPRESSO CONFIRMADO'
  | 'ERRO';

export type PageSide = 'front' | 'back';
export type PaperOrientation = 'portrait' | 'landscape';
export type PaperPreset = 'A4' | 'A5' | 'Carta' | 'Personalizado';
export type DuplexFlipEdge = 'long' | 'short';
export type PdfCategory = 'Frente' | 'Verso' | 'Completos' | 'Reimpressao';

export interface PaperConfig {
  preset: PaperPreset;
  widthMm: number;
  heightMm: number;
  orientation: PaperOrientation;
  marginTopMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  marginRightMm: number;
  nonPrintableMarginMm: number;
  bleedMm: number;
  duplexFlipEdge: DuplexFlipEdge;
  mirrorBackHorizontally: boolean;
  showRegistrationMarks: boolean;
}

export interface LayoutDistributionConfig {
  mode: 'auto' | 'manual';
  columns: number;
  rows: number;
  unitWidthMm: number;
  unitHeightMm: number;
  gapXMm: number;
  gapYMm: number;
  totalUnitsTarget: number;
  respectPrintableArea: boolean;
}

export interface SlotBox {
  index: number; // 1-based position index (Posição 1, Posição 2...)
  row: number;
  col: number;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

export interface CropRect {
  xPercent: number; // 0..100
  yPercent: number; // 0..100
  widthPercent: number; // 1..100
  heightPercent: number; // 1..100
}

export interface BaseElement {
  id: string;
  name: string;
  side: PageSide;
  /** When assigned to a slot (1..N), coordinates are still stored in physical sheet mm */
  slotIndex?: number;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotation: number;
  opacity: number; // 0..1
  locked: boolean;
  visible: boolean;
  zIndex: number;
}

export interface ImageElement extends BaseElement {
  type: 'image';
  assetId: string;
  relativePath: string; // e.g., Imagens/fundo.png or Documentos/arte.pdf
  fitMode: 'contain' | 'cover' | 'fill';
  keepAspectRatio: boolean;
  crop?: CropRect;
}

export interface TextElement extends BaseElement {
  type: 'text';
  /** Optional direct link to an ImageElement; follows that image's sheet sequence slot */
  linkedImageId?: string;
  text: string;
  isDynamic: boolean;
  boundColumn?: string;
  fontFamily: 'Helvetica' | 'TimesRoman' | 'Courier';
  fontSizePt: number;
  color: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  align: 'left' | 'center' | 'right';
  verticalAlign: 'top' | 'middle' | 'bottom';
  wrapText: boolean;
  autoShrink: boolean;
  minFontSizePt: number;
  letterSpacing: number;
  paddingMm: number;
}

export type CanvasElement = ImageElement | TextElement;

export interface PageTemplate {
  backgroundColor: string;
  elements: CanvasElement[];
  slots: SlotBox[];
}

export interface DataColumn {
  id: string;
  name: string;
  type: 'text' | 'number' | 'date';
}

export interface RecordPrintEvent {
  id: string;
  timestamp: string;
  batchNumber: number;
  status: PrintStatus;
  pdfFileName?: string;
  isReprint: boolean;
  note?: string;
}

export interface DataRecord {
  id: string;
  seqNumber: number;
  fields: Record<string, string>;
  status: PrintStatus;
  createdAt: string;
  printHistory: RecordPrintEvent[];
  reprintCount: number;
}

export interface HistoryEntry {
  id: string;
  date: string;
  time: string;
  projectId: string;
  projectName: string;
  batchNumber: number;
  recordIds: string[];
  recordNumbers: number[];
  sheetCount: number;
  pageCount: number;
  pdfFileName: string;
  pdfCategory: PdfCategory;
  status: PrintStatus;
  isReprint: boolean;
  occurrences: string;
}

export interface ProjectAsset {
  id: string;
  fileName: string;
  relativePath: string;
  mimeType: string;
  sizeBytes: number;
  widthPx?: number;
  heightPx?: number;
  kind: 'image' | 'pdf';
  /** Runtime preview URL (object URL or data URL); binary itself persists locally */
  previewUrl?: string;
}

export interface PrintProject {
  id: string;
  name: string;
  folderName: string;
  materialType: string;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
  paper: PaperConfig;
  distribution: LayoutDistributionConfig;
  front: PageTemplate;
  back: PageTemplate;
  columns: DataColumn[];
  records: DataRecord[];
  nextSeqNumber: number;
  nextBatchNumber: number;
  assets: ProjectAsset[];
  history: HistoryEntry[];
  activeBatchSize: number;
}

export type StorageBackendMode = 'fs-access' | 'indexeddb-local';

export interface WorkspacePreferences {
  mode: StorageBackendMode;
  rootFolderName: string;
  unitDisplay: 'mm' | 'cm';
  showGrid: boolean;
  gridSizeMm: number;
  showRulers: boolean;
  showGuides: boolean;
  snapToGrid: boolean;
  defaultBatchSize: number;
  theme?: 'dark' | 'light';
}

export type AppSection =
  | 'dashboard'
  | 'editor'
  | 'data'
  | 'print-central'
  | 'history'
  | 'backup';
