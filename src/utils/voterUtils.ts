import * as XLSX from "xlsx";
import QRCode from "qrcode";
import type { QrMode, SlipConfig, UnknownGlyph, VoterRow } from "../types.ts";

export const VOTER_MAP_STORAGE_KEY = "vsmap_bn_v2";
export const SLIP_CONFIG_STORAGE_KEY = "vsconfig_bn_v2";

const DEFAULT_LEGACY_MAP: Record<string, string> = {
  "লর্Úীপুর": "লক্ষ্মীপুর",
  "\u0169": "স্ত",
  "\u0134": "প্র",
  "\u013D": "ব্র",
};

type VoterStringField = Exclude<keyof VoterRow, "id" | "pageNumber">;

const HEADER_MATCHERS: Array<[VoterStringField, RegExp]> = [
  ["father", /পিতা|স্বামী|father|husband/i],
  ["mother", /মাতা|mother/i],
  ["occupation", /পেশা|occup|profession/i],
  ["dob", /জন্ম|birth|dob/i],
  ["address", /ঠিকানা|address/i],
  ["voterNo", /ভোটার\s*নং|ভোটার\s*নম্বর|voter|\bid\b|nid/i],
  ["serial", /ক্র|সিরিয়াল|serial|sl|sno/i],
  ["name", /নাম|name/i],
];

const K8: VoterStringField[] = [
  "serial",
  "voterNo",
  "name",
  "father",
  "mother",
  "occupation",
  "dob",
  "address",
];

const K6: VoterStringField[] = [
  "serial",
  "voterNo",
  "name",
  "father",
  "mother",
  "address",
];

export function generateRowId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `v_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function loadReplacementMap(): Record<string, string> {
  try {
    const saved = localStorage.getItem(VOTER_MAP_STORAGE_KEY);
    if (!saved) return { ...DEFAULT_LEGACY_MAP };
    const parsed = JSON.parse(saved) as Record<string, string>;
    return { ...DEFAULT_LEGACY_MAP, ...parsed };
  } catch {
    return { ...DEFAULT_LEGACY_MAP };
  }
}

export function saveReplacementMap(map: Record<string, string>): void {
  try {
    localStorage.setItem(VOTER_MAP_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function applyReplacementMap(
  text: string,
  map: Record<string, string>
): string {
  let result = text;
  const keys = Object.keys(map).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    if (key) {
      result = result.split(key).join(map[key]);
    }
  }
  return result;
}

export function fixLegacyMatras(text: string): string {
  const CC = "[\\u0995-\\u09B9\\u09DC-\\u09DF]";
  const CL = `(${CC}(?:\\u09CD${CC})*)`;
  let t = text;
  t = t
    .replace(new RegExp(`\\u00CF${CL}\\u09BE`, "g"), "$1\u09CB")
    .replace(new RegExp(`\\u00CF${CL}\\u09D7`, "g"), "$1\u09CC")
    .replace(new RegExp(`\\u00CF${CL}`, "g"), "$1\u09C7");
  t = t.replace(
    new RegExp(`(^|[^\\u0995-\\u09B9\\u09DC-\\u09DF\\u09CD\\u09BC])\\u09BF${CL}`, "g"),
    "$1$2\u09BF"
  );
  return t;
}

export function scanUnknownGlyphs(text: string): UnknownGlyph[] {
  const counts: Record<string, number> = {};
  const contexts: Record<string, string[]> = {};
  const allowedPattern =
    /[\u0980-\u09FF\u0020-\u007E\s\u200c\u200d\u2018\u2019\u201c\u201d\u2013\u2014|[\]?]/;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (allowedPattern.test(ch)) continue;
    counts[ch] = (counts[ch] || 0) + 1;
    if (!contexts[ch]) contexts[ch] = [];
    if (contexts[ch].length < 3) {
      contexts[ch].push(
        text.slice(Math.max(0, i - 7), i + 8).replace(/\n/g, " ")
      );
    }
  }

  return Object.keys(counts)
    .sort((a, b) => counts[b] - counts[a])
    .slice(0, 40)
    .map((ch) => ({
      char: ch,
      count: counts[ch],
      contexts: contexts[ch] ?? [],
    }));
}

export function formatVoterRowToPipe(row: VoterRow): string {
  return K8.map((key) => String(row[key] ?? "").replace(/\|/g, "/").trim()).join(
    " | "
  );
}

export function formatDatasetToPipeText(
  rows: VoterRow[],
  area: string
): string {
  const lines: string[] = [];
  if (area.trim()) {
    lines.push(`এলাকা: ${area.trim()}`);
  }
  for (const row of rows) {
    lines.push(formatVoterRowToPipe(row));
  }
  return lines.join("\n");
}

export function parsePipeTextToVoters(
  rawText: string,
  pageNumber?: number
): { rows: VoterRow[]; area: string } {
  const lines = rawText.replace(/\r/g, "").split("\n");
  let area = "";
  const rows: VoterRow[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^এলাকা\s*[:：]/.test(line)) {
      const extractedArea = line.replace(/^এলাকা\s*[:：]\s*/, "").trim();
      if (extractedArea && !area) {
        area = extractedArea;
      }
      continue;
    }

    if (!line.includes("|")) {
      continue;
    }

    const parts = line.split("|").map((p) => p.trim());
    // Ignore header lines
    if (
      parts.some((p) => /^ক্রমিক\s*নং$|^ক্র\.?\s*নং$/.test(p)) &&
      parts.some((p) => /^ভোটার\s*নং$/.test(p))
    ) {
      continue;
    }

    const keys = parts.length > 6 ? K8 : K6;
    const row: VoterRow = {
      id: generateRowId(),
      serial: "",
      voterNo: "",
      name: "",
      father: "",
      mother: "",
      occupation: "",
      dob: "",
      address: "",
      pageNumber,
    };

    keys.forEach((key, idx) => {
      if (idx === 7 && parts.length > 8) {
        row[key] = parts.slice(7).join(", ");
      } else {
        row[key] = parts[idx] ?? "";
      }
    });

    if (row.name || row.voterNo || row.serial) {
      rows.push(row);
    }
  }

  return { rows, area };
}

export function countUnclearFields(rows: VoterRow[]): number {
  let count = 0;
  for (const r of rows) {
    for (const key of K8) {
      const val = String(r[key] ?? "");
      if (val.includes("[?]")) count += 1;
    }
  }
  return count;
}

export function rowHasUnclear(row: VoterRow): boolean {
  return K8.some((key) => String(row[key] ?? "").includes("[?]"));
}

export async function parseSpreadsheetFile(
  file: File
): Promise<{ rows: VoterRow[]; area: string }> {
  const lower = file.name.toLowerCase();
  const isExcel = /\.xlsx?$/.test(lower);

  if (/\.txt$/.test(lower)) {
    const text = await file.text();
    if (text.includes("|")) {
      return parsePipeTextToVoters(text);
    }
  }

  const buffer = await file.arrayBuffer();
  const wb = isExcel
    ? XLSX.read(buffer, { type: "array" })
    : XLSX.read(new TextDecoder("utf-8").decode(buffer), {
        type: "string",
        FS: /\.tsv$/.test(lower) ? "\t" : undefined,
      });

  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rawMatrix = XLSX.utils.sheet_to_json<string[]>(sheet, {
    header: 1,
    raw: false,
    defval: "",
  });

  const nonEmpty = rawMatrix.filter((r) => r.join("").trim().length > 0);
  if (!nonEmpty.length) {
    return { rows: [], area: "" };
  }

  let area = "";
  const firstRowText = nonEmpty[0].join(" ").trim();
  if (/^এলাকা\s*[:：]/.test(firstRowText)) {
    area = firstRowText.replace(/^এলাকা\s*[:：]\s*/, "").trim();
    nonEmpty.shift();
  }

  let headerMap: Array<VoterStringField | null> | null = null;
  if (nonEmpty.length > 0 && /নাম|name|ভোটার|voter/i.test(nonEmpty[0].join(" "))) {
    const headerRow = nonEmpty.shift()!;
    headerMap = headerRow.map((cell) => {
      for (const [key, regex] of HEADER_MATCHERS) {
        if (regex.test(String(cell))) return key;
      }
      return null;
    });
  }

  const rows: VoterRow[] = nonEmpty.map((cells) => {
    const row: VoterRow = {
      id: generateRowId(),
      serial: "",
      voterNo: "",
      name: "",
      father: "",
      mother: "",
      occupation: "",
      dob: "",
      address: "",
    };
    cells.forEach((cell, idx) => {
      const key = headerMap
        ? headerMap[idx]
        : (cells.length > 6 ? K8 : K6)[idx];
      if (key) {
        row[key] = String(cell ?? "").replace(/\|/g, "/").trim();
      }
    });
    return row;
  });

  return { rows: rows.filter((r) => r.name || r.voterNo || r.serial), area };
}

export function downloadTextFile(content: string, filename: string): void {
  const blob = new Blob(["\uFEFF" + content], {
    type: "text/plain;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadExcelFile(
  rows: VoterRow[],
  area: string,
  filename = "voter-list.xlsx"
): void {
  const headers = [
    "ক্রমিক নং",
    "ভোটার নং",
    "নাম",
    "পিতা",
    "মাতা",
    "পেশা",
    "জন্ম তারিখ",
    "ঠিকানা",
  ];
  const data: string[][] = [];
  if (area.trim()) {
    data.push([`এলাকা: ${area.trim()}`]);
  }
  data.push(headers);
  for (const r of rows) {
    data.push([
      r.serial,
      r.voterNo,
      r.name,
      r.father,
      r.mother,
      r.occupation,
      r.dob,
      r.address,
    ]);
  }
  const ws = XLSX.utils.aoa_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "ভোটার তালিকা");
  XLSX.writeFile(wb, filename);
}

export function downloadCsvFile(
  rows: VoterRow[],
  area: string,
  filename = "voter-list.csv"
): void {
  const headers = [
    "ক্রমিক নং",
    "ভোটার নং",
    "নাম",
    "পিতা",
    "মাতা",
    "পেশা",
    "জন্ম তারিখ",
    "ঠিকানা",
  ];
  const escapeCsv = (val: string) => {
    const s = String(val ?? "");
    if (/[",\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const lines: string[] = [];
  if (area.trim()) {
    lines.push(escapeCsv(`এলাকা: ${area.trim()}`));
  }
  lines.push(headers.map(escapeCsv).join(","));
  for (const r of rows) {
    lines.push(
      [
        r.serial,
        r.voterNo,
        r.name,
        r.father,
        r.mother,
        r.occupation,
        r.dob,
        r.address,
      ]
        .map(escapeCsv)
        .join(",")
    );
  }
  downloadTextFile(lines.join("\n"), filename);
}

export async function generateQrDataUrl(
  mode: QrMode,
  row: VoterRow,
  config: SlipConfig
): Promise<string> {
  if (mode === "off") return "";
  const text =
    mode === "voter"
      ? [
          row.name,
          row.voterNo ? `ভোটার নং: ${row.voterNo}` : "",
          config.centerName ? `কেন্দ্র: ${config.centerName}` : "",
          config.candidateName,
        ]
          .filter(Boolean)
          .join("\n")
      : config.qrCustomText
          .replace(/\{নাম\}/g, row.name)
          .replace(/\{নং\}/g, row.voterNo);

  if (!text.trim()) return "";
  try {
    return await QRCode.toDataURL(text, {
      width: 140,
      margin: 1,
      errorCorrectionLevel: "M",
    });
  } catch {
    return "";
  }
}

export function bnToEnDigits(input: string): string {
  const map: Record<string, string> = {
    "০": "0",
    "১": "1",
    "২": "2",
    "৩": "3",
    "৪": "4",
    "৫": "5",
    "৬": "6",
    "৭": "7",
    "৮": "8",
    "৯": "9",
  };
  return input.replace(/[০-৯]/g, (d) => map[d] ?? d);
}

export function enToBnDigits(input: string | number): string {
  const map = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];
  return String(input).replace(/\d/g, (d) => map[Number(d)] ?? d);
}
