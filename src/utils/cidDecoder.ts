import * as pdfjsLib from "pdfjs-dist";
import type { LoadedPdfDocument } from "./pdfRenderer.ts";
import type { VoterRow } from "../types.ts";
import { generateRowId } from "./voterUtils.ts";

type Mat6 = [number, number, number, number, number, number];

interface GraphicsState {
  ctm: Mat6;
  fontSize: number;
  leading: number;
}

interface GlyphItem {
  cid: number;
  x: number;
  y: number;
  fontSize: number;
  streamIndex: number;
}

interface CidToken {
  cid: number;
  text: string;
  isUnknown?: boolean;
}

// Punctuation, vowels, consonants (42..73), vowel signs, digits (96..105),
// half forms, pre-base marks, reph, and conjuncts for legacy Bengali CID fonts.
const CID_MAP: Record<number, string> = {
  // Punctuation & spaces
  3: " ",
  11: "(",
  12: ")",
  15: ",",
  16: "-",
  17: ".",
  18: "/",
  19: ":",

  // Independent vowels & modifiers
  27: "ঁ",
  28: "ং",
  29: "ঃ",
  30: "অ",
  31: "আ",
  32: "ই",
  33: "ঈ",
  34: "উ",
  35: "ঊ",
  38: "এ",
  40: "ও",

  // Consonants 42..73 in order
  42: "ক",
  43: "খ",
  44: "গ",
  45: "ঘ",
  46: "ঙ",
  47: "চ",
  48: "ছ",
  49: "জ",
  50: "ঝ",
  51: "ঞ",
  52: "ট",
  53: "ঠ",
  54: "ড",
  55: "ঢ",
  56: "ণ",
  57: "ত",
  58: "থ",
  59: "দ",
  60: "ধ",
  61: "ন",
  62: "প",
  63: "ফ",
  64: "ব",
  65: "ভ",
  66: "ম",
  67: "য",
  68: "র",
  69: "ল",
  70: "শ",
  71: "ষ",
  72: "স",
  73: "হ",

  // Dependent vowel signs, hasanta, khanda-ta, nukta letters
  75: "া",
  76: "ি",
  77: "ী",
  78: "ু",
  79: "ূ",
  80: "ৃ",
  82: "ে",
  86: "্",
  87: "ৎ",
  88: "ৗ",
  89: "ড়",
  90: "ঢ়",
  91: "য়",

  // Bengali digits 96..105
  96: "০",
  97: "১",
  98: "২",
  99: "৩",
  100: "৪",
  101: "৫",
  102: "৬",
  103: "৭",
  104: "৮",
  105: "৯",

  // Half forms & special forms
  121: "ক্",
  140: "ঞ্",
  143: "ব্",
  152: "হ্",
  181: "ড়",
  194: "য়",
  203: "্য",
  206: "র্", // reph
  207: "ে",
  208: "ৈ",

  // Conjuncts & consonant-vowel ligatures
  209: "ক্ক",
  210: "ক্ট",
  212: "ক্স",
  215: "ক্ত",
  216: "ক্র",
  217: "ক্ষ",
  218: "ক্ষ্ম",
  229: "গ্র",
  234: "ঙ্গ",
  238: "চ্চ",
  239: "চ্ছ",
  245: "জ্জ",
  251: "ঞ্চ",
  253: "ঞ্জ",
  254: "ঞ্ছ",
  256: "ট্র",
  259: "ড্র",
  270: "ত্ব",
  271: "ত্ম",
  272: "ত্ন",
  275: "ত্ত",
  276: "ত্র",
  279: "দ্দ",
  281: "দ্র",
  283: "দ্ব",
  290: "ন্ত",
  292: "ন্দ",
  293: "ন্ম",
  295: "ন্দ্র",
  296: "ন্ন",
  297: "ন্স",
  303: "ন্য",
  307: "প্ন",
  308: "প্র",
  314: "ব্দ",
  316: "ব্ব",
  317: "ব্র",
  322: "স্প",
  324: "ম্ব",
  327: "ম্ম",
  332: "ল্ল",
  335: "ল্ড",
  336: "ল্প",
  340: "শ্চ",
  343: "শ্ম",
  344: "শ্র",
  347: "শ্ব",
  350: "ষ্ট",
  353: "ষ্প",
  354: "ষ্ট্র",
  358: "স্ক",
  360: "স্ট",
  361: "স্ত",
  366: "স্ব",
  369: "স্ত্র",
  381: "গু",
  383: "নু",
  384: "সু",
  385: "রু",
  386: "রূ",
  387: "দু",
  388: "শু",
  389: "হৃ",
  390: "হু",
  398: "স্তু",
  419: "কু",
};

const IGNORED_CIDS = new Set([120, 364, 367, 368]);
const PRE_BASE_CIDS = new Set([76, 82, 207, 208]);
const E_KAR_CIDS = new Set([82, 207]);
const HALF_FORM_CIDS = new Set([121, 140, 143, 152]);
const REPH_CID = 206;
const HASANTA_CID = 86;
const YA_PHALA_CID = 203;
const AA_KAR_CID = 75;
const AU_LENGTH_CID = 88;
const K_HALF_CID = 121;

const BASE_CONSONANT_OR_CONJUNCT_RE = /^[\u0995-\u09B9\u09DC-\u09DF]/;

function isBaseConsonantOrConjunct(tok: CidToken): boolean {
  if (tok.isUnknown) return false;
  if (tok.cid === REPH_CID || tok.cid === YA_PHALA_CID || tok.cid === HASANTA_CID) {
    return false;
  }
  if (HALF_FORM_CIDS.has(tok.cid)) return false;
  if (PRE_BASE_CIDS.has(tok.cid)) return false;
  if (tok.cid === AA_KAR_CID || tok.cid === AU_LENGTH_CID) return false;
  return BASE_CONSONANT_OR_CONJUNCT_RE.test(tok.text);
}

function isClusterUnit(tok: CidToken): boolean {
  return HALF_FORM_CIDS.has(tok.cid) || isBaseConsonantOrConjunct(tok);
}

/**
 * Multiply two PDF 2D affine matrices [a, b, c, d, e, f].
 * Applies m2 in the coordinate space of m1.
 */
function multiplyMatrix(m1: Mat6, m2: Mat6): Mat6 {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function toMat6(args: unknown): Mat6 {
  const arr = Array.isArray(args) ? args : [];
  return [
    Number(arr[0] ?? 1),
    Number(arr[1] ?? 0),
    Number(arr[2] ?? 0),
    Number(arr[3] ?? 1),
    Number(arr[4] ?? 0),
    Number(arr[5] ?? 0),
  ];
}

/**
 * Convert a stream of CIDs into Unicode tokens, applying the ignore list,
 * the CID 0 after ক্ -> স rule, and collecting any unknown CIDs.
 */
function mapCidsToTokens(
  cids: number[],
  unknownSet: Set<number>
): CidToken[] {
  const tokens: CidToken[] = [];
  let prevEffectiveCid: number | null = null;

  for (const cid of cids) {
    if (IGNORED_CIDS.has(cid)) {
      continue;
    }
    if (cid === 0) {
      if (prevEffectiveCid === K_HALF_CID) {
        tokens.push({ cid: 72, text: "স" });
        prevEffectiveCid = 72;
      }
      continue;
    }

    const mapped = CID_MAP[cid];
    if (mapped !== undefined) {
      tokens.push({ cid, text: mapped });
      prevEffectiveCid = cid;
    } else {
      unknownSet.add(cid);
      tokens.push({ cid, text: `[CID:${cid}]`, isUnknown: true });
      prevEffectiveCid = cid;
    }
  }

  return tokens;
}

/**
 * Find the end index (exclusive) of a consonant cluster starting at `start`.
 * Handles half forms, base consonants/conjuncts, hasanta+consonant chains, and ya-phala.
 */
function findClusterEnd(tokens: CidToken[], start: number): number {
  let i = start;

  // Include leading reph if already moved before the cluster
  if (i < tokens.length && tokens[i].cid === REPH_CID) {
    i += 1;
  }

  // Consume any leading half-forms (ক্, ঞ্, ব্, হ্)
  while (i < tokens.length && HALF_FORM_CIDS.has(tokens[i].cid)) {
    i += 1;
  }

  // Consume base consonant or conjunct
  if (i < tokens.length && isBaseConsonantOrConjunct(tokens[i])) {
    i += 1;
  } else if (i === start) {
    return start;
  }

  // Consume trailing explicit ্ + consonant/conjunct chains
  while (
    i + 1 < tokens.length &&
    tokens[i].cid === HASANTA_CID &&
    isClusterUnit(tokens[i + 1])
  ) {
    i += 2;
  }

  // Consume trailing ্য (ya-phala)
  while (i < tokens.length && tokens[i].cid === YA_PHALA_CID) {
    i += 1;
  }

  return i;
}

/**
 * Find the start index of the consonant cluster immediately ending before `endIdx`.
 */
function findClusterStartBefore(tokens: CidToken[], endIdx: number): number {
  let i = endIdx - 1;
  if (i < 0) return endIdx;

  // Skip trailing ya-phala
  while (i >= 0 && tokens[i].cid === YA_PHALA_CID) {
    i -= 1;
  }

  // Must end on a consonant/conjunct or half-form
  if (i < 0 || !isClusterUnit(tokens[i])) {
    return endIdx;
  }

  let start = i;
  i -= 1;

  // Walk backwards over preceding explicit ্ chains and half forms
  while (i >= 0) {
    if (tokens[i].cid === HASANTA_CID && i - 1 >= 0 && isClusterUnit(tokens[i - 1])) {
      start = i - 1;
      i -= 2;
    } else if (HALF_FORM_CIDS.has(tokens[i].cid)) {
      start = i;
      i -= 1;
    } else {
      break;
    }
  }

  return start;
}

/**
 * Apply the 3 Bengali visual-to-logical reorder rules on a token stream:
 * 1. Move reph (206) to the start of its cluster (it may sit between cluster and া).
 * 2. Move pre-base ি ে ৈ (76, 82, 207, 208) to after the whole cluster.
 * 3. Combine ে + া = ো and ে + ৗ = ৌ.
 */
function reorderBengaliTokens(input: CidToken[]): string {
  const tokens = [...input];

  // Step 1: Move reph (206) to the start of its preceding consonant cluster
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].cid !== REPH_CID) continue;

    // Look back over the cluster immediately before reph.
    // Note: if reph sits right after a base cluster (e.g. between cluster and া),
    // findClusterStartBefore lands directly at the start of the cluster.
    let anchor = i;
    // Handle edge case where a dependent vowel (like ি/ী/ু/ূ/ৃ) sits before reph
    // Wait: only jump back over া/ী/ু/ূ/ৃ if there's no cluster immediately before reph
    if (
      anchor > 0 &&
      !isClusterUnit(tokens[anchor - 1]) &&
      tokens[anchor - 1].cid !== YA_PHALA_CID
    ) {
      while (
        anchor > 0 &&
        (tokens[anchor - 1].cid === 75 ||
          tokens[anchor - 1].cid === 77 ||
          tokens[anchor - 1].cid === 78 ||
          tokens[anchor - 1].cid === 79 ||
          tokens[anchor - 1].cid === 80)
      ) {
        anchor -= 1;
      }
    }

    const clusterStart = findClusterStartBefore(tokens, anchor);
    if (clusterStart < i) {
      const [reph] = tokens.splice(i, 1);
      tokens.splice(clusterStart, 0, reph);
    }
  }

  // Step 2: Move pre-base vowel signs (76, 82, 207, 208) after the whole cluster
  let idx = 0;
  while (idx < tokens.length) {
    if (PRE_BASE_CIDS.has(tokens[idx].cid) && idx + 1 < tokens.length) {
      const clusterEnd = findClusterEnd(tokens, idx + 1);
      if (clusterEnd > idx + 1) {
        const [vowel] = tokens.splice(idx, 1);
        tokens.splice(clusterEnd - 1, 0, vowel);
        // Advance past the relocated vowel so it is not pushed again past later consonants
        idx = clusterEnd;
        continue;
      }
    }
    idx += 1;
  }

  // Step 3: Merge ে + া = ো and ে + ৗ = ৌ
  let out = "";
  for (let i = 0; i < tokens.length; i++) {
    const cur = tokens[i];
    const next = tokens[i + 1];
    if (E_KAR_CIDS.has(cur.cid) && next?.cid === AA_KAR_CID) {
      out += "ো";
      i += 1;
    } else if (E_KAR_CIDS.has(cur.cid) && next?.cid === AU_LENGTH_CID) {
      out += "ৌ";
      i += 1;
    } else {
      out += cur.text;
    }
  }

  return out;
}

function decodeLineGlyphs(glyphs: GlyphItem[], unknownSet: Set<number>): string {
  const cids = glyphs.map((g) => g.cid);
  const tokens = mapCidsToTokens(cids, unknownSet);
  return reorderBengaliTokens(tokens).replace(/\s+/g, " ").trim();
}

function getColumnIndex(x: number): 0 | 1 | 2 | -1 {
  if (x >= 68 && x < 303) return 0;
  if (x >= 303 && x < 540) return 1;
  if (x >= 540) return 2;
  return -1;
}

function groupColumnGlyphsIntoLines(glyphs: GlyphItem[]): GlyphItem[][] {
  if (!glyphs.length) return [];

  // Group glyphs by y proximity while preserving stream order inside each line
  const lines: Array<{ y: number; glyphs: GlyphItem[] }> = [];
  const Y_TOLERANCE = 3.5;

  for (const g of glyphs) {
    let matched: { y: number; glyphs: GlyphItem[] } | null = null;
    let bestDist = Y_TOLERANCE + 0.001;
    for (const line of lines) {
      const dist = Math.abs(line.y - g.y);
      if (dist <= Y_TOLERANCE && dist < bestDist) {
        bestDist = dist;
        matched = line;
      }
    }
    if (matched) {
      matched.glyphs.push(g);
    } else {
      lines.push({ y: g.y, glyphs: [g] });
    }
  }

  // Sort lines top-to-bottom (in PDF points, larger y is higher on the page)
  lines.sort((a, b) => b.y - a.y);
  return lines.map((l) => l.glyphs);
}

/**
 * Parse decoded column lines into VoterRow objects.
 * Record starts with "NNNN. নাম:", followed by ভোটার নং, পিতা, মাতা,
 * "পেশা: X, জন্ম তারিখ: Y", and ঠিকানা. Wrapped lines continue the active field.
 */
export function parseLocalDecodedLines(
  lines: string[],
  pageNumber: number
): VoterRow[] {
  type ActiveField =
    | "name"
    | "voterNo"
    | "father"
    | "mother"
    | "occupation"
    | "dob"
    | "address"
    | null;

  const rows: VoterRow[] = [];
  let current: VoterRow | null = null;
  let activeField: ActiveField = null;

  const flush = () => {
    if (!current) return;
    current.serial = current.serial.trim();
    current.voterNo = current.voterNo.trim();
    current.name = current.name.trim();
    current.father = current.father.trim();
    current.mother = current.mother.trim();
    current.occupation = current.occupation.replace(/,\s*$/, "").trim();
    current.dob = current.dob.trim();
    current.address = current.address.trim();
    if (current.name || current.voterNo || current.serial) {
      rows.push(current);
    }
    current = null;
    activeField = null;
  };

  const appendText = (target: string, addition: string): string => {
    const clean = addition.trim();
    if (!clean) return target;
    return target ? `${target} ${clean}` : clean;
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+/g, " ").trim();
    if (!line) continue;

    // 1. Start of new record: "NNNN. নাম: ..."
    const startMatch = line.match(/^([০-৯0-9]{1,6})\s*\.\s*নাম\s*[:：]\s*(.*)$/);
    if (startMatch) {
      flush();
      current = {
        id: generateRowId(),
        serial: startMatch[1],
        voterNo: "",
        name: startMatch[2] ?? "",
        father: "",
        mother: "",
        occupation: "",
        dob: "",
        address: "",
        pageNumber,
      };
      activeField = "name";
      continue;
    }

    if (!current) continue;

    // 2. ভোটার নং:
    const voterNoMatch = line.match(/^ভোটার\s*নং\s*[:：]\s*(.*)$/);
    if (voterNoMatch) {
      current.voterNo = voterNoMatch[1].trim();
      activeField = "voterNo";
      continue;
    }

    // 3. পিতা: (or স্বামী:)
    const fatherMatch = line.match(/^(?:পিতা|স্বামী)\s*[:：]\s*(.*)$/);
    if (fatherMatch) {
      current.father = fatherMatch[1].trim();
      activeField = "father";
      continue;
    }

    // 4. মাতা:
    const motherMatch = line.match(/^মাতা\s*[:：]\s*(.*)$/);
    if (motherMatch) {
      current.mother = motherMatch[1].trim();
      activeField = "mother";
      continue;
    }

    // 5. পেশা: X, জন্ম তারিখ: Y
    const occMatch = line.match(/^পেশা\s*[:：]\s*(.*)$/);
    if (occMatch) {
      const rest = occMatch[1];
      const dobSplit = rest.match(/^(.*?)(?:,\s*)?জন্ম\s*তারিখ\s*[:：]\s*(.*)$/);
      if (dobSplit) {
        current.occupation = dobSplit[1].replace(/,\s*$/, "").trim();
        current.dob = dobSplit[2].trim();
        activeField = "dob";
      } else {
        current.occupation = rest.trim();
        activeField = "occupation";
      }
      continue;
    }

    // 6. জন্ম তারিখ: on its own line (or wrapped after পেশা)
    const dobLineMatch = line.match(/^(.*?)(?:,\s*)?জন্ম\s*তারিখ\s*[:：]\s*(.*)$/);
    if (dobLineMatch) {
      if (dobLineMatch[1].trim() && activeField === "occupation") {
        current.occupation = appendText(
          current.occupation,
          dobLineMatch[1].replace(/,\s*$/, "")
        );
      }
      current.dob = dobLineMatch[2].trim();
      activeField = "dob";
      continue;
    }

    // 7. ঠিকানা:
    const addrMatch = line.match(/^ঠিকানা\s*[:：]\s*(.*)$/);
    if (addrMatch) {
      current.address = addrMatch[1].trim();
      activeField = "address";
      continue;
    }

    // 8. Wrapped continuation line
    if (activeField === "occupation") {
      current.occupation = appendText(current.occupation, line);
    } else if (activeField === "address") {
      current.address = appendText(current.address, line);
    } else if (activeField === "name") {
      current.name = appendText(current.name, line);
    } else if (activeField === "father") {
      current.father = appendText(current.father, line);
    } else if (activeField === "mother") {
      current.mother = appendText(current.mother, line);
    } else if (activeField === "voterNo") {
      current.voterNo = appendText(current.voterNo, line);
    } else if (activeField === "dob") {
      current.dob = appendText(current.dob, line);
    }
  }

  flush();
  return rows;
}

export interface LocalPdfPageResult {
  rows: VoterRow[];
  lines: string[];
  unknownCids: number[];
  rawGlyphCount: number;
}

/**
 * Decode a single PDF page locally in the browser using pdf.js operator list
 * and CID originalCharCode mapping. Makes ZERO AI or network calls.
 */
export async function extractVoterPageLocally(
  pdf: LoadedPdfDocument,
  pageNumber: number
): Promise<LocalPdfPageResult> {
  const page = await pdf.getPage(pageNumber);
  const opList = await page.getOperatorList();
  const { OPS } = pdfjsLib;

  const stack: GraphicsState[] = [];
  let ctm: Mat6 = [1, 0, 0, 1, 0, 0];
  let textMatrix: Mat6 = [1, 0, 0, 1, 0, 0];
  let lineMatrix: Mat6 = [1, 0, 0, 1, 0, 0];
  let fontSize = 0;
  let leading = 0;

  const colGlyphs: [GlyphItem[], GlyphItem[], GlyphItem[]] = [[], [], []];
  let streamIndex = 0;
  let rawGlyphCount = 0;

  const recordGlyphs = (glyphArg: unknown) => {
    const trm = multiplyMatrix(ctm, textMatrix);
    const effScale = Math.hypot(trm[0], trm[1]) || Math.hypot(trm[2], trm[3]);
    const effFontSize = Math.abs(fontSize * effScale);

    // Keep only font size ~11 (drops watermarks, big headers, tiny footers)
    if (effFontSize < 9.5 || effFontSize > 12.5) {
      return;
    }

    const baseX = trm[4];
    const baseY = trm[5];
    const colIdx = getColumnIndex(baseX);
    if (colIdx === -1) return;

    const items = Array.isArray(glyphArg) ? glyphArg : [];
    for (const item of items) {
      if (item && typeof item === "object" && "originalCharCode" in item) {
        const rawCid = (item as { originalCharCode?: unknown }).originalCharCode;
        if (rawCid === undefined || rawCid === null) continue;
        const cid = Number(rawCid);
        if (!Number.isFinite(cid)) continue;
        colGlyphs[colIdx].push({
          cid,
          x: baseX,
          y: baseY,
          fontSize: effFontSize,
          streamIndex: streamIndex++,
        });
        rawGlyphCount += 1;
      }
    }
  };

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i];

    switch (fn) {
      case OPS.save:
        stack.push({
          ctm: [...ctm] as Mat6,
          fontSize,
          leading,
        });
        break;
      case OPS.restore: {
        const prev = stack.pop();
        if (prev) {
          ctm = prev.ctm;
          fontSize = prev.fontSize;
          leading = prev.leading;
        }
        break;
      }
      case OPS.paintFormXObjectBegin: {
        stack.push({
          ctm: [...ctm] as Mat6,
          fontSize,
          leading,
        });
        if (Array.isArray(args) && Array.isArray(args[0]) && args[0].length >= 6) {
          ctm = multiplyMatrix(ctm, toMat6(args[0]));
        }
        break;
      }
      case OPS.paintFormXObjectEnd: {
        const prev = stack.pop();
        if (prev) {
          ctm = prev.ctm;
          fontSize = prev.fontSize;
          leading = prev.leading;
        }
        break;
      }
      case OPS.transform:
        ctm = multiplyMatrix(ctm, toMat6(args));
        break;
      case OPS.beginText:
        textMatrix = [1, 0, 0, 1, 0, 0];
        lineMatrix = [1, 0, 0, 1, 0, 0];
        break;
      case OPS.setFont:
        fontSize = Math.abs(Number(Array.isArray(args) ? args[1] : 0) || 0);
        break;
      case OPS.setLeading:
        leading = Number(Array.isArray(args) ? args[0] : 0) || 0;
        break;
      case OPS.setTextMatrix:
        textMatrix = toMat6(args);
        lineMatrix = [...textMatrix] as Mat6;
        break;
      case OPS.moveText: {
        const tx = Number(Array.isArray(args) ? args[0] : 0) || 0;
        const ty = Number(Array.isArray(args) ? args[1] : 0) || 0;
        lineMatrix = multiplyMatrix(lineMatrix, [1, 0, 0, 1, tx, ty]);
        textMatrix = [...lineMatrix] as Mat6;
        break;
      }
      case OPS.setLeadingMoveText: {
        const tx = Number(Array.isArray(args) ? args[0] : 0) || 0;
        const ty = Number(Array.isArray(args) ? args[1] : 0) || 0;
        leading = -ty;
        lineMatrix = multiplyMatrix(lineMatrix, [1, 0, 0, 1, tx, ty]);
        textMatrix = [...lineMatrix] as Mat6;
        break;
      }
      case OPS.nextLine:
        lineMatrix = multiplyMatrix(lineMatrix, [1, 0, 0, 1, 0, -leading]);
        textMatrix = [...lineMatrix] as Mat6;
        break;
      case OPS.showText:
      case OPS.showSpacedText:
        recordGlyphs(Array.isArray(args) ? args[0] : undefined);
        break;
      case OPS.nextLineShowText:
        lineMatrix = multiplyMatrix(lineMatrix, [1, 0, 0, 1, 0, -leading]);
        textMatrix = [...lineMatrix] as Mat6;
        recordGlyphs(Array.isArray(args) ? args[0] : undefined);
        break;
      case OPS.nextLineSetSpacingShowText:
        lineMatrix = multiplyMatrix(lineMatrix, [1, 0, 0, 1, 0, -leading]);
        textMatrix = [...lineMatrix] as Mat6;
        recordGlyphs(Array.isArray(args) ? args[2] : undefined);
        break;
      default:
        break;
    }
  }

  const unknownSet = new Set<number>();
  const allLines: string[] = [];

  for (let col = 0; col < 3; col++) {
    const lineGroups = groupColumnGlyphsIntoLines(colGlyphs[col]);
    for (const glyphs of lineGroups) {
      const decoded = decodeLineGlyphs(glyphs, unknownSet);
      if (decoded) {
        allLines.push(decoded);
      }
    }
  }

  const rows = parseLocalDecodedLines(allLines, pageNumber);
  const unknownCids = Array.from(unknownSet).sort((a, b) => a - b);

  return {
    rows,
    lines: allLines,
    unknownCids,
    rawGlyphCount,
  };
}
