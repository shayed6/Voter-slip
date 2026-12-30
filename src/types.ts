export type WorkspaceTab = "ocr" | "voters" | "slips";

export type SlipLayout = "1" | "2" | "3" | "4";

export type QrMode = "off" | "voter" | "custom";

export type WatermarkMode = "off" | "symbol" | "photo" | "custom" | "text";

export type BorderPattern =
  | "none"
  | "solid"
  | "double"
  | "dashed"
  | "dashed-wide"
  | "dashed-fine"
  | "dotted"
  | "dotted-dense";

export type CutMarkStyle = "none" | "corners" | "cross" | "scissors";

export type OcrQuality = "standard" | "high" | "ultra";

export interface VoterRow {
  id: string;
  serial: string;
  voterNo: string;
  name: string;
  father: string;
  mother: string;
  occupation: string;
  dob: string;
  address: string;
  pageNumber?: number;
  customFields?: Record<string, string>;
}

export interface ShowFields {
  serial: boolean;
  voterNo: boolean;
  name: boolean;
  father: boolean;
  mother: boolean;
  occupation: boolean;
  dob: boolean;
  address: boolean;
  area: boolean;
  cutLine: boolean;
}

export interface SlipConfig {
  candidateName: string;
  markName: string;
  designation: string;
  electionTitle: string;
  centerName: string;
  electionDate: string;
  slogan: string;
  appeal: string;
  voterArea: string;
  layout: SlipLayout;
  primaryColor: string;
  markColor: string;
  fontScale: number;
  pageMarginMm: number;
  slipGapPx: number;
  slipsCols: number;
  slipsRows: number;
  slipGapMm: number;
  borderPattern: BorderPattern;
  borderWidthPx: number;
  borderColor: string;
  borderRadiusPx: number;
  cutMarkStyle: CutMarkStyle;
  qrMode: QrMode;
  qrCustomText: string;
  watermarkMode: WatermarkMode;
  watermarkText: string;
  watermarkOpacity: number;
  show: ShowFields;
}

export interface SlipImages {
  photo: string;
  symbol: string;
  watermark: string;
}

export interface PageExtractState {
  pageNumber: number;
  status: "pending" | "processing" | "done" | "error";
  voterCount: number;
  unclearCount: number;
  area: string;
  error?: string;
  thumbnailUrl?: string;
  rawLines?: string[];
  unknownCids?: number[];
  decodedBy?: "local" | "ai";
}

export interface UnknownGlyph {
  char: string;
  count: number;
  contexts: string[];
}

export interface SavedProfile {
  id: string;
  name: string;
  updatedAt: number;
  config: SlipConfig;
  images: SlipImages;
}
