import {
  A4_HEIGHT_MM,
  A4_WIDTH_MM,
  calculateAutoDistribution,
  computeBackSlotsFromFront,
  replicateSlotElementsAcrossSheet,
} from '../engine/layoutEngine';
import { importRowsIntoProject } from '../engine/dataManager';
import type {
  CanvasElement,
  LayoutDistributionConfig,
  PaperConfig,
  PrintProject,
} from '../types/printMaster';

export function sanitizeFolderName(name: string): string {
  const cleaned = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || `Projeto_${Date.now()}`;
}

export function createDefaultPaper(
  orientation: 'portrait' | 'landscape' = 'portrait',
  preset: PaperConfig['preset'] = 'A4'
): PaperConfig {
  const dims =
    preset === 'A5'
      ? { w: 148, h: 210 }
      : preset === 'Carta'
      ? { w: 215.9, h: 279.4 }
      : { w: A4_WIDTH_MM, h: A4_HEIGHT_MM };

  return {
    preset,
    widthMm: dims.w,
    heightMm: dims.h,
    orientation,
    marginTopMm: 10,
    marginBottomMm: 10,
    marginLeftMm: 10,
    marginRightMm: 10,
    nonPrintableMarginMm: 4,
    bleedMm: 0,
    duplexFlipEdge: 'long',
    mirrorBackHorizontally: false,
    showRegistrationMarks: true,
  };
}

export function createBlankProject(
  name: string,
  materialType = 'Material Gráfico',
  options: {
    orientation?: 'portrait' | 'landscape';
    preset?: PaperConfig['preset'];
    unitWidthMm?: number;
    unitHeightMm?: number;
    columns?: number;
    rows?: number;
    mode?: 'auto' | 'manual';
  } = {}
): PrintProject {
  const now = new Date().toISOString();
  const paper = createDefaultPaper(
    options.orientation ?? 'portrait',
    options.preset ?? 'A4'
  );
  const distribution: LayoutDistributionConfig = {
    mode: options.mode ?? 'auto',
    columns: options.columns ?? 2,
    rows: options.rows ?? 2,
    unitWidthMm: options.unitWidthMm ?? 90,
    unitHeightMm: options.unitHeightMm ?? 130,
    gapXMm: 6,
    gapYMm: 6,
    totalUnitsTarget: 0,
    respectPrintableArea: true,
  };
  const distRes = calculateAutoDistribution(paper, distribution, 4);
  const backSlots = computeBackSlotsFromFront(distRes.slots, paper);
  const firstSlot = distRes.slots[0];

  const initialFrontElements: CanvasElement[] = firstSlot
    ? replicateSlotElementsAcrossSheet(
        [
          {
            id: `txt_init_${Date.now()}`,
            name: 'Nome Principal',
            type: 'text',
            side: 'front',
            slotIndex: 1,
            xMm: Number((firstSlot.xMm + 6).toFixed(2)),
            yMm: Number((firstSlot.yMm + firstSlot.heightMm * 0.4).toFixed(2)),
            widthMm: Number(Math.max(20, firstSlot.widthMm - 12).toFixed(2)),
            heightMm: 16,
            rotation: 0,
            opacity: 1,
            locked: false,
            visible: true,
            zIndex: 1,
            text: '{{NOME}}',
            isDynamic: true,
            boundColumn: 'NOME',
            fontFamily: 'Helvetica',
            fontSizePt: 16,
            color: '#0F172A',
            bold: true,
            italic: false,
            underline: false,
            align: 'center',
            verticalAlign: 'middle',
            wrapText: true,
            autoShrink: true,
            minFontSizePt: 8,
            letterSpacing: 0,
            paddingMm: 1,
          },
        ],
        distRes.slots,
        1
      )
    : [];

  const initialSample = importRowsIntoProject(
    [
      {
        NOME: 'Exemplo de Nome na Folha',
        ORGANIZACAO: 'Instituição / Empresa',
        FUNCAO: 'Participante',
      },
    ],
    [
      { id: 'col_nome', name: 'NOME', type: 'text' },
      { id: 'col_org', name: 'ORGANIZACAO', type: 'text' },
      { id: 'col_funcao', name: 'FUNCAO', type: 'text' },
    ],
    1
  );

  return {
    id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim() || 'Novo Projeto',
    folderName: sanitizeFolderName(name),
    materialType,
    createdAt: now,
    updatedAt: now,
    archived: false,
    paper,
    distribution: {
      ...distribution,
      columns: distRes.columns,
      rows: distRes.rows,
      unitWidthMm: distRes.unitWidthMm,
      unitHeightMm: distRes.unitHeightMm,
    },
    front: {
      backgroundColor: '#FFFFFF',
      elements: initialFrontElements,
      slots: distRes.slots,
    },
    back: {
      backgroundColor: '#FFFFFF',
      elements: [],
      slots: backSlots,
    },
    columns: initialSample.columns,
    records: initialSample.newRecords,
    nextSeqNumber: initialSample.nextSeqNumber,
    nextBatchNumber: 1,
    assets: [],
    history: [],
    activeBatchSize: distRes.perSheet,
  };
}

export function createSeedDemoProject(): PrintProject {
  const now = new Date().toISOString();
  const paper = createDefaultPaper('portrait', 'A4');
  const distribution: LayoutDistributionConfig = {
    mode: 'auto',
    columns: 2,
    rows: 2,
    unitWidthMm: 90,
    unitHeightMm: 130,
    gapXMm: 6,
    gapYMm: 6,
    totalUnitsTarget: 0,
    respectPrintableArea: true,
  };

  const dist = calculateAutoDistribution(paper, distribution, 6);
  const frontSlots = dist.slots;
  const backSlots = computeBackSlotsFromFront(frontSlots, paper);
  const s1 = frontSlots[0];
  const b1 = backSlots[0];

  const frontSlot1Elements: CanvasElement[] = [
    {
      id: 'el_front_header',
      name: 'Cabeçalho Evento',
      type: 'text',
      side: 'front',
      slotIndex: 1,
      xMm: s1.xMm + 6,
      yMm: s1.yMm + 10,
      widthMm: s1.widthMm - 12,
      heightMm: 10,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      zIndex: 1,
      text: 'CONGRESSO TÉCNICO 2026',
      isDynamic: false,
      fontFamily: 'Helvetica',
      fontSizePt: 10,
      color: '#1D4ED8',
      bold: true,
      italic: false,
      underline: false,
      align: 'center',
      verticalAlign: 'middle',
      wrapText: true,
      autoShrink: true,
      minFontSizePt: 7,
      letterSpacing: 1,
      paddingMm: 1,
    },
    {
      id: 'el_front_nome',
      name: 'Nome Participante',
      type: 'text',
      side: 'front',
      slotIndex: 1,
      xMm: s1.xMm + 6,
      yMm: s1.yMm + 42,
      widthMm: s1.widthMm - 12,
      heightMm: 22,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      zIndex: 2,
      text: '{{NOME}}',
      isDynamic: true,
      boundColumn: 'NOME',
      fontFamily: 'Helvetica',
      fontSizePt: 18,
      color: '#0F172A',
      bold: true,
      italic: false,
      underline: false,
      align: 'center',
      verticalAlign: 'middle',
      wrapText: true,
      autoShrink: true,
      minFontSizePt: 10,
      letterSpacing: 0,
      paddingMm: 1.5,
    },
    {
      id: 'el_front_cargo',
      name: 'Cargo / Função',
      type: 'text',
      side: 'front',
      slotIndex: 1,
      xMm: s1.xMm + 6,
      yMm: s1.yMm + 68,
      widthMm: s1.widthMm - 12,
      heightMm: 12,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      zIndex: 3,
      text: '{{CARGO}}',
      isDynamic: true,
      boundColumn: 'CARGO',
      fontFamily: 'Helvetica',
      fontSizePt: 11,
      color: '#334155',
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
    },
    {
      id: 'el_front_empresa',
      name: 'Empresa / Instituição',
      type: 'text',
      side: 'front',
      slotIndex: 1,
      xMm: s1.xMm + 6,
      yMm: s1.yMm + 84,
      widthMm: s1.widthMm - 12,
      heightMm: 12,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      zIndex: 4,
      text: '{{EMPRESA}}',
      isDynamic: true,
      boundColumn: 'EMPRESA',
      fontFamily: 'Helvetica',
      fontSizePt: 10,
      color: '#475569',
      bold: true,
      italic: false,
      underline: false,
      align: 'center',
      verticalAlign: 'middle',
      wrapText: true,
      autoShrink: true,
      minFontSizePt: 7,
      letterSpacing: 0,
      paddingMm: 1,
    },
    {
      id: 'el_front_codigo',
      name: 'Credencial Nº',
      type: 'text',
      side: 'front',
      slotIndex: 1,
      xMm: s1.xMm + 6,
      yMm: s1.yMm + 110,
      widthMm: s1.widthMm - 12,
      heightMm: 10,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      zIndex: 5,
      text: 'CRED. #{{NUMERO}} · {{SETOR}}',
      isDynamic: false,
      fontFamily: 'Courier',
      fontSizePt: 9,
      color: '#1E293B',
      bold: true,
      italic: false,
      underline: false,
      align: 'center',
      verticalAlign: 'middle',
      wrapText: false,
      autoShrink: true,
      minFontSizePt: 7,
      letterSpacing: 0.5,
      paddingMm: 1,
    },
  ];

  const backSlot1Elements: CanvasElement[] = [
    {
      id: 'el_back_titulo',
      name: 'Título Verso',
      type: 'text',
      side: 'back',
      slotIndex: 1,
      xMm: b1.xMm + 8,
      yMm: b1.yMm + 16,
      widthMm: b1.widthMm - 16,
      heightMm: 12,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      zIndex: 1,
      text: 'IDENTIFICAÇÃO OFICIAL — VERSO',
      isDynamic: false,
      fontFamily: 'Helvetica',
      fontSizePt: 10,
      color: '#0F172A',
      bold: true,
      italic: false,
      underline: false,
      align: 'center',
      verticalAlign: 'middle',
      wrapText: true,
      autoShrink: true,
      minFontSizePt: 7,
      letterSpacing: 0.4,
      paddingMm: 1,
    },
    {
      id: 'el_back_regras',
      name: 'Instruções de Acesso',
      type: 'text',
      side: 'back',
      slotIndex: 1,
      xMm: b1.xMm + 8,
      yMm: b1.yMm + 38,
      widthMm: b1.widthMm - 16,
      heightMm: 42,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      zIndex: 2,
      text: 'Uso pessoal e intransferível.\nApresente este documento na recepção e nos auditórios credenciados.\n\nPortador: {{NOME}}\nSetor: {{SETOR}}',
      isDynamic: false,
      fontFamily: 'Helvetica',
      fontSizePt: 9,
      color: '#334155',
      bold: false,
      italic: false,
      underline: false,
      align: 'center',
      verticalAlign: 'top',
      wrapText: true,
      autoShrink: true,
      minFontSizePt: 7,
      letterSpacing: 0,
      paddingMm: 2,
    },
    {
      id: 'el_back_rodape',
      name: 'Código Verso',
      type: 'text',
      side: 'back',
      slotIndex: 1,
      xMm: b1.xMm + 8,
      yMm: b1.yMm + 106,
      widthMm: b1.widthMm - 16,
      heightMm: 10,
      rotation: 0,
      opacity: 1,
      locked: false,
      visible: true,
      zIndex: 3,
      text: 'REGISTRO #{{NUMERO}}',
      isDynamic: false,
      fontFamily: 'Courier',
      fontSizePt: 9,
      color: '#64748B',
      bold: true,
      italic: false,
      underline: false,
      align: 'center',
      verticalAlign: 'middle',
      wrapText: false,
      autoShrink: true,
      minFontSizePt: 7,
      letterSpacing: 0.5,
      paddingMm: 1,
    },
  ];

  const imported = importRowsIntoProject(
    [
      {
        NOME: 'Mariana Oliveira Costa',
        CARGO: 'Coordenadora de Produção',
        EMPRESA: 'Gráfica Paulista Ltda.',
        SETOR: 'PALCO A',
      },
      {
        NOME: 'Rafael Henrique Santos',
        CARGO: 'Diretor de Operações',
        EMPRESA: 'Editora Horizonte',
        SETOR: 'VIP',
      },
      {
        NOME: 'Camila Ferreira Almeida',
        CARGO: 'Designer Editorial',
        EMPRESA: 'Estúdio Tipográfico Sul',
        SETOR: 'OFICINAS',
      },
      {
        NOME: 'Thiago Mendes Barbosa',
        CARGO: 'Engenheiro Gráfico',
        EMPRESA: 'Impressão Digital BR',
        SETOR: 'PALCO A',
      },
      {
        NOME: 'Juliana Ribeiro Nogueira',
        CARGO: 'Gerente de Suprimentos',
        EMPRESA: 'Papelaria Central S.A.',
        SETOR: 'EXPO',
      },
      {
        NOME: 'Eduardo Lima Vasconcelos',
        CARGO: 'Consultor de Acabamento',
        EMPRESA: 'Prepress Brasil',
        SETOR: 'VIP',
      },
    ],
    [],
    1
  );

  return {
    id: 'proj_demo_credenciais_2026',
    name: 'Credenciais — Congresso Técnico 2026',
    folderName: 'Credenciais_Congresso_Tecnico_2026',
    materialType: 'Credenciais Frente e Verso (4 por folha A4)',
    createdAt: now,
    updatedAt: now,
    archived: false,
    paper,
    distribution: {
      ...distribution,
      columns: dist.columns,
      rows: dist.rows,
      unitWidthMm: dist.unitWidthMm,
      unitHeightMm: dist.unitHeightMm,
    },
    front: {
      backgroundColor: '#FFFFFF',
      slots: frontSlots,
      elements: replicateSlotElementsAcrossSheet(frontSlot1Elements, frontSlots, 1),
    },
    back: {
      backgroundColor: '#FFFFFF',
      slots: backSlots,
      elements: replicateSlotElementsAcrossSheet(backSlot1Elements, backSlots, 1),
    },
    columns: imported.columns,
    records: imported.newRecords,
    nextSeqNumber: imported.nextSeqNumber,
    nextBatchNumber: 1,
    assets: [],
    history: [],
    activeBatchSize: 4,
  };
}
