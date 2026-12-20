import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Search,
  Square,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { OcrQuality, PageExtractState, VoterRow } from "../types.ts";
import {
  loadPdfFromFile,
  renderPdfPageForOcr,
  renderPdfThumbnail,
  type LoadedPdfDocument,
} from "../utils/pdfRenderer.ts";
import {
  applyReplacementMap,
  countUnclearFields,
  downloadCsvFile,
  downloadExcelFile,
  downloadTextFile,
  enToBnDigits,
  formatDatasetToPipeText,
  generateRowId,
  parsePipeTextToVoters,
  parseSpreadsheetFile,
  rowHasUnclear,
  scanUnknownGlyphs,
} from "../utils/voterUtils.ts";

interface PdfExtractorPanelProps {
  voters: VoterRow[];
  voterArea: string;
  replacementMap: Record<string, string>;
  onApplyExtracted: (
    rows: VoterRow[],
    area: string,
    mode: "replace" | "append"
  ) => void;
  onUpdateRow: (id: string, field: keyof VoterRow, value: string) => void;
  onUpdateReplacementMap: (nextMap: Record<string, string>) => void;
  onOpenSlips: () => void;
}

const COLUMNS: Array<{ key: keyof VoterRow; label: string; width: string }> = [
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
  voterArea,
  replacementMap,
  onApplyExtracted,
  onUpdateRow,
  onUpdateReplacementMap,
  onOpenSlips,
}: PdfExtractorPanelProps) {
  const [pdfDoc, setPdfDoc] = useState<LoadedPdfDocument | null>(null);
  const [fileName, setFileName] = useState("");
  const [fileSizeMb, setFileSizeMb] = useState("");
  const [totalPages, setTotalPages] = useState(0);
  const [startPage, setStartPage] = useState(1);
  const [endPage, setEndPage] = useState(10);
  const [quality, setQuality] = useState<OcrQuality>("high");
  const [appendMode, setAppendMode] = useState(false);

  const [isRunning, setIsRunning] = useState(false);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [pageStates, setPageStates] = useState<PageExtractState[]>([]);
  const [outputView, setOutputView] = useState<"pipe" | "table">("pipe");
  const [onlyUnclear, setOnlyUnclear] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [copied, setCopied] = useState(false);
  const [previewPage, setPreviewPage] = useState<number | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState("");
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [activeDrag, setActiveDrag] = useState(false);
  const [currentThumb, setCurrentThumb] = useState("");
  const [currentThumbPage, setCurrentThumbPage] = useState<number | null>(null);

  const [showFixer, setShowFixer] = useState(false);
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

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return voters.filter((row) => {
      if (onlyUnclear && !rowHasUnclear(row)) return false;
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
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [voters, onlyUnclear, searchQuery]);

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
        setStartPage(1);
        setEndPage(Math.min(10, doc.numPages));

        const firstThumb = await renderPdfThumbnail(doc, 1, 360);
        setCurrentThumb(firstThumb);
        setCurrentThumbPage(1);
      } catch {
        setErrorMsg(
          "PDF ফাইলটি খোলা যায়নি। ফাইলটি পাসওয়ার্ড-সুরক্ষিত বা নষ্ট হতে পারে।"
        );
        setPdfDoc(null);
        setTotalPages(0);
      } finally {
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
        setFileName(file.name);
        setFileSizeMb((file.size / (1024 * 1024)).toFixed(2));
        onApplyExtracted(result.rows, result.area || voterArea, "replace");
        setStatusMsg(
          `${file.name} থেকে ${enToBnDigits(result.rows.length)} জন ভোটারের তালিকা লোড হয়েছে।`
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

  const extractSinglePage = async (
    doc: LoadedPdfDocument,
    pageNumber: number
  ): Promise<{
    rows: VoterRow[];
    area: string;
    unclearCount: number;
    rawLines: string[];
  }> => {
    const rendered = await renderPdfPageForOcr(doc, pageNumber, quality);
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

  const handleStartExtraction = async () => {
    if (!pdfDoc || isRunning) return;
    const from = Math.max(1, Math.min(startPage, totalPages));
    const to = Math.max(from, Math.min(endPage, totalPages));

    setErrorMsg("");
    setStatusMsg("");
    setIsRunning(true);
    abortRef.current = false;

    const initialStates: PageExtractState[] = [];
    for (let p = from; p <= to; p++) {
      initialStates.push({
        pageNumber: p,
        status: "pending",
        voterCount: 0,
        unclearCount: 0,
        area: "",
      });
    }
    setPageStates(initialStates);

    const allRows: VoterRow[] = appendMode ? [...voters] : [];
    let detectedArea = appendMode ? voterArea : "";

    for (let p = from; p <= to; p++) {
      if (abortRef.current) break;

      setPageStates((prev) =>
        prev.map((s) =>
          s.pageNumber === p
            ? { ...s, status: "processing", error: undefined }
            : s
        )
      );

      try {
        const result = await extractSinglePage(pdfDoc, p);
        if (!detectedArea && result.area) {
          detectedArea = result.area;
        }
        allRows.push(...result.rows);
        onApplyExtracted([...allRows], detectedArea, "replace");

        setPageStates((prev) =>
          prev.map((s) =>
            s.pageNumber === p
              ? {
                  ...s,
                  status: "done",
                  voterCount: result.rows.length,
                  unclearCount: result.unclearCount,
                  area: result.area,
                  rawLines: result.rawLines,
                }
              : s
          )
        );
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : `পাতা ${p} পড়তে সমস্যা হয়েছে।`;
        setPageStates((prev) =>
          prev.map((s) =>
            s.pageNumber === p ? { ...s, status: "error", error: msg } : s
          )
        );
      }
    }

    setIsRunning(false);
  };

  const handleRetryPage = async (pageNumber: number) => {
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
      const result = await extractSinglePage(pdfDoc, pageNumber);
      const filteredExisting = voters.filter(
        (v) => v.pageNumber !== pageNumber
      );
      onApplyExtracted(
        [...filteredExisting, ...result.rows],
        voterArea || result.area,
        "replace"
      );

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
              }
            : s
        )
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : `পাতা ${pageNumber} আবার পড়া যায়নি।`;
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

  const handleNextTenPages = () => {
    if (!totalPages) return;
    const nextStart = Math.min(endPage + 1, totalPages);
    const nextEnd = Math.min(nextStart + 9, totalPages);
    setStartPage(nextStart);
    setEndPage(nextEnd);
    setAppendMode(true);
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
                : "পুরনো ফন্ট/স্ক্যান করা PDF অথবা Excel (.xlsx), CSV, TXT ফাইল আপলোড বা টেনে আনুন।"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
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

        {/* Inline PDF Extraction Controls (only shown when a PDF is loaded) */}
        {pdfDoc ? (
          <div className="mt-4 pt-4 border-t border-[#e8ede9] grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-4 items-start">
            <div className="space-y-3">
              <div className="flex flex-wrap items-end gap-3">
                <label className="text-xs text-[#3b4740]">
                  শুরু পাতা
                  <input
                    type="number"
                    min={1}
                    max={totalPages}
                    value={startPage}
                    disabled={isRunning}
                    onChange={(e) =>
                      setStartPage(Math.max(1, Number(e.target.value) || 1))
                    }
                    className="mt-1 block w-20 px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-sm tabular-nums"
                  />
                </label>

                <label className="text-xs text-[#3b4740]">
                  শেষ পাতা
                  <input
                    type="number"
                    min={1}
                    max={totalPages}
                    value={endPage}
                    disabled={isRunning}
                    onChange={(e) =>
                      setEndPage(Math.max(1, Number(e.target.value) || 1))
                    }
                    className="mt-1 block w-20 px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-sm tabular-nums"
                  />
                </label>

                <label className="text-xs text-[#3b4740]">
                  স্পষ্টতা
                  <select
                    value={quality}
                    disabled={isRunning}
                    onChange={(e) => setQuality(e.target.value as OcrQuality)}
                    className="mt-1 block px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs bg-white h-[34px]"
                  >
                    <option value="standard">সাধারণ (দ্রুত)</option>
                    <option value="high">উচ্চ (যুক্তাক্ষর স্পষ্ট)</option>
                    <option value="ultra">সর্বোচ্চ (ঝাপসা স্ক্যান)</option>
                  </select>
                </label>

                {!isRunning ? (
                  <button
                    type="button"
                    onClick={() => void handleStartExtraction()}
                    className="inline-flex items-center gap-1.5 px-4 h-[34px] rounded-lg bg-[#0b6b3a] text-white text-xs font-medium hover:bg-[#09552e] whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    এক্সট্রাক্ট শুরু করুন
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      abortRef.current = true;
                    }}
                    className="inline-flex items-center gap-1.5 px-4 h-[34px] rounded-lg bg-[#b91c1c] text-white text-xs font-medium hover:bg-[#991b1b] whitespace-nowrap"
                  >
                    <Square className="w-3 h-3" />
                    থামান
                  </button>
                )}

                {totalPages > endPage ? (
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={handleNextTenPages}
                    className="px-3 h-[34px] rounded-lg border border-[#cfd8d2] text-xs font-medium text-[#16201a] hover:bg-[#f4f6f4] disabled:opacity-50 whitespace-nowrap"
                  >
                    পরের ১০ পাতা ({enToBnDigits(Math.min(endPage + 1, totalPages))}–
                    {enToBnDigits(Math.min(endPage + 10, totalPages))})
                  </button>
                ) : null}
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-[#3b4740] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={appendMode}
                  disabled={isRunning}
                  onChange={(e) => setAppendMode(e.target.checked)}
                  className="accent-[#0b6b3a]"
                />
                আগের ডেটার সাথে নিচে যোগ করুন
              </label>

              {pageStates.length > 0 ? (
                <div className="space-y-1.5 pt-1">
                  <div className="text-xs text-[#526058] tabular-nums">
                    অগ্রগতি: {enToBnDigits(donePages)}/
                    {enToBnDigits(pageStates.length)} পাতা
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {pageStates.map((ps) => (
                      <div
                        key={ps.pageNumber}
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] tabular-nums ${
                          ps.status === "done"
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
                          <span>({enToBnDigits(ps.voterCount)})</span>
                        ) : ps.status === "error" && !isRunning ? (
                          <button
                            type="button"
                            onClick={() => void handleRetryPage(ps.pageNumber)}
                            title={ps.error || "আবার চেষ্টা করুন"}
                          >
                            <RotateCcw className="w-3 h-3" />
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
                    ))}
                  </div>
                </div>
              ) : null}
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
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
              onClick={() => downloadExcelFile(voters, voterArea)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs font-medium text-[#16201a] hover:bg-[#f4f6f4] disabled:opacity-40 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Excel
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

              <label className="inline-flex items-center gap-2 text-xs text-[#3b4740] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyUnclear}
                  onChange={(e) => setOnlyUnclear(e.target.checked)}
                  className="accent-[#b45309]"
                />
                শুধু অস্পষ্ট [?] দেখান
              </label>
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
                      <th className="px-2 py-2 w-16 text-center"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eef1ef]">
                    {visibleRows.map((row) => (
                      <tr key={row.id} className="hover:bg-[#f9fbf9]">
                        {COLUMNS.map((col) => {
                          const val = String(row[col.key] ?? "");
                          const unclear = val.includes("[?]");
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
                                  unclear
                                    ? "border-[#f59e0b] bg-[#fffbeb] text-[#92400e]"
                                    : "border-transparent focus:border-[#0b6b3a] text-[#16201a]"
                                }`}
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
                    ))}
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
    </div>
  );
}
