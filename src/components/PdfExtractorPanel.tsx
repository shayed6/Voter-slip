import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { PageExtractState, SlipConfig, VoterRow } from "../types.ts";
import {
  loadPdfFromFile,
  renderPdfPageForOcr,
  type LoadedPdfDocument,
} from "../utils/pdfRenderer.ts";
import { extractVoterPageLocally } from "../utils/cidDecoder.ts";
import {
  ALL_STANDARD_FIELDS,
  applyReplacementMap,
  buildVoterExcelBlob,
  countUnclearFields,
  downloadCsvFile,
  downloadTextFile,
  enToBnDigits,
  exportVotersToExcel,
  findDuplicateVoterIds,
  formatDatasetToPipeText,
  generateRowId,
  parsePipeTextToVoters,
  parseSpreadsheetFile,
  removeDuplicateVoters,
  rowHasUnclear,
  scanUnknownGlyphs,
  triggerBlobDownload,
  type VoterStringField,
} from "../utils/voterUtils.ts";
import { ExcelExportModal } from "./ExcelExportModal.tsx";

interface PdfExtractorPanelProps {
  voters: VoterRow[];
  customColumns: string[];
  voterArea: string;
  slipConfig: SlipConfig;
  replacementMap: Record<string, string>;
  savedAt: number | null;
  onApplyExtracted: (
    rows: VoterRow[],
    area: string,
    mode: "replace" | "append",
    importedCustomColumns?: string[]
  ) => void;
  onUpdateRow: (id: string, field: keyof VoterRow, value: string) => void;
  onUpdateCustomField: (id: string, colName: string, value: string) => void;
  onAddCustomColumn: (name: string) => void;
  onRemoveCustomColumn: (name: string) => void;
  onUpdateReplacementMap: (nextMap: Record<string, string>) => void;
  onClearAll: () => void;
  onOpenSlips: () => void;
}

const COLUMNS: Array<{ key: VoterStringField; label: string; width: string }> = [
  { key: "serial", label: "ক্রমিক", width: "w-16" },
  { key: "voterNo", label: "ভোটার নং", width: "w-32" },
  { key: "name", label: "নাম", width: "w-32" },
  { key: "father", label: "পিতা", width: "w-32" },
  { key: "mother", label: "মাতা", width: "w-32" },
  { key: "occupation", label: "পেশা", width: "w-24" },
  { key: "dob", label: "জন্ম তারিখ", width: "w-24" },
  { key: "address", label: "ঠিকানা", width: "min-w-[180px]" },
];

export function PdfExtractorPanel({
  voters,
  customColumns,
  voterArea,
  slipConfig,
  replacementMap,
  savedAt,
  onApplyExtracted,
  onUpdateRow,
  onUpdateCustomField,
  onAddCustomColumn,
  onRemoveCustomColumn,
  onUpdateReplacementMap,
  onClearAll,
  onOpenSlips,
}: PdfExtractorPanelProps) {
  const [pdfDoc, setPdfDoc] = useState<LoadedPdfDocument | null>(null);
  const [fileName, setFileName] = useState("");
  const [fileSizeMb, setFileSizeMb] = useState("");
  const [totalPages, setTotalPages] = useState(0);

  const [isRunning, setIsRunning] = useState(false);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [pageStates, setPageStates] = useState<PageExtractState[]>([]);
  const [outputView, setOutputView] = useState<"pipe" | "table">("pipe");
  const [onlyUnclear, setOnlyUnclear] = useState(false);
  const [onlyDuplicates, setOnlyDuplicates] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [copied, setCopied] = useState(false);
  const [previewPage, setPreviewPage] = useState<number | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState("");
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [activeDrag, setActiveDrag] = useState(false);
  const [currentThumb, setCurrentThumb] = useState("");
  const [currentThumbPage, setCurrentThumbPage] = useState<number | null>(null);
  const [autoExcelDownload, setAutoExcelDownload] = useState(true);
  const [convertedExcel, setConvertedExcel] = useState<{
    blob: Blob;
    filename: string;
    sizeLabel: string;
    rowCount: number;
    downloaded: boolean;
  } | null>(null);

  const [showFixer, setShowFixer] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [addingColumn, setAddingColumn] = useState(false);
  const [newColumnDraft, setNewColumnDraft] = useState("");
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [rememberReplace, setRememberReplace] = useState(true);
  const [glyphDrafts, setGlyphDrafts] = useState<Record<string, string>>({});

  const abortRef = useRef(false);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const excelInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      abortRef.current = true;
    };
  }, []);

  const pipeText = useMemo(
    () => formatDatasetToPipeText(voters, voterArea),
    [voters, voterArea]
  );

  const unknownGlyphs = useMemo(() => scanUnknownGlyphs(pipeText), [pipeText]);

  const unclearTotal = useMemo(() => countUnclearFields(voters), [voters]);

  const duplicateIds = useMemo(() => findDuplicateVoterIds(voters), [voters]);

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return voters.filter((row) => {
      if (onlyUnclear && !rowHasUnclear(row)) return false;
      if (onlyDuplicates && !duplicateIds.has(row.id)) return false;
      if (!q) return true;
      return [
        row.serial,
        row.voterNo,
        row.name,
        row.father,
        row.mother,
        row.occupation,
        row.dob,
        row.address,
        ...Object.values(row.customFields ?? {}),
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [voters, onlyUnclear, onlyDuplicates, duplicateIds, searchQuery]);

  const hasActiveFilter = Boolean(
    searchQuery.trim() || onlyUnclear || onlyDuplicates
  );

  const handleUploadFile = async (file: File) => {
    const lower = file.name.toLowerCase();
    setErrorMsg("");
    setStatusMsg("");

    if (lower.endsWith(".pdf")) {
      setIsLoadingFile(true);
      setPageStates([]);
      setCurrentThumb("");
      setCurrentThumbPage(null);

      try {
        const doc = await loadPdfFromFile(file);
        setPdfDoc(doc);
        setFileName(file.name);
        setFileSizeMb((file.size / (1024 * 1024)).toFixed(2));
        setTotalPages(doc.numPages);
        setConvertedExcel(null);
        setIsLoadingFile(false);
        await runExtractAllPages(doc, file.name);
      } catch {
        setErrorMsg(
          "PDF ফাইলটি খোলা যায়নি। ফাইলটি পাসওয়ার্ড-সুরক্ষিত বা নষ্ট হতে পারে।"
        );
        setPdfDoc(null);
        setTotalPages(0);
        setIsLoadingFile(false);
      }
      return;
    }

    if (/\.(xlsx|xls|csv|tsv|txt)$/.test(lower)) {
      setIsLoadingFile(true);
      try {
        const result = await parseSpreadsheetFile(file);
        if (!result.rows.length) {
          setErrorMsg("ফাইলে কোনো ভোটার তথ্য পাওয়া যায়নি।");
          return;
        }
        setPdfDoc(null);
        setTotalPages(0);
        setPageStates([]);
        setCurrentThumb("");
        setConvertedExcel(null);
        setFileName(file.name);
        setFileSizeMb((file.size / (1024 * 1024)).toFixed(2));
        onApplyExtracted(
          result.rows,
          result.area || voterArea,
          "replace",
          result.customColumns
        );
        if (result.customColumns.length > 0) {
          setOutputView("table");
        }
        setStatusMsg(
          `${file.name} থেকে ${enToBnDigits(result.rows.length)} জন ভোটারের তালিকা লোড হয়েছে${
            result.customColumns.length > 0
              ? ` (${enToBnDigits(result.customColumns.length)}টি কাস্টম কলামসহ)`
              : ""
          }।`
        );
      } catch {
        setErrorMsg(
          "ফাইলটি পড়া যায়নি। সঠিক Excel (.xlsx/.xls), CSV, TSV বা TXT ফাইল দিন।"
        );
      } finally {
        setIsLoadingFile(false);
      }
      return;
    }

    setErrorMsg("শুধুমাত্র PDF, Excel (.xlsx/.xls), CSV, TSV বা TXT ফাইল দিন।");
  };

  const extractSinglePageWithAi = async (
    doc: LoadedPdfDocument,
    pageNumber: number
  ): Promise<{
    rows: VoterRow[];
    area: string;
    unclearCount: number;
    rawLines: string[];
  }> => {
    const rendered = await renderPdfPageForOcr(doc, pageNumber, "high");
    setCurrentThumb(rendered.dataUrl);
    setCurrentThumbPage(pageNumber);

    const response = await fetch("/api/extract-voter-page", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        imageBase64: rendered.base64,
        mimeType: rendered.mimeType,
        pageNumber,
      }),
    });

    const payload = (await response.json()) as {
      error?: string;
      area?: string;
      lines?: string[];
      rawText?: string;
    };

    if (!response.ok) {
      throw new Error(payload.error || `পাতা ${pageNumber} পড়া যায়নি।`);
    }

    const mappedText = applyReplacementMap(
      payload.rawText ?? "",
      replacementMap
    );
    const parsed = parsePipeTextToVoters(mappedText, pageNumber);
    return {
      rows: parsed.rows,
      area: parsed.area || payload.area || "",
      unclearCount: countUnclearFields(parsed.rows),
      rawLines: payload.lines ?? [],
    };
  };

  const buildAndStoreConvertedExcel = (
    rows: VoterRow[],
    area: string,
    sourcePdfName: string,
    shouldAutoDownload: boolean
  ) => {
    if (!rows.length) return null;
    const baseName =
      sourcePdfName.replace(/\.pdf$/i, "").trim() || "voter-list";
    const built = buildVoterExcelBlob({
      rows,
      area,
      filename: `${baseName}.xlsx`,
      includePageNumber: true,
      includeAreaRow: true,
    });
    const sizeLabel =
      built.sizeBytes >= 1024 * 1024
        ? `${(built.sizeBytes / (1024 * 1024)).toFixed(2)} MB`
        : `${Math.max(1, Math.round(built.sizeBytes / 1024))} KB`;

    if (shouldAutoDownload) {
      triggerBlobDownload(built.blob, built.filename);
    }

    const meta = {
      blob: built.blob,
      filename: built.filename,
      sizeLabel,
      rowCount: rows.length,
      downloaded: shouldAutoDownload,
    };
    setConvertedExcel(meta);
    return meta;
  };

  // Local browser decoding using pdf.js operator list + CID mapping (zero AI calls)
  const runExtractAllPages = async (
    doc: LoadedPdfDocument,
    sourcePdfName?: string
  ) => {
    const pageCount = doc.numPages;
    if (!pageCount) return;

    setErrorMsg("");
    setStatusMsg("");
    setConvertedExcel(null);
    setIsRunning(true);
    abortRef.current = false;

    const initialStates: PageExtractState[] = [];
    for (let p = 1; p <= pageCount; p++) {
      initialStates.push({
        pageNumber: p,
        status: "pending",
        voterCount: 0,
        unclearCount: 0,
        area: "",
        unknownCids: [],
        decodedBy: "local",
      });
    }
    setPageStates(initialStates);

    const mergedRows: VoterRow[] = [];
    const allUnknownCids = new Set<number>();
    let unknownCidPageCount = 0;
    let failedCount = 0;

    for (let p = 1; p <= pageCount; p++) {
      if (abortRef.current) break;

      setPageStates((prev) =>
        prev.map((s) =>
          s.pageNumber === p
            ? { ...s, status: "processing", error: undefined }
            : s
        )
      );

      // Yield briefly so React paints progress cleanly across large PDFs
      await new Promise<void>((resolve) => setTimeout(resolve, 0));

      try {
        const result = await extractVoterPageLocally(doc, p);
        if (result.rows.length > 0) {
          mergedRows.push(...result.rows);
        }
        for (const cid of result.unknownCids) {
          allUnknownCids.add(cid);
        }
        if (result.unknownCids.length > 0) {
          unknownCidPageCount += 1;
        }

        onApplyExtracted([...mergedRows], voterArea, "replace");

        setPageStates((prev) =>
          prev.map((s) =>
            s.pageNumber === p
              ? {
                  ...s,
                  status: "done",
                  voterCount: result.rows.length,
                  unclearCount: countUnclearFields(result.rows),
                  area: "",
                  rawLines: result.lines,
                  unknownCids: result.unknownCids,
                  decodedBy: "local",
                }
              : s
          )
        );
      } catch (err) {
        failedCount += 1;
        const msg =
          err instanceof Error
            ? err.message
            : `পাতা ${p} লোকালি ডিকোড করা যায়নি।`;
        setPageStates((prev) =>
          prev.map((s) =>
            s.pageNumber === p ? { ...s, status: "error", error: msg } : s
          )
        );
      }
    }

    const dupCount = findDuplicateVoterIds(mergedRows).size;
    setIsRunning(false);

    if (abortRef.current) {
      setStatusMsg(
        `লোকাল ডিকোডিং থামানো হয়েছে — ${enToBnDigits(mergedRows.length)} জন ভোটার পাওয়া গেছে (কোনো AI কল হয়নি)।`
      );
      return;
    }

    // Auto-convert decoded voters to an Excel (.xlsx) workbook ready for slips
    const converted = buildAndStoreConvertedExcel(
      mergedRows,
      voterArea,
      sourcePdfName || fileName,
      autoExcelDownload
    );

    if (failedCount > 0 || unknownCidPageCount > 0) {
      const parts = [
        `লোকালি ${enToBnDigits(pageCount)} পাতা থেকে মোট ${enToBnDigits(mergedRows.length)} জন ভোটার Excel-এ রূপান্তর হয়েছে।`,
      ];
      if (unknownCidPageCount > 0) {
        parts.push(
          `${enToBnDigits(unknownCidPageCount)}টি পাতায় ${enToBnDigits(allUnknownCids.size)}টি অজানা CID আছে — চাইলে শুধু ওই পাতাগুলো AI দিয়ে পড়তে পারেন।`
        );
      }
      if (failedCount > 0) {
        parts.push(`${enToBnDigits(failedCount)}টি পাতায় সমস্যা হয়েছে।`);
      }
      setStatusMsg(parts.join(" "));
    } else {
      setStatusMsg(
        `সবগুলো ${enToBnDigits(pageCount)} পাতা অটোমেটিক Excel-এ (${converted?.filename ?? "voter-list.xlsx"}) রূপান্তর হয়েছে — মোট ${enToBnDigits(mergedRows.length)} জন ভোটার ভোটার স্লিপের জন্য প্রস্তুত${
          dupCount > 0 ? ` (${enToBnDigits(dupCount)}টি ডুপ্লিকেট সারি শনাক্ত)` : ""
        }।`
      );
      if (mergedRows.length > 0) {
        setTimeout(() => {
          onOpenSlips();
        }, 700);
      }
    }
  };

  const handleRetryLocalPage = async (pageNumber: number) => {
    if (!pdfDoc || isRunning) return;
    setIsRunning(true);
    setPageStates((prev) =>
      prev.map((s) =>
        s.pageNumber === pageNumber
          ? { ...s, status: "processing", error: undefined }
          : s
      )
    );

    try {
      const result = await extractVoterPageLocally(pdfDoc, pageNumber);
      const filteredExisting = voters.filter(
        (v) => v.pageNumber !== pageNumber
      );
      const merged = [...filteredExisting, ...result.rows].sort(
        (a, b) => (a.pageNumber ?? 0) - (b.pageNumber ?? 0)
      );
      onApplyExtracted(merged, voterArea, "replace");

      setPageStates((prev) =>
        prev.map((s) =>
          s.pageNumber === pageNumber
            ? {
                ...s,
                status: "done",
                voterCount: result.rows.length,
                unclearCount: countUnclearFields(result.rows),
                rawLines: result.lines,
                unknownCids: result.unknownCids,
                decodedBy: "local",
              }
            : s
        )
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : `পাতা ${pageNumber} আবার ডিকোড করা যায়নি।`;
      setPageStates((prev) =>
        prev.map((s) =>
          s.pageNumber === pageNumber
            ? { ...s, status: "error", error: msg }
            : s
        )
      );
    } finally {
      setIsRunning(false);
    }
  };

  const handleAiReadPages = async (pageNumbers: number[]) => {
    if (!pdfDoc || isRunning || !pageNumbers.length) return;
    setErrorMsg("");
    setIsRunning(true);

    let currentRows = [...voters];
    let currentArea = voterArea;
    let succeeded = 0;
    let failed = 0;

    for (const pageNumber of pageNumbers) {
      setPageStates((prev) =>
        prev.map((s) =>
          s.pageNumber === pageNumber
            ? { ...s, status: "processing", error: undefined }
            : s
        )
      );

      try {
        const result = await extractSinglePageWithAi(pdfDoc, pageNumber);
        const filteredExisting = currentRows.filter(
          (v) => v.pageNumber !== pageNumber
        );
        currentRows = [...filteredExisting, ...result.rows].sort(
          (a, b) => (a.pageNumber ?? 0) - (b.pageNumber ?? 0)
        );
        if (!currentArea && result.area) {
          currentArea = result.area;
        }
        onApplyExtracted(currentRows, currentArea, "replace");

        setPageStates((prev) =>
          prev.map((s) =>
            s.pageNumber === pageNumber
              ? {
                  ...s,
                  status: "done",
                  voterCount: result.rows.length,
                  unclearCount: result.unclearCount,
                  area: result.area,
                  rawLines: result.rawLines,
                  unknownCids: [],
                  decodedBy: "ai",
                }
              : s
          )
        );
        succeeded += 1;
      } catch (err) {
        failed += 1;
        const msg =
          err instanceof Error
            ? err.message
            : `পাতা ${pageNumber} AI দিয়ে পড়া যায়নি।`;
        setPageStates((prev) =>
          prev.map((s) =>
            s.pageNumber === pageNumber
              ? { ...s, status: "error", error: msg }
              : s
          )
        );
      }
    }

    setIsRunning(false);
    if (succeeded > 0 && currentRows.length > 0) {
      buildAndStoreConvertedExcel(currentRows, currentArea, fileName, false);
    }
    setStatusMsg(
      `ঐচ্ছিক AI পড়া শেষ: ${enToBnDigits(succeeded)}টি পাতা সফল${
        failed > 0 ? `, ${enToBnDigits(failed)}টি ব্যর্থ` : ""
      }। মোট ভোটার: ${enToBnDigits(currentRows.length)} জন।`
    );
  };

  const openPageViewer = async (pageNumber: number) => {
    if (!pdfDoc) return;
    setPreviewPage(pageNumber);
    setIsLoadingPreview(true);
    try {
      const rendered = await renderPdfPageForOcr(pdfDoc, pageNumber, "high");
      setPreviewImageUrl(rendered.dataUrl);
    } catch {
      setPreviewImageUrl("");
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const handleFindReplace = () => {
    if (!findText) return;
    const occurrences = pipeText.split(findText).length - 1;
    const updatedText = pipeText.split(findText).join(replaceText);
    const parsed = parsePipeTextToVoters(updatedText);
    onApplyExtracted(parsed.rows, parsed.area || voterArea, "replace");

    if (rememberReplace) {
      onUpdateReplacementMap({
        ...replacementMap,
        [findText]: replaceText,
      });
    }

    setStatusMsg(
      occurrences > 0
        ? `${enToBnDigits(occurrences)} জায়গায় বদলানো হয়েছে।`
        : `"${findText}" কোথাও পাওয়া যায়নি।`
    );
  };

  const handleApplyGlyphFixes = () => {
    const nextMap = { ...replacementMap };
    let applied = 0;
    for (const [glyph, replacement] of Object.entries(glyphDrafts)) {
      if (replacement) {
        nextMap[glyph] = replacement;
        applied += 1;
      }
    }
    if (!applied) return;
    onUpdateReplacementMap(nextMap);
    const fixedText = applyReplacementMap(pipeText, nextMap);
    const parsed = parsePipeTextToVoters(fixedText);
    onApplyExtracted(parsed.rows, parsed.area || voterArea, "replace");
    setGlyphDrafts({});
    setStatusMsg(
      `${enToBnDigits(applied)}টি ভাঙা চিহ্ন ঠিক করা হয়েছে এবং মনে রাখা হয়েছে।`
    );
  };

  const handleAddRow = () => {
    onApplyExtracted(
      [
        ...voters,
        {
          id: generateRowId(),
          serial: String(voters.length + 1),
          voterNo: "",
          name: "",
          father: "",
          mother: "",
          occupation: "",
          dob: "",
          address: "",
        },
      ],
      voterArea,
      "replace"
    );
    setOutputView("table");
  };

  const handleDeleteRow = (id: string) => {
    onApplyExtracted(
      voters.filter((v) => v.id !== id),
      voterArea,
      "replace"
    );
  };

  const handleCopy = async () => {
    if (!pipeText) return;
    try {
      await navigator.clipboard.writeText(pipeText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard errors
    }
  };

  const handleExportFilteredExcel = () => {
    if (!visibleRows.length) return;
    const baseName = fileName
      ? fileName.replace(/\.(pdf|xlsx|xls|csv|tsv|txt)$/i, "").trim()
      : "voter-list";
    const exportFilename = `${baseName || "voter-list"}${
      hasActiveFilter ? "-filtered" : ""
    }.xlsx`;
    const hasPageNumbers = visibleRows.some(
      (r) => typeof r.pageNumber === "number" && r.pageNumber > 0
    );

    exportVotersToExcel({
      rows: visibleRows,
      area: voterArea,
      filename: exportFilename,
      selectedFields: ALL_STANDARD_FIELDS,
      selectedCustomColumns: customColumns,
      includePageNumber: hasPageNumbers,
      includeAreaRow: false,
    });

    setStatusMsg(
      `${exportFilename} ফাইলে ${enToBnDigits(visibleRows.length)} জন ${
        hasActiveFilter ? "ফিল্টারকৃত " : ""
      }ভোটারের তালিকা সঠিক কলাম হেডারসহ এক্সপোর্ট হয়েছে।`
    );
  };

  const donePages = pageStates.filter((p) => p.status === "done").length;

  return (
    <div className="space-y-4">
      {/* Unified Upload + PDF Controls Bar (single compact surface, no extra boxes) */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setActiveDrag(true);
        }}
        onDragLeave={() => setActiveDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setActiveDrag(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void handleUploadFile(f);
        }}
        className={`bg-white border rounded-xl p-5 transition-colors ${
          activeDrag
            ? "border-[#0b6b3a] bg-[#eff7f2]"
            : "border-[#dce2dd]"
        }`}
      >
        <input
          ref={pdfInputRef}
          type="file"
          accept=".pdf,application/pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleUploadFile(f);
            e.target.value = "";
          }}
        />
        <input
          ref={excelInputRef}
          type="file"
          accept=".xlsx,.xls,.csv,.tsv,.txt"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleUploadFile(f);
            e.target.value = "";
          }}
        />

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-[#16201a]">
              ১. ভোটার তালিকা আপলোড (PDF / Excel)
            </h1>
            <p className="text-xs text-[#526058] mt-0.5">
              {fileName
                ? `${fileName} · ${fileSizeMb} MB${totalPages ? ` · ${enToBnDigits(totalPages)} পাতা` : ""}`
                : "ব্রাউজারে লোকালি PDF (pdf.js CID ডিকোড — AI ছাড়াই) অথবা Excel (.xlsx), CSV, TXT আপলোড করুন।"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <label className="inline-flex items-center gap-1.5 text-xs text-[#3b4740] cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={autoExcelDownload}
                onChange={(e) => setAutoExcelDownload(e.target.checked)}
                className="accent-[#0b6b3a]"
              />
              অটো Excel ডাউনলোড
            </label>

            <button
              type="button"
              disabled={isRunning || isLoadingFile}
              onClick={() => pdfInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0b6b3a] text-white text-xs font-medium hover:bg-[#09552e] disabled:opacity-50 whitespace-nowrap"
            >
              {isLoadingFile ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              PDF আপলোড
            </button>

            <button
              type="button"
              disabled={isRunning || isLoadingFile}
              onClick={() => excelInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#0b6b3a] bg-white text-[#0b6b3a] text-xs font-medium hover:bg-[#eff7f2] disabled:opacity-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Excel / CSV আপলোড
            </button>
          </div>
        </div>

        {/* Live Automatic Local PDF Decoding Progress (no AI calls by default) */}
        {pdfDoc ? (
          <div
            className={`mt-4 pt-4 border-t border-[#e8ede9] ${
              currentThumb
                ? "grid grid-cols-1 lg:grid-cols-[1fr_220px] gap-4 items-start"
                : ""
            }`}
          >
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-[#16201a] tabular-nums">
                  {isRunning ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0b6b3a]" />
                  ) : null}
                  <span className="font-medium">
                    {isRunning
                      ? `লোকাল ডিকোডিং চলছে... (${enToBnDigits(donePages)}/${enToBnDigits(totalPages)} পাতা)`
                      : `সম্পন্ন: ${enToBnDigits(donePages)}/${enToBnDigits(totalPages)} পাতা · মোট ${enToBnDigits(voters.length)} জন ভোটার`}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {isRunning ? (
                    <button
                      type="button"
                      onClick={() => {
                        abortRef.current = true;
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#b91c1c] text-white text-xs font-medium hover:bg-[#991b1b] whitespace-nowrap"
                    >
                      <Square className="w-3 h-3" />
                      থামান
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void runExtractAllPages(pdfDoc)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#cfd8d2] text-xs font-medium text-[#16201a] hover:bg-[#f4f6f4] whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      সব পাতা লোকালি আবার পড়ুন
                    </button>
                  )}
                </div>
              </div>

              {/* Progress bar */}
              {totalPages > 0 ? (
                <div className="w-full h-1.5 rounded-full bg-[#e8ede9] overflow-hidden">
                  <div
                    className="h-full bg-[#0b6b3a] transition-all duration-150"
                    style={{
                      width: `${Math.min(100, Math.round((donePages / totalPages) * 100))}%`,
                    }}
                  />
                </div>
              ) : null}

              {pageStates.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {pageStates.map((ps) => {
                    const unknownCount = ps.unknownCids?.length ?? 0;
                    const hasUnknown = ps.status === "done" && unknownCount > 0;
                    const isAiDecoded =
                      ps.status === "done" && ps.decodedBy === "ai";
                    return (
                      <div
                        key={ps.pageNumber}
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] tabular-nums ${
                          hasUnknown
                            ? "border-[#f59e0b] bg-[#fffbeb] text-[#92400e]"
                            : isAiDecoded
                              ? "border-[#93c5fd] bg-[#eff6ff] text-[#1e40af]"
                              : ps.status === "done"
                                ? "border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]"
                                : ps.status === "processing"
                                  ? "border-[#0b6b3a] bg-[#eff7f2] text-[#0b6b3a]"
                                  : ps.status === "error"
                                    ? "border-[#fecaca] bg-[#fef2f2] text-[#991b1b]"
                                    : "border-[#e3e8e4] bg-[#f9faf9] text-[#6b7670]"
                        }`}
                      >
                        <span>পাতা {enToBnDigits(ps.pageNumber)}</span>
                        {ps.status === "processing" ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : ps.status === "done" ? (
                          <span>
                            ({enToBnDigits(ps.voterCount)})
                            {hasUnknown
                              ? ` · ${enToBnDigits(unknownCount)} অজানা`
                              : isAiDecoded
                                ? " · AI"
                                : ""}
                          </span>
                        ) : ps.status === "error" && !isRunning ? (
                          <button
                            type="button"
                            onClick={() =>
                              void handleRetryLocalPage(ps.pageNumber)
                            }
                            title={ps.error || "লোকালি আবার চেষ্টা করুন"}
                          >
                            <RotateCcw className="w-3 h-3" />
                          </button>
                        ) : null}
                        {hasUnknown && !isRunning ? (
                          <button
                            type="button"
                            onClick={() => void handleAiReadPages([ps.pageNumber])}
                            title={`অজানা CID (${ps.unknownCids!.join(", ")}) — ঐচ্ছিক AI দিয়ে পড়ুন`}
                            className="text-[#b45309] hover:text-[#78350f]"
                          >
                            <Sparkles className="w-3 h-3" />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => void openPageViewer(ps.pageNumber)}
                          title="মূল পাতা দেখুন"
                        >
                          <Eye className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {/* Unknown CID Summary & Optional AI Fallback (shown ONLY when unknown CIDs exist) */}
              {(() => {
                const unknownPages = pageStates.filter(
                  (ps) =>
                    ps.status === "done" &&
                    ps.unknownCids &&
                    ps.unknownCids.length > 0
                );
                if (!unknownPages.length) return null;
                const uniqueUnknownCids = Array.from(
                  new Set(unknownPages.flatMap((ps) => ps.unknownCids ?? []))
                ).sort((a, b) => a - b);

                return (
                  <div className="rounded-lg border border-[#f59e0b] bg-[#fffbeb] p-3 space-y-2 text-xs text-[#92400e]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#b45309]" />
                        <div>
                          <div className="font-semibold">
                            {enToBnDigits(unknownPages.length)}টি পাতায়{" "}
                            {enToBnDigits(uniqueUnknownCids.length)}টি অজানা CID পাওয়া গেছে
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] tabular-nums">
                            অজানা CID: {uniqueUnknownCids.join(", ")}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() =>
                          void handleAiReadPages(
                            unknownPages.map((p) => p.pageNumber)
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#b45309] text-white text-xs font-medium hover:bg-[#92400e] disabled:opacity-50 whitespace-nowrap"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        শুধু এই পাতাগুলো AI দিয়ে পড়ুন ({enToBnDigits(unknownPages.length)})
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[#fde68a]">
                      {unknownPages.map((ps) => (
                        <button
                          key={`ai_${ps.pageNumber}`}
                          type="button"
                          disabled={isRunning}
                          onClick={() => void handleAiReadPages([ps.pageNumber])}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#f59e0b] bg-white text-[11px] text-[#92400e] hover:bg-[#fef3c7] disabled:opacity-50 tabular-nums"
                        >
                          <Sparkles className="w-3 h-3" />
                          পাতা {enToBnDigits(ps.pageNumber)} [{ps.unknownCids!.join(", ")}] — AI
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>

            {currentThumb ? (
              <div className="border border-[#dce2dd] rounded-lg overflow-hidden bg-white">
                <img
                  src={currentThumb}
                  alt={`PDF পাতা ${currentThumbPage ?? 1}`}
                  className="w-full h-auto max-h-[150px] object-contain"
                />
              </div>
            ) : null}
          </div>
        ) : null}

        {errorMsg ? (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#fecaca] bg-[#fef2f2] p-2.5 text-xs text-[#991b1b]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        {convertedExcel && !isRunning ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#bbf7d0] bg-[#f0fdf4] px-3.5 py-2.5 text-xs text-[#166534]">
            <div className="flex items-center gap-2 min-w-0">
              <FileSpreadsheet className="w-4 h-4 shrink-0 text-[#0b6b3a]" />
              <div className="min-w-0">
                <span className="font-semibold break-all">
                  {convertedExcel.filename}
                </span>
                <span className="mx-1.5 text-[#526058]">·</span>
                <span className="tabular-nums">
                  {enToBnDigits(convertedExcel.rowCount)} জন ভোটার
                </span>
                <span className="mx-1.5 text-[#526058]">·</span>
                <span className="tabular-nums">{convertedExcel.sizeLabel}</span>
                <span className="ml-2 font-medium text-[#0b6b3a]">
                  {convertedExcel.downloaded
                    ? "✓ Excel ডাউনলোড হয়েছে ও স্লিপ প্রস্তুত"
                    : "✓ Excel তৈরি হয়েছে ও স্লিপ প্রস্তুত"}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  triggerBlobDownload(
                    convertedExcel.blob,
                    convertedExcel.filename
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#0b6b3a] bg-white text-[#0b6b3a] text-xs font-medium hover:bg-[#eff7f2] whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Excel ডাউনলোড
              </button>
              <button
                type="button"
                onClick={onOpenSlips}
                className="px-3 py-1.5 rounded-lg bg-[#0b6b3a] text-white text-xs font-medium hover:bg-[#09552e] whitespace-nowrap"
              >
                ভোটার স্লিপ দেখুন ↓
              </button>
            </div>
          </div>
        ) : null}

        {statusMsg ? (
          <div className="mt-3 text-xs font-medium text-[#0b6b3a]">
            {statusMsg}
          </div>
        ) : null}
      </div>

      {/* Single Unified Voter Data View */}
      <div className="bg-white border border-[#dce2dd] rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-[#e3e8e4] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center p-0.5 bg-[#f1f4f2] rounded-lg">
              <button
                type="button"
                onClick={() => setOutputView("pipe")}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  outputView === "pipe"
                    ? "bg-white text-[#16201a] shadow-xs"
                    : "text-[#526058] hover:text-[#16201a]"
                }`}
              >
                পাইপ টেক্সট
              </button>
              <button
                type="button"
                onClick={() => setOutputView("table")}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  outputView === "table"
                    ? "bg-white text-[#16201a] shadow-xs"
                    : "text-[#526058] hover:text-[#16201a]"
                }`}
              >
                টেবিল ({enToBnDigits(voters.length)})
              </button>
            </div>

            <div className="text-xs text-[#526058] tabular-nums">
              <span>{enToBnDigits(voters.length)} জন ভোটার</span>
              {unclearTotal > 0 ? (
                <>
                  <span aria-hidden="true" className="mx-1.5">
                    ·
                  </span>
                  <span className="text-[#b45309] font-medium">
                    {enToBnDigits(unclearTotal)}টি অস্পষ্ট [?]
                  </span>
                </>
              ) : null}
              {duplicateIds.size > 0 ? (
                <>
                  <span aria-hidden="true" className="mx-1.5">
                    ·
                  </span>
                  <span className="text-[#b91c1c] font-medium">
                    {enToBnDigits(duplicateIds.size)}টি ডুপ্লিকেট
                  </span>
                </>
              ) : null}
              {savedAt ? (
                <>
                  <span aria-hidden="true" className="mx-1.5">
                    ·
                  </span>
                  <span className="text-[#6b7670]">
                    ব্রাউজারে সংরক্ষিত{" "}
                    {new Date(savedAt).toLocaleTimeString("bn-BD", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {duplicateIds.size > 0 ? (
              <button
                type="button"
                onClick={() => {
                  const { cleaned, removedCount } =
                    removeDuplicateVoters(voters);
                  onApplyExtracted(cleaned, voterArea, "replace");
                  setOnlyDuplicates(false);
                  setStatusMsg(
                    `${enToBnDigits(removedCount)}টি ডুপ্লিকেট ভোটার বাদ দেওয়া হয়েছে।`
                  );
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#fecaca] bg-[#fef2f2] text-xs font-medium text-[#b91c1c] hover:bg-[#fee2e2] whitespace-nowrap"
              >
                ডুপ্লিকেট মুছুন
              </button>
            ) : null}
            {voters.length > 0 ? (
              confirmClear ? (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      onClearAll();
                      setConfirmClear(false);
                      setPdfDoc(null);
                      setPageStates([]);
                      setCurrentThumb("");
                      setConvertedExcel(null);
                      setFileName("");
                      setTotalPages(0);
                      setStatusMsg("তালিকা খালি করা হয়েছে।");
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#b91c1c] text-white text-xs font-medium whitespace-nowrap"
                  >
                    নিশ্চিত মুছুন
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="px-2 py-1.5 rounded-lg border border-[#cfd8d2] text-xs text-[#526058] whitespace-nowrap"
                  >
                    বাতিল
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs font-medium text-[#526058] hover:text-[#b91c1c] hover:border-[#fecaca] whitespace-nowrap"
                >
                  খালি করুন
                </button>
              )
            ) : null}
            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs font-medium text-[#16201a] hover:bg-[#f4f6f4] whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              নতুন সারি
            </button>
            <button
              type="button"
              disabled={!pipeText}
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs font-medium text-[#16201a] hover:bg-[#f4f6f4] disabled:opacity-40 whitespace-nowrap"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-[#0b6b3a]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copied ? "কপি হয়েছে" : "কপি"}
            </button>
            <button
              type="button"
              disabled={!voters.length}
              onClick={() => downloadTextFile(pipeText, "voter-list.txt")}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs font-medium text-[#16201a] hover:bg-[#f4f6f4] disabled:opacity-40 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              TXT
            </button>
            <button
              type="button"
              disabled={!voters.length}
              onClick={() => downloadCsvFile(voters, voterArea)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs font-medium text-[#16201a] hover:bg-[#f4f6f4] disabled:opacity-40 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
            <button
              type="button"
              disabled={!voters.length}
              onClick={() => setShowExportModal(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#0b6b3a] bg-[#eff7f2] text-xs font-medium text-[#0b6b3a] hover:bg-[#dff0e6] disabled:opacity-40 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Excel এক্সপোর্ট
            </button>
            <button
              type="button"
              onClick={() => setShowFixer((prev) => !prev)}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap ${
                showFixer || unknownGlyphs.length > 0
                  ? "border-[#f59e0b] bg-[#fffbeb] text-[#92400e]"
                  : "border-[#cfd8d2] text-[#3b4740] hover:bg-[#f4f6f4]"
              }`}
            >
              ভুল সংশোধন
              {unknownGlyphs.length > 0
                ? ` (${enToBnDigits(unknownGlyphs.length)})`
                : ""}
            </button>
            <button
              type="button"
              onClick={onOpenSlips}
              className="px-3 py-1.5 rounded-lg bg-[#0b6b3a] text-white text-xs font-medium hover:bg-[#09552e] whitespace-nowrap"
            >
              স্লিপে দেখুন ↓
            </button>
          </div>
        </div>

        {/* Inline Collapsible Find & Replace / Broken Glyph Fixer */}
        {showFixer || unknownGlyphs.length > 0 ? (
          <div className="px-5 py-3 bg-[#fafbfa] border-b border-[#e3e8e4] space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={findText}
                onChange={(e) => setFindText(e.target.value)}
                placeholder="ভুল লেখা খুঁজুন"
                className="w-40 px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] bg-white text-xs"
              />
              <input
                type="text"
                value={replaceText}
                onChange={(e) => setReplaceText(e.target.value)}
                placeholder="সঠিক লেখা বসান"
                className="w-40 px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] bg-white text-xs"
              />
              <label className="inline-flex items-center gap-1.5 text-xs text-[#3b4740] cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberReplace}
                  onChange={(e) => setRememberReplace(e.target.checked)}
                  className="accent-[#0b6b3a]"
                />
                মনে রাখুন
              </label>
              <button
                type="button"
                disabled={!findText}
                onClick={handleFindReplace}
                className="px-3 py-1.5 rounded-lg bg-[#0b6b3a] text-white text-xs font-medium disabled:opacity-40"
              >
                সব বদলান
              </button>
            </div>

            {unknownGlyphs.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#e8ede9]">
                <span className="text-xs text-[#92400e] font-medium">
                  ভাঙা চিহ্ন:
                </span>
                {unknownGlyphs.slice(0, 12).map((g) => (
                  <div
                    key={g.char}
                    className="inline-flex items-center gap-1.5 bg-white border border-[#f59e0b] rounded px-2 py-1 text-xs"
                    title={g.contexts.join(" ‖ ")}
                  >
                    <span className="font-bold text-[#16201a]">{g.char}</span>
                    <input
                      type="text"
                      value={glyphDrafts[g.char] ?? ""}
                      onChange={(e) =>
                        setGlyphDrafts((prev) => ({
                          ...prev,
                          [g.char]: e.target.value,
                        }))
                      }
                      placeholder="সঠিক"
                      className="w-16 px-1.5 py-0.5 border border-[#dce2dd] rounded text-xs"
                    />
                  </div>
                ))}
                <button
                  type="button"
                  onClick={handleApplyGlyphFixes}
                  className="px-3 py-1 rounded bg-[#b45309] text-white text-xs font-medium"
                >
                  চিহ্ন বদলান
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        {outputView === "pipe" ? (
          <div className="p-4 space-y-2">
            <div className="text-xs text-[#526058]">
              ক্রমিক নং | ভোটার নং | নাম | পিতা | মাতা | পেশা | জন্ম তারিখ | ঠিকানা (প্রতি লাইনে একজন)
            </div>
            <textarea
              value={pipeText}
              onChange={(e) => {
                const parsed = parsePipeTextToVoters(e.target.value);
                onApplyExtracted(
                  parsed.rows,
                  parsed.area || voterArea,
                  "replace"
                );
              }}
              placeholder="১ | ১২৩৪৫৬৭৮৯০ | নমুনা নাম | পিতার নাম | মাতার নাম | কৃষক | ০১/০১/১৯৯০ | গ্রাম, ডাকঘর, উপজেলা"
              spellCheck={false}
              className="w-full min-h-[260px] max-h-[520px] p-3.5 rounded-lg border border-[#dce2dd] bg-[#fafbfa] text-[13px] leading-relaxed text-[#16201a] font-mono tabular-nums focus:outline-none focus:border-[#0b6b3a] focus:bg-white"
            />
          </div>
        ) : (
          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 max-w-xs">
                <Search className="w-3.5 h-3.5 text-[#7a877f] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="নাম, ভোটার নং বা ঠিকানা খুঁজুন..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#cfd8d2] text-xs bg-[#fafbfa] focus:outline-none focus:border-[#0b6b3a] focus:bg-white"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-[#3b4740] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={onlyUnclear}
                    onChange={(e) => setOnlyUnclear(e.target.checked)}
                    className="accent-[#b45309]"
                  />
                  শুধু অস্পষ্ট [?] দেখান
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-[#3b4740] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={onlyDuplicates}
                    onChange={(e) => setOnlyDuplicates(e.target.checked)}
                    className="accent-[#b91c1c]"
                  />
                  শুধু ডুপ্লিকেট ({enToBnDigits(duplicateIds.size)})
                </label>

                {addingColumn ? (
                  <div className="inline-flex items-center gap-1">
                    <input
                      type="text"
                      autoFocus
                      value={newColumnDraft}
                      onChange={(e) => setNewColumnDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && newColumnDraft.trim()) {
                          e.preventDefault();
                          onAddCustomColumn(newColumnDraft.trim());
                          setNewColumnDraft("");
                          setAddingColumn(false);
                        } else if (e.key === "Escape") {
                          setAddingColumn(false);
                          setNewColumnDraft("");
                        }
                      }}
                      placeholder="কলামের নাম (যেমন: মোবাইল)"
                      className="w-36 px-2 py-1 rounded-lg border border-[#0b6b3a] text-xs bg-white focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={!newColumnDraft.trim()}
                      onClick={() => {
                        if (!newColumnDraft.trim()) return;
                        onAddCustomColumn(newColumnDraft.trim());
                        setNewColumnDraft("");
                        setAddingColumn(false);
                      }}
                      className="px-2 py-1 rounded-lg bg-[#0b6b3a] text-white text-xs font-medium disabled:opacity-40"
                    >
                      যোগ
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddingColumn(false);
                        setNewColumnDraft("");
                      }}
                      className="p-1 text-[#526058] hover:text-[#16201a]"
                      aria-label="বাতিল"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAddingColumn(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#cfd8d2] text-xs font-medium text-[#0b6b3a] hover:bg-[#eff7f2] hover:border-[#0b6b3a] whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    কাস্টম কলাম
                  </button>
                )}

                <button
                  type="button"
                  disabled={!visibleRows.length}
                  onClick={handleExportFilteredExcel}
                  title="বর্তমান টেবিলে দেখানো ভোটার তালিকা সঠিক কলাম হেডারসহ Excel (.xlsx) ফাইলে ডাউনলোড করুন"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0b6b3a] text-white text-xs font-medium hover:bg-[#09552e] disabled:opacity-40 whitespace-nowrap tabular-nums"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  {hasActiveFilter
                    ? `ফিল্টারকৃত Excel (${enToBnDigits(visibleRows.length)})`
                    : `Excel ডাউনলোড (${enToBnDigits(visibleRows.length)})`}
                </button>
              </div>
            </div>

            {visibleRows.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#526058]">
                কোনো ভোটার তথ্য পাওয়া যায়নি।
              </div>
            ) : (
              <div className="overflow-x-auto border border-[#e3e8e4] rounded-lg max-h-[480px]">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="sticky top-0 bg-[#f4f6f4] text-[#3b4740] border-b border-[#e3e8e4]">
                    <tr>
                      {COLUMNS.map((col) => (
                        <th
                          key={col.key}
                          className={`px-2 py-2 font-semibold whitespace-nowrap ${col.width}`}
                        >
                          {col.label}
                        </th>
                      ))}
                      {customColumns.map((colName) => (
                        <th
                          key={`custom_${colName}`}
                          className="px-2 py-2 font-semibold whitespace-nowrap min-w-[130px] bg-[#eff7f2] text-[#0b6b3a]"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span>{colName}</span>
                            <button
                              type="button"
                              onClick={() => onRemoveCustomColumn(colName)}
                              title={`"${colName}" কলাম মুছুন`}
                              className="p-0.5 text-[#526058] hover:text-[#b91c1c]"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        </th>
                      ))}
                      <th className="px-2 py-2 w-16 text-center"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eef1ef]">
                    {visibleRows.map((row) => {
                      const isDup = duplicateIds.has(row.id);
                      return (
                        <tr
                          key={row.id}
                          className={
                            isDup
                              ? "bg-[#fef2f2]/60 hover:bg-[#fef2f2]"
                              : "hover:bg-[#f9fbf9]"
                          }
                        >
                          {COLUMNS.map((col) => {
                            const val = row[col.key] ?? "";
                            const unclear = val.includes("[?]");
                            const dupCell = isDup && col.key === "voterNo";
                            return (
                              <td key={col.key} className="p-1">
                                <input
                                  type="text"
                                  value={val}
                                  onChange={(e) =>
                                    onUpdateRow(row.id, col.key, e.target.value)
                                  }
                                  className={`w-full px-1.5 py-1 rounded border text-xs bg-transparent focus:outline-none focus:bg-white ${
                                    col.key === "serial" ||
                                    col.key === "voterNo" ||
                                    col.key === "dob"
                                      ? "tabular-nums"
                                      : ""
                                  } ${
                                    dupCell
                                      ? "border-[#ef4444] bg-[#fef2f2] text-[#991b1b] font-medium"
                                      : unclear
                                        ? "border-[#f59e0b] bg-[#fffbeb] text-[#92400e]"
                                        : "border-transparent focus:border-[#0b6b3a] text-[#16201a]"
                                  }`}
                                />
                              </td>
                            );
                          })}
                          {customColumns.map((colName) => {
                            const val = row.customFields?.[colName] ?? "";
                            return (
                              <td
                                key={`custom_${colName}`}
                                className="p-1 bg-[#f7fbf8]"
                              >
                                <input
                                  type="text"
                                  value={val}
                                  onChange={(e) =>
                                    onUpdateCustomField(
                                      row.id,
                                      colName,
                                      e.target.value
                                    )
                                  }
                                  placeholder="—"
                                  className="w-full px-1.5 py-1 rounded border border-transparent focus:border-[#0b6b3a] text-xs bg-transparent focus:outline-none focus:bg-white text-[#16201a]"
                                />
                              </td>
                            );
                          })}
                        <td className="p-1 text-center whitespace-nowrap">
                          {pdfDoc && row.pageNumber ? (
                            <button
                              type="button"
                              onClick={() => void openPageViewer(row.pageNumber!)}
                              title={`পাতা ${row.pageNumber} দেখুন`}
                              className="p-1 text-[#526058] hover:text-[#0b6b3a]"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(row.id)}
                            title="সারি মুছুন"
                            className="p-1 text-[#8a968e] hover:text-[#b91c1c]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Original PDF Page Inspection Modal */}
      {previewPage !== null ? (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setPreviewPage(null)}
        >
          <div
            className="bg-white rounded-xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-[#dce2dd]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[#e3e8e4] flex items-center justify-between">
              <div className="text-sm font-semibold text-[#16201a] tabular-nums">
                মূল PDF পাতা {enToBnDigits(previewPage)} — যাচাইয়ের জন্য
              </div>
              <button
                type="button"
                onClick={() => setPreviewPage(null)}
                className="p-1 text-[#526058] hover:text-[#16201a]"
                aria-label="বন্ধ করুন"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-auto flex-1 bg-[#f4f6f4] flex items-start justify-center">
              {isLoadingPreview ? (
                <div className="py-16 flex items-center gap-2 text-sm text-[#526058]">
                  <Loader2 className="w-5 h-5 animate-spin text-[#0b6b3a]" />
                  <span>উচ্চ-মানের ছবি তৈরি হচ্ছে...</span>
                </div>
              ) : previewImageUrl ? (
                <img
                  src={previewImageUrl}
                  alt={`PDF পাতা ${previewPage}`}
                  className="max-w-full h-auto border border-[#cfd8d2] bg-white"
                />
              ) : (
                <p className="py-12 text-xs text-[#b91c1c]">
                  পাতার ছবি দেখানো যায়নি।
                </p>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <ExcelExportModal
        open={showExportModal}
        voters={voters}
        visibleRows={visibleRows}
        duplicateCount={duplicateIds.size}
        hasActiveFilter={hasActiveFilter}
        customColumns={customColumns}
        voterArea={voterArea}
        slipConfig={slipConfig}
        onAddCustomColumn={onAddCustomColumn}
        onRemoveCustomColumn={onRemoveCustomColumn}
        onClose={() => setShowExportModal(false)}
        onExported={(msg) => setStatusMsg(msg)}
      />
    </div>
  );
}
