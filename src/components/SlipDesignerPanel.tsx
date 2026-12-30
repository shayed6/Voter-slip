import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Printer,
  Trash2,
  Upload,
} from "lucide-react";
import type {
  BorderPattern,
  CutMarkStyle,
  QrMode,
  SavedProfile,
  ShowFields,
  SlipConfig,
  SlipImages,
  SlipLayout,
  VoterRow,
  WatermarkMode,
} from "../types.ts";
import { bnToEnDigits, enToBnDigits } from "../utils/voterUtils.ts";
import { optimizeSlipImage } from "../utils/imageOptimize.ts";
import { SlipSheet } from "./SlipSheet.tsx";
import { ProfileSwitcherBar } from "./ProfileSwitcherBar.tsx";

interface SlipDesignerPanelProps {
  voters: VoterRow[];
  config: SlipConfig;
  images: SlipImages;
  profiles: SavedProfile[];
  activeProfileId: string | null;
  isPreparingPrint: boolean;
  onChangeConfig: (patch: Partial<SlipConfig>) => void;
  onChangeShow: (key: keyof ShowFields, value: boolean) => void;
  onChangeImage: (key: keyof SlipImages, dataUrl: string) => void;
  onSelectProfile: (id: string) => void;
  onSaveNewProfile: (name: string) => void;
  onUpdateActiveProfile: () => void;
  onDeleteProfile: (id: string) => void;
  onPrint: () => void;
  onActiveBatchChange: (batchVoters: VoterRow[]) => void;
}

const LAYOUT_OPTIONS: Array<{ id: SlipLayout; label: string }> = [
  { id: "1", label: "১. ক্লাসিক" },
  { id: "2", label: "২. সাইডবার" },
  { id: "3", label: "৩. প্রতীক-ফোকাস" },
  { id: "4", label: "৪. মিনিমাল" },
];

const COLOR_PRESETS = [
  { name: "সবুজ", primary: "#0b6b3a", mark: "#b3121b" },
  { name: "নীল", primary: "#1d4ed8", mark: "#b91c1c" },
  { name: "মেরুন", primary: "#7f1d1d", mark: "#0f766e" },
  { name: "সাদা-কালো", primary: "#1f2937", mark: "#111827" },
];

const A4_PER_PAGE_PRESETS: Array<{
  count: number;
  label: string;
  cols: number;
  rows: number;
  fontScale: number;
  gapMm: number;
}> = [
  { count: 2, label: "২টি", cols: 1, rows: 2, fontScale: 138, gapMm: 4 },
  { count: 4, label: "৪টি", cols: 2, rows: 2, fontScale: 118, gapMm: 3 },
  { count: 6, label: "৬টি", cols: 2, rows: 3, fontScale: 104, gapMm: 2.5 },
  { count: 8, label: "৮টি", cols: 2, rows: 4, fontScale: 92, gapMm: 2.5 },
  { count: 12, label: "১২টি", cols: 3, rows: 4, fontScale: 78, gapMm: 2 },
];

const BORDER_PATTERN_OPTIONS: Array<{
  id: BorderPattern;
  label: string;
  previewDash?: string;
  previewRound?: boolean;
  isDouble?: boolean;
  isNone?: boolean;
}> = [
  { id: "dashed", label: "ড্যাশড", previewDash: "6 4" },
  { id: "dashed-wide", label: "বড় ড্যাশ", previewDash: "11 6" },
  { id: "dashed-fine", label: "সূক্ষ্ম ড্যাশ", previewDash: "3 2.5" },
  { id: "dotted", label: "ডটেড", previewDash: "1 4", previewRound: true },
  { id: "dotted-dense", label: "ঘন ডট", previewDash: "0.8 2.5", previewRound: true },
  { id: "solid", label: "নিরেট" },
  { id: "double", label: "ডাবল", isDouble: true },
  { id: "none", label: "নেই", isNone: true },
];

const CUT_MARK_OPTIONS: Array<{ id: CutMarkStyle; label: string }> = [
  { id: "none", label: "নেই" },
  { id: "corners", label: "কর্নার" },
  { id: "cross", label: "ক্রস" },
  { id: "scissors", label: "কাঁচি" },
];

const FIELD_TOGGLES: Array<{ key: keyof ShowFields; label: string }> = [
  { key: "serial", label: "ক্রমিক নং" },
  { key: "voterNo", label: "ভোটার নং" },
  { key: "name", label: "নাম" },
  { key: "father", label: "পিতা" },
  { key: "mother", label: "মাতা" },
  { key: "occupation", label: "পেশা" },
  { key: "dob", label: "জন্ম তারিখ" },
  { key: "address", label: "ঠিকানা" },
  { key: "area", label: "ভোটার এলাকা" },
];

const PRINT_BATCH_SIZE = 10;

export function SlipDesignerPanel({
  voters,
  config,
  images,
  profiles,
  activeProfileId,
  isPreparingPrint,
  onChangeConfig,
  onChangeShow,
  onChangeImage,
  onSelectProfile,
  onSaveNewProfile,
  onUpdateActiveProfile,
  onDeleteProfile,
  onPrint,
  onActiveBatchChange,
}: SlipDesignerPanelProps) {
  const [rangeStart, setRangeStart] = useState("");
  const [rangeEnd, setRangeEnd] = useState("");
  const [previewPage, setPreviewPage] = useState(1);
  const [previewWindowSize, setPreviewWindowSize] = useState<number>(2);
  const [selectedBatch, setSelectedBatch] = useState<number | "all">(0);
  const prevBatchCountRef = useRef<number>(1);
  const photoRef = useRef<HTMLInputElement>(null);
  const symbolRef = useRef<HTMLInputElement>(null);
  const wmRef = useRef<HTMLInputElement>(null);

  const handleImageFile = async (
    key: keyof SlipImages,
    file: File | undefined,
    alsoSetWatermarkCustom = false
  ) => {
    if (!file) return;
    try {
      const optimized = await optimizeSlipImage(file, key);
      onChangeImage(key, optimized);
      if (alsoSetWatermarkCustom) {
        onChangeConfig({ watermarkMode: "custom" });
      }
    } catch {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          onChangeImage(key, reader.result);
          if (alsoSetWatermarkCustom) {
            onChangeConfig({ watermarkMode: "custom" });
          }
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const filteredVoters = useMemo(() => {
    const startNum = Number(bnToEnDigits(rangeStart.trim()));
    const endNum = Number(bnToEnDigits(rangeEnd.trim()));
    if (!rangeStart.trim() && !rangeEnd.trim()) return voters;
    return voters.filter((v, idx) => {
      const serialNum = Number(bnToEnDigits(v.serial.trim())) || idx + 1;
      if (rangeStart.trim() && serialNum < startNum) return false;
      if (rangeEnd.trim() && serialNum > endNum) return false;
      return true;
    });
  }, [voters, rangeStart, rangeEnd]);

  const perPage =
    Math.max(1, config.slipsCols || 2) * Math.max(1, config.slipsRows || 4);
  const totalPages = Math.max(1, Math.ceil(filteredVoters.length / perPage));

  const batchCount = Math.ceil(totalPages / PRINT_BATCH_SIZE);

  // Active voters matching the selected print batch (used for both preview & print)
  const batchRange = useMemo(() => {
    if (selectedBatch === "all" || batchCount <= 1) {
      return { pageStart: 1, pageEnd: totalPages };
    }
    const clampedBatch = Math.min(selectedBatch, batchCount - 1);
    const pageStart = clampedBatch * PRINT_BATCH_SIZE + 1;
    const pageEnd = Math.min(totalPages, pageStart + PRINT_BATCH_SIZE - 1);
    return { pageStart, pageEnd };
  }, [selectedBatch, batchCount, totalPages]);

  const batchVoters = useMemo(() => {
    if (selectedBatch === "all" || batchCount <= 1) return filteredVoters;
    const fromIdx = (batchRange.pageStart - 1) * perPage;
    const toIdx = batchRange.pageEnd * perPage;
    return filteredVoters.slice(fromIdx, toIdx);
  }, [filteredVoters, selectedBatch, batchCount, batchRange, perPage]);

  useEffect(() => {
    onActiveBatchChange(batchVoters);
  }, [batchVoters, onActiveBatchChange]);

  const batchTotalPages = Math.max(1, Math.ceil(batchVoters.length / perPage));

  // Clamp previewPage whenever list size or batch changes
  useEffect(() => {
    setPreviewPage((prev) => Math.max(1, Math.min(prev, batchTotalPages)));
  }, [batchTotalPages]);

  // Automatically switch to the first fast 10-page batch when a large PDF loads
  useEffect(() => {
    if (prevBatchCountRef.current <= 1 && batchCount > 1) {
      setSelectedBatch(0);
      setPreviewPage(1);
    }
    prevBatchCountRef.current = batchCount;
  }, [batchCount]);

  useEffect(() => {
    if (selectedBatch !== "all" && selectedBatch >= batchCount) {
      setSelectedBatch(batchCount > 1 ? 0 : "all");
    }
  }, [selectedBatch, batchCount]);

  const effectivePreviewStart =
    isPreparingPrint || previewWindowSize === 0
      ? 1
      : Math.max(1, Math.min(previewPage, batchTotalPages));
  const effectivePreviewEnd =
    isPreparingPrint || previewWindowSize === 0
      ? batchTotalPages
      : Math.min(
          batchTotalPages,
          effectivePreviewStart + previewWindowSize - 1
        );

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[400px_1fr] gap-6 items-start">
      {/* Designer Controls Sidebar */}
      <div className="no-print bg-white border border-[#dce2dd] rounded-xl p-5 space-y-6">
        <ProfileSwitcherBar
          profiles={profiles}
          activeProfileId={activeProfileId}
          candidateName={config.candidateName}
          centerName={config.centerName}
          onSelectProfile={onSelectProfile}
          onSaveNewProfile={onSaveNewProfile}
          onUpdateActiveProfile={onUpdateActiveProfile}
          onDeleteProfile={onDeleteProfile}
        />

        {/* Images */}
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-[#16201a]">
            ছবি ও নির্বাচনী প্রতীক
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <div className="border border-dashed border-[#c7d1ca] rounded-lg p-3 flex flex-col items-center gap-2 text-center bg-[#fafbfa]">
              {images.photo ? (
                <img
                  src={images.photo}
                  alt="প্রার্থীর ছবি"
                  className="w-14 h-16 object-cover rounded border border-[#dce2dd]"
                />
              ) : (
                <div className="w-14 h-16 rounded border border-[#dce2dd] bg-[#eef2ef] flex items-center justify-center text-[#7a877f]">
                  <ImageIcon className="w-5 h-5" />
                </div>
              )}
              <input
                ref={photoRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  handleImageFile("photo", e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => photoRef.current?.click()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0b6b3a] hover:underline"
                >
                  <Upload className="w-3 h-3" />
                  প্রার্থীর ছবি
                </button>
                {images.photo ? (
                  <button
                    type="button"
                    onClick={() => onChangeImage("photo", "")}
                    className="text-[#8a968e] hover:text-[#b91c1c]"
                    title="ছবি সরান"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                ) : null}
              </div>
            </div>

            <div className="border border-dashed border-[#c7d1ca] rounded-lg p-3 flex flex-col items-center gap-2 text-center bg-[#fafbfa]">
              {images.symbol ? (
                <img
                  src={images.symbol}
                  alt="মার্কা বা প্রতীক"
                  className="w-14 h-16 object-contain rounded border border-[#dce2dd] bg-white"
                />
              ) : (
                <div className="w-14 h-16 rounded border border-[#dce2dd] bg-[#eef2ef] flex items-center justify-center text-[#7a877f]">
                  <ImageIcon className="w-5 h-5" />
                </div>
              )}
              <input
                ref={symbolRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  handleImageFile("symbol", e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => symbolRef.current?.click()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#1d4ed8] hover:underline"
                >
                  <Upload className="w-3 h-3" />
                  মার্কা/প্রতীক
                </button>
                {images.symbol ? (
                  <button
                    type="button"
                    onClick={() => onChangeImage("symbol", "")}
                    className="text-[#8a968e] hover:text-[#b91c1c]"
                    title="মার্কা সরান"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {/* Layout Selector */}
        <div className="space-y-3 pt-4 border-t border-[#e8ede9]">
          <h3 className="text-sm font-semibold text-[#16201a]">
            স্লিপের ডিজাইন
          </h3>
          <div className="grid grid-cols-2 gap-2">
            {LAYOUT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeConfig({ layout: opt.id })}
                className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                  config.layout === opt.id
                    ? "border-[#0b6b3a] bg-[#eaf5ef] text-[#0a4a28]"
                    : "border-[#cfd8d2] bg-white text-[#3b4740] hover:bg-[#f4f6f4]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 pt-1">
            {COLOR_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() =>
                  onChangeConfig({
                    primaryColor: preset.primary,
                    markColor: preset.mark,
                  })
                }
                className="flex-1 py-1 px-2 rounded border border-[#dce2dd] text-[11px] text-[#3b4740] hover:bg-[#f4f6f4] flex items-center justify-center gap-1.5"
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: preset.primary }}
                />
                {preset.name}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs text-[#526058]">
              মূল রং
              <input
                type="color"
                value={config.primaryColor}
                onChange={(e) =>
                  onChangeConfig({ primaryColor: e.target.value })
                }
                className="mt-1 w-full h-9 rounded-lg border border-[#cfd8d2] bg-white cursor-pointer"
              />
            </label>
            <label className="block text-xs text-[#526058]">
              মার্কা-লাইনের রং
              <input
                type="color"
                value={config.markColor}
                onChange={(e) => onChangeConfig({ markColor: e.target.value })}
                className="mt-1 w-full h-9 rounded-lg border border-[#cfd8d2] bg-white cursor-pointer"
              />
            </label>
          </div>
        </div>

        {/* A4 Slip Size & Count Per Page */}
        <div className="space-y-3 pt-4 border-t border-[#e8ede9]">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#16201a]">
              A4 পেইজে স্লিপ সংখ্যা ও সাইজ
            </h3>
            <span className="text-[11px] text-[#526058] tabular-nums">
              {enToBnDigits(perPage)}টি/পাতা ({enToBnDigits(config.slipsCols)}×
              {enToBnDigits(config.slipsRows)})
            </span>
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {A4_PER_PAGE_PRESETS.map((preset) => {
              const isActive =
                config.slipsCols === preset.cols &&
                config.slipsRows === preset.rows;
              return (
                <button
                  key={preset.count}
                  type="button"
                  onClick={() =>
                    onChangeConfig({
                      slipsCols: preset.cols,
                      slipsRows: preset.rows,
                      fontScale: preset.fontScale,
                      slipGapMm: preset.gapMm,
                    })
                  }
                  className={`py-2 px-1 rounded-lg border text-xs font-semibold transition-colors tabular-nums whitespace-nowrap ${
                    isActive
                      ? "border-[#0b6b3a] bg-[#eaf5ef] text-[#0a4a28]"
                      : "border-[#cfd8d2] bg-white text-[#3b4740] hover:bg-[#f4f6f4]"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <label className="block text-xs text-[#526058]">
              কলাম (পাশাপাশি)
              <select
                value={config.slipsCols}
                onChange={(e) =>
                  onChangeConfig({ slipsCols: Number(e.target.value) })
                }
                className="mt-1 w-full px-2 py-1.5 rounded-lg border border-[#cfd8d2] text-xs bg-white tabular-nums"
              >
                <option value={1}>১ কলাম</option>
                <option value={2}>২ কলাম</option>
                <option value={3}>৩ কলাম</option>
                <option value={4}>৪ কলাম</option>
              </select>
            </label>
            <label className="block text-xs text-[#526058]">
              সারি (নিচে নিচে)
              <select
                value={config.slipsRows}
                onChange={(e) =>
                  onChangeConfig({ slipsRows: Number(e.target.value) })
                }
                className="mt-1 w-full px-2 py-1.5 rounded-lg border border-[#cfd8d2] text-xs bg-white tabular-nums"
              >
                <option value={1}>১ সারি</option>
                <option value={2}>২ সারি</option>
                <option value={3}>৩ সারি</option>
                <option value={4}>৪ সারি</option>
                <option value={5}>৫ সারি</option>
                <option value={6}>৬ সারি</option>
              </select>
            </label>
            <label className="block text-xs text-[#526058]">
              গ্যাপ (মিমি)
              <input
                type="number"
                min={0}
                max={12}
                step={0.5}
                value={config.slipGapMm}
                onChange={(e) =>
                  onChangeConfig({
                    slipGapMm: Math.max(
                      0,
                      Math.min(12, Number(e.target.value) || 0)
                    ),
                  })
                }
                className="mt-1 w-full px-2 py-1.5 rounded-lg border border-[#cfd8d2] text-xs tabular-nums"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs text-[#526058]">
              লেখার আকার ({enToBnDigits(config.fontScale)}%)
              <input
                type="range"
                min={55}
                max={160}
                value={config.fontScale}
                onChange={(e) =>
                  onChangeConfig({ fontScale: Number(e.target.value) })
                }
                className="mt-2 w-full accent-[#0b6b3a]"
              />
            </label>
            <label className="block text-xs text-[#526058]">
              পেজ মার্জিন (মিমি)
              <input
                type="number"
                min={0}
                max={25}
                value={config.pageMarginMm}
                onChange={(e) =>
                  onChangeConfig({
                    pageMarginMm: Math.max(
                      0,
                      Math.min(25, Number(e.target.value) || 0)
                    ),
                  })
                }
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-sm tabular-nums"
              />
            </label>
          </div>
        </div>

        {/* Border Style & Cut Marks */}
        <div className="space-y-3 pt-4 border-t border-[#e8ede9]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#16201a]">
              বর্ডার ও কাট মার্ক
            </h3>
            <label className="inline-flex items-center gap-1.5 text-xs text-[#3b4740] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={config.show.cutLine}
                onChange={(e) => onChangeShow("cutLine", e.target.checked)}
                className="accent-[#0b6b3a]"
              />
              দেখান
            </label>
          </div>

          <div
            className={`space-y-3 ${config.show.cutLine ? "" : "opacity-50 pointer-events-none"}`}
          >
            <div className="grid grid-cols-4 gap-1.5">
              {BORDER_PATTERN_OPTIONS.map((opt) => {
                const isActive = config.borderPattern === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeConfig({ borderPattern: opt.id })}
                    className={`flex flex-col items-center justify-center gap-1 py-1.5 px-1 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? "border-[#0b6b3a] bg-[#eaf5ef] text-[#0a4a28]"
                        : "border-[#cfd8d2] bg-white text-[#3b4740] hover:bg-[#f4f6f4]"
                    }`}
                  >
                    <svg
                      width="36"
                      height="10"
                      viewBox="0 0 36 10"
                      aria-hidden="true"
                      className="shrink-0"
                    >
                      {opt.isNone ? (
                        <line
                          x1="2"
                          y1="5"
                          x2="34"
                          y2="5"
                          stroke="#c0cac3"
                          strokeWidth="1"
                          strokeDasharray="2 3"
                        />
                      ) : opt.isDouble ? (
                        <>
                          <line
                            x1="2"
                            y1="3.5"
                            x2="34"
                            y2="3.5"
                            stroke="currentColor"
                            strokeWidth="1.2"
                          />
                          <line
                            x1="2"
                            y1="6.5"
                            x2="34"
                            y2="6.5"
                            stroke="currentColor"
                            strokeWidth="1.2"
                          />
                        </>
                      ) : (
                        <line
                          x1="2"
                          y1="5"
                          x2="34"
                          y2="5"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeDasharray={opt.previewDash}
                          strokeLinecap={opt.previewRound ? "round" : "butt"}
                        />
                      )}
                    </svg>
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <label className="block text-xs text-[#526058]">
                রং
                <input
                  type="color"
                  value={config.borderColor}
                  onChange={(e) =>
                    onChangeConfig({ borderColor: e.target.value })
                  }
                  className="mt-1 w-full h-8 rounded-lg border border-[#cfd8d2] bg-white cursor-pointer"
                />
              </label>

              <label className="block text-xs text-[#526058]">
                পুরুত্ব ({enToBnDigits(config.borderWidthPx.toFixed(1))})
                <input
                  type="range"
                  min={0.5}
                  max={4}
                  step={0.5}
                  value={config.borderWidthPx}
                  onChange={(e) =>
                    onChangeConfig({ borderWidthPx: Number(e.target.value) })
                  }
                  className="mt-2.5 w-full accent-[#0b6b3a]"
                />
              </label>

              <label className="block text-xs text-[#526058]">
                কোণা গোল ({enToBnDigits(config.borderRadiusPx)})
                <input
                  type="range"
                  min={0}
                  max={12}
                  step={1}
                  value={config.borderRadiusPx}
                  onChange={(e) =>
                    onChangeConfig({ borderRadiusPx: Number(e.target.value) })
                  }
                  className="mt-2.5 w-full accent-[#0b6b3a]"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs text-[#526058]">কাট মার্ক (কোণায় চিহ্ন)</div>
              <div className="grid grid-cols-4 gap-1.5">
                {CUT_MARK_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeConfig({ cutMarkStyle: opt.id })}
                    className={`py-1.5 px-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                      config.cutMarkStyle === opt.id
                        ? "border-[#0b6b3a] bg-[#eaf5ef] text-[#0a4a28]"
                        : "border-[#cfd8d2] bg-white text-[#3b4740] hover:bg-[#f4f6f4]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Candidate & Election Text */}
        <div className="space-y-3 pt-4 border-t border-[#e8ede9]">
          <h3 className="text-sm font-semibold text-[#16201a]">
            প্রার্থী ও নির্বাচনের তথ্য
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs text-[#526058]">
              প্রার্থীর নাম
              <input
                type="text"
                value={config.candidateName}
                onChange={(e) =>
                  onChangeConfig({ candidateName: e.target.value })
                }
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs text-[#16201a]"
              />
            </label>
            <label className="block text-xs text-[#526058]">
              মার্কার নাম
              <input
                type="text"
                value={config.markName}
                onChange={(e) => onChangeConfig({ markName: e.target.value })}
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs text-[#16201a]"
              />
            </label>
            <label className="block text-xs text-[#526058]">
              পদপ্রার্থীর ধরন
              <input
                type="text"
                value={config.designation}
                onChange={(e) =>
                  onChangeConfig({ designation: e.target.value })
                }
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs text-[#16201a]"
              />
            </label>
            <label className="block text-xs text-[#526058]">
              নির্বাচনের শিরোনাম
              <input
                type="text"
                value={config.electionTitle}
                onChange={(e) =>
                  onChangeConfig({ electionTitle: e.target.value })
                }
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs text-[#16201a]"
              />
            </label>
            <label className="block text-xs text-[#526058]">
              ভোটকেন্দ্রের নাম
              <input
                type="text"
                value={config.centerName}
                onChange={(e) => onChangeConfig({ centerName: e.target.value })}
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs text-[#16201a]"
              />
            </label>
            <label className="block text-xs text-[#526058]">
              ভোটের তারিখ
              <input
                type="text"
                value={config.electionDate}
                onChange={(e) =>
                  onChangeConfig({ electionDate: e.target.value })
                }
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs text-[#16201a]"
              />
            </label>
          </div>
          <label className="block text-xs text-[#526058]">
            স্লোগান
            <input
              type="text"
              value={config.slogan}
              onChange={(e) => onChangeConfig({ slogan: e.target.value })}
              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs text-[#16201a]"
            />
          </label>
          <label className="block text-xs text-[#526058]">
            সংক্ষিপ্ত আবেদন
            <input
              type="text"
              value={config.appeal}
              onChange={(e) => onChangeConfig({ appeal: e.target.value })}
              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs text-[#16201a]"
            />
          </label>
          <label className="block text-xs text-[#526058]">
            ভোটার এলাকা
            <input
              type="text"
              value={config.voterArea}
              onChange={(e) => onChangeConfig({ voterArea: e.target.value })}
              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs text-[#16201a]"
            />
          </label>
        </div>

        {/* Field Visibility */}
        <div className="space-y-2.5 pt-4 border-t border-[#e8ede9]">
          <h3 className="text-sm font-semibold text-[#16201a]">
            স্লিপে যে তথ্য থাকবে
          </h3>
          <div className="grid grid-cols-2 gap-y-2 gap-x-3">
            {FIELD_TOGGLES.map((item) => (
              <label
                key={item.key}
                className="flex items-center gap-2 text-xs text-[#3b4740] cursor-pointer select-none"
              >
                <input
                  type="checkbox"
                  checked={config.show[item.key]}
                  onChange={(e) => onChangeShow(item.key, e.target.checked)}
                  className="accent-[#0b6b3a]"
                />
                {item.label}
              </label>
            ))}
          </div>
        </div>

        {/* QR & Watermark */}
        <div className="space-y-3 pt-4 border-t border-[#e8ede9]">
          <h3 className="text-sm font-semibold text-[#16201a]">
            QR কোড ও ওয়াটারমার্ক
          </h3>
          <label className="block text-xs text-[#526058]">
            QR কোড
            <select
              value={config.qrMode}
              onChange={(e) =>
                onChangeConfig({ qrMode: e.target.value as QrMode })
              }
              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs bg-white"
            >
              <option value="off">বন্ধ</option>
              <option value="voter">ভোটারের তথ্য (নাম, ভোটার নং, কেন্দ্র)</option>
              <option value="custom">নিজের লিংক/লেখা</option>
            </select>
          </label>
          {config.qrMode === "custom" ? (
            <label className="block text-xs text-[#526058]">
              QR লিংক/লেখা (&#123;নাম&#125;, &#123;নং&#125;)
              <input
                type="text"
                value={config.qrCustomText}
                onChange={(e) =>
                  onChangeConfig({ qrCustomText: e.target.value })
                }
                placeholder="https://example.com/?id={নং}"
                className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs"
              />
            </label>
          ) : null}

          <label className="block text-xs text-[#526058]">
            ওয়াটারমার্ক
            <select
              value={config.watermarkMode}
              onChange={(e) =>
                onChangeConfig({
                  watermarkMode: e.target.value as WatermarkMode,
                })
              }
              className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs bg-white"
            >
              <option value="off">বন্ধ</option>
              <option value="symbol">মার্কার ছবি</option>
              <option value="photo">প্রার্থীর ছবি</option>
              <option value="custom">আলাদা ছবি</option>
              <option value="text">লেখা</option>
            </select>
          </label>

          {config.watermarkMode === "text" ? (
            <input
              type="text"
              value={config.watermarkText}
              onChange={(e) =>
                onChangeConfig({ watermarkText: e.target.value })
              }
              placeholder="ওয়াটারমার্কের লেখা"
              className="w-full px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs"
            />
          ) : null}

          {config.watermarkMode === "custom" ? (
            <div>
              <input
                ref={wmRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  handleImageFile("watermark", e.target.files?.[0], true);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => wmRef.current?.click()}
                className="text-xs font-medium text-[#0b6b3a] hover:underline"
              >
                আলাদা ওয়াটারমার্ক ছবি আপলোড করুন
              </button>
            </div>
          ) : null}

          {config.watermarkMode !== "off" ? (
            <label className="block text-xs text-[#526058]">
              ওয়াটারমার্ক গাঢ়ত্ব ({enToBnDigits(config.watermarkOpacity)}%)
              <input
                type="range"
                min={3}
                max={40}
                value={config.watermarkOpacity}
                onChange={(e) =>
                  onChangeConfig({ watermarkOpacity: Number(e.target.value) })
                }
                className="mt-1.5 w-full accent-[#0b6b3a]"
              />
            </label>
          ) : null}
        </div>
      </div>

      {/* Right Live A4 Preview */}
      <div className="space-y-3 min-w-0">
        <div className="no-print bg-white border border-[#dce2dd] rounded-xl px-5 py-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[#526058] tabular-nums">
              <span className="font-medium text-[#16201a]">
                {enToBnDigits(batchVoters.length)}টি স্লিপ
              </span>
              <span aria-hidden="true">·</span>
              <span>{enToBnDigits(perPage)}টি/পাতা</span>
              <span aria-hidden="true">·</span>
              <span>মোট {enToBnDigits(batchTotalPages)} পাতা A4</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={rangeStart}
                onChange={(e) => {
                  setRangeStart(e.target.value);
                  setSelectedBatch("all");
                  setPreviewPage(1);
                }}
                placeholder="শুরু ক্রমিক"
                className="w-24 px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs tabular-nums"
              />
              <span className="text-xs text-[#8a968e]">–</span>
              <input
                type="text"
                value={rangeEnd}
                onChange={(e) => {
                  setRangeEnd(e.target.value);
                  setSelectedBatch("all");
                  setPreviewPage(1);
                }}
                placeholder="শেষ ক্রমিক"
                className="w-24 px-2.5 py-1.5 rounded-lg border border-[#cfd8d2] text-xs tabular-nums"
              />
              <button
                type="button"
                disabled={isPreparingPrint || batchVoters.length === 0}
                onClick={onPrint}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#0b6b3a] text-white text-xs font-medium hover:bg-[#09552e] disabled:opacity-50 whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                {isPreparingPrint ? "প্রস্তুত হচ্ছে..." : "প্রিন্ট / PDF"}
              </button>
            </div>
          </div>

          {/* Print Batch Selector (only shown when list spans more than 10 pages) */}
          {batchCount > 1 ? (
            <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-[#eef1ef]">
              <span className="text-[11px] text-[#526058] mr-1">
                প্রিন্ট ব্যাচ:
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedBatch("all");
                  setPreviewPage(1);
                }}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium tabular-nums whitespace-nowrap ${
                  selectedBatch === "all"
                    ? "border-[#0b6b3a] bg-[#eaf5ef] text-[#0a4a28]"
                    : "border-[#cfd8d2] text-[#3b4740] hover:bg-[#f4f6f4]"
                }`}
              >
                সব ({enToBnDigits(totalPages)} পাতা)
              </button>
              {Array.from({ length: batchCount }, (_, idx) => {
                const start = idx * PRINT_BATCH_SIZE + 1;
                const end = Math.min(totalPages, start + PRINT_BATCH_SIZE - 1);
                const active = selectedBatch === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setSelectedBatch(idx);
                      setPreviewPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-medium tabular-nums whitespace-nowrap ${
                      active
                        ? "border-[#0b6b3a] bg-[#eaf5ef] text-[#0a4a28]"
                        : "border-[#cfd8d2] text-[#3b4740] hover:bg-[#f4f6f4]"
                    }`}
                  >
                    পাতা {enToBnDigits(start)}–{enToBnDigits(end)}
                  </button>
                );
              })}
              {selectedBatch === "all" && totalPages > 20 ? (
                <span className="text-[11px] text-[#b45309] ml-1">
                  দ্রুত প্রিন্ট/PDF ডাউনলোডের জন্য ১০ পাতার ব্যাচ নির্বাচন করুন।
                </span>
              ) : null}
            </div>
          ) : null}

          {/* Paginated Preview Navigation (keeps UI responsive for hundreds of voters) */}
          {batchTotalPages > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#eef1ef]">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={previewWindowSize === 0 || effectivePreviewStart <= 1}
                  onClick={() =>
                    setPreviewPage((prev) =>
                      Math.max(1, prev - (previewWindowSize || 1))
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#cfd8d2] text-xs text-[#16201a] hover:bg-[#f4f6f4] disabled:opacity-40 whitespace-nowrap"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  আগে
                </button>
                <span className="px-2 text-xs text-[#3b4740] tabular-nums">
                  প্রিভিউ পাতা {enToBnDigits(effectivePreviewStart)}
                  {effectivePreviewEnd > effectivePreviewStart
                    ? `–${enToBnDigits(effectivePreviewEnd)}`
                    : ""}{" "}
                  / {enToBnDigits(batchTotalPages)}
                </span>
                <button
                  type="button"
                  disabled={
                    previewWindowSize === 0 ||
                    effectivePreviewEnd >= batchTotalPages
                  }
                  onClick={() =>
                    setPreviewPage((prev) =>
                      Math.min(batchTotalPages, prev + (previewWindowSize || 1))
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#cfd8d2] text-xs text-[#16201a] hover:bg-[#f4f6f4] disabled:opacity-40 whitespace-nowrap"
                >
                  পরে
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="inline-flex items-center gap-1 text-[11px]">
                <span className="text-[#6b7670] mr-1">একসাথে প্রিভিউ:</span>
                {[
                  { size: 1, label: "১ পাতা" },
                  { size: 2, label: "২ পাতা" },
                  { size: 4, label: "৪ পাতা" },
                  { size: 0, label: "সব" },
                ].map((opt) => (
                  <button
                    key={opt.size}
                    type="button"
                    onClick={() => {
                      setPreviewWindowSize(opt.size);
                      setPreviewPage(1);
                    }}
                    className={`px-2 py-1 rounded border font-medium whitespace-nowrap ${
                      previewWindowSize === opt.size
                        ? "border-[#0b6b3a] bg-[#eaf5ef] text-[#0a4a28]"
                        : "border-[#cfd8d2] text-[#3b4740] hover:bg-[#f4f6f4]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <div className="print-only-container bg-[#ecefeb] border border-[#dce2dd] rounded-xl p-4 sm:p-6 overflow-x-auto">
          {batchVoters.length === 0 ? (
            <div className="py-16 text-center text-xs text-[#526058]">
              প্রদর্শনের জন্য কোনো ভোটার পাওয়া যায়নি। PDF এক্সট্রাক্ট করুন অথবা ভোটার তালিকা যুক্ত করুন।
            </div>
          ) : (
            <SlipSheet
              voters={batchVoters}
              config={config}
              images={images}
              pageStart={effectivePreviewStart}
              pageEnd={effectivePreviewEnd}
            />
          )}
        </div>
      </div>
    </div>
  );
}
