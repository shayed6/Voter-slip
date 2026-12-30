import { useEffect, useMemo, useState } from "react";
import { FileSpreadsheet, Plus, Trash2, X } from "lucide-react";
import type { SlipConfig, VoterRow } from "../types.ts";
import {
  ALL_STANDARD_FIELDS,
  STANDARD_FIELD_LABELS,
  enToBnDigits,
  exportVotersToExcel,
  removeDuplicateVoters,
  type VoterStringField,
} from "../utils/voterUtils.ts";

interface ExcelExportModalProps {
  open: boolean;
  voters: VoterRow[];
  visibleRows: VoterRow[];
  duplicateCount: number;
  hasActiveFilter: boolean;
  customColumns: string[];
  voterArea: string;
  slipConfig: SlipConfig;
  onAddCustomColumn: (name: string) => void;
  onRemoveCustomColumn: (name: string) => void;
  onClose: () => void;
  onExported: (message: string) => void;
}

const SUGGESTED_CUSTOM_COLUMNS = ["মোবাইল", "বুথ নং", "ভোটকেন্দ্র", "মন্তব্য"];

export function ExcelExportModal({
  open,
  voters,
  visibleRows,
  duplicateCount,
  hasActiveFilter,
  customColumns,
  voterArea,
  slipConfig,
  onAddCustomColumn,
  onRemoveCustomColumn,
  onClose,
  onExported,
}: ExcelExportModalProps) {
  const [selectedFields, setSelectedFields] =
    useState<VoterStringField[]>(ALL_STANDARD_FIELDS);
  const [selectedCustomCols, setSelectedCustomCols] =
    useState<string[]>(customColumns);
  const [rowScope, setRowScope] = useState<"all" | "filtered">("all");
  const [excludeDuplicates, setExcludeDuplicates] = useState(false);
  const [includePageNumber, setIncludePageNumber] = useState(false);
  const [includeAreaRow, setIncludeAreaRow] = useState(true);
  const [includeSlipInfoSheet, setIncludeSlipInfoSheet] = useState(true);
  const [filename, setFilename] = useState("voter-list.xlsx");
  const [newColName, setNewColName] = useState("");

  const hasAnyPageNumbers = useMemo(
    () => voters.some((v) => typeof v.pageNumber === "number" && v.pageNumber > 0),
    [voters]
  );

  useEffect(() => {
    if (!open) return;
    setSelectedCustomCols(customColumns);
  }, [open, customColumns]);

  useEffect(() => {
    if (!open) return;
    setRowScope(hasActiveFilter ? "filtered" : "all");
    setIncludePageNumber(hasAnyPageNumbers);
  }, [open, hasActiveFilter, hasAnyPageNumbers]);

  const rowsToExport = useMemo(() => {
    const base = rowScope === "filtered" ? visibleRows : voters;
    if (!excludeDuplicates) return base;
    return removeDuplicateVoters(base).cleaned;
  }, [rowScope, visibleRows, voters, excludeDuplicates]);

  const totalColumnsSelected =
    selectedFields.length +
    selectedCustomCols.length +
    (includePageNumber ? 1 : 0);

  if (!open) return null;

  const toggleStandardField = (field: VoterStringField) => {
    setSelectedFields((prev) =>
      prev.includes(field)
        ? prev.filter((f) => f !== field)
        : ALL_STANDARD_FIELDS.filter((f) => prev.includes(f) || f === field)
    );
  };

  const toggleCustomCol = (col: string) => {
    setSelectedCustomCols((prev) =>
      prev.includes(col) ? prev.filter((c) => c !== col) : [...prev, col]
    );
  };

  const handleAddColumn = (rawName: string) => {
    const clean = rawName.trim();
    if (!clean) return;
    if (!customColumns.includes(clean)) {
      onAddCustomColumn(clean);
      setSelectedCustomCols((prev) => [...prev, clean]);
    } else if (!selectedCustomCols.includes(clean)) {
      setSelectedCustomCols((prev) => [...prev, clean]);
    }
    setNewColName("");
  };

  const handleExport = () => {
    if (!rowsToExport.length || !totalColumnsSelected) return;
    exportVotersToExcel({
      rows: rowsToExport,
      area: voterArea,
      filename,
      selectedFields,
      selectedCustomColumns: selectedCustomCols,
      includePageNumber,
      includeAreaRow,
      includeSlipInfoSheet,
      slipConfig,
    });
    onExported(
      `${enToBnDigits(rowsToExport.length)} জন ভোটার ও ${enToBnDigits(totalColumnsSelected)}টি কলাম Excel ফাইলে এক্সপোর্ট হয়েছে।`
    );
    onClose();
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-[#dce2dd] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[#e3e8e4] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-[#0b6b3a]" />
            <h3 className="text-sm font-bold text-[#16201a]">
              Excel স্প্রেডশিট এক্সপোর্ট
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="p-1 text-[#526058] hover:text-[#16201a]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-5 text-xs">
          {/* Row Selection */}
          <div className="space-y-2">
            <div className="font-semibold text-[#16201a]">
              কোন ভোটার সারি এক্সপোর্ট করবেন
            </div>
            <div className="flex flex-wrap gap-2">
              <label
                className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border cursor-pointer ${
                  rowScope === "all"
                    ? "border-[#0b6b3a] bg-[#eff7f2] text-[#0b6b3a] font-medium"
                    : "border-[#cfd8d2] text-[#3b4740]"
                }`}
              >
                <input
                  type="radio"
                  name="excel-row-scope"
                  checked={rowScope === "all"}
                  onChange={() => setRowScope("all")}
                  className="accent-[#0b6b3a]"
                />
                সব ভোটার ({enToBnDigits(voters.length)})
              </label>

              {hasActiveFilter ? (
                <label
                  className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border cursor-pointer ${
                    rowScope === "filtered"
                      ? "border-[#0b6b3a] bg-[#eff7f2] text-[#0b6b3a] font-medium"
                      : "border-[#cfd8d2] text-[#3b4740]"
                  }`}
                >
                  <input
                    type="radio"
                    name="excel-row-scope"
                    checked={rowScope === "filtered"}
                    onChange={() => setRowScope("filtered")}
                    className="accent-[#0b6b3a]"
                  />
                  শুধু ফিল্টার করা ({enToBnDigits(visibleRows.length)})
                </label>
              ) : null}
            </div>

            {duplicateCount > 0 ? (
              <label className="inline-flex items-center gap-2 text-[#3b4740] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={excludeDuplicates}
                  onChange={(e) => setExcludeDuplicates(e.target.checked)}
                  className="accent-[#0b6b3a]"
                />
                ডুপ্লিকেট ভোটার বাদ দিন ({enToBnDigits(duplicateCount)}টি শনাক্ত)
              </label>
            ) : null}
          </div>

          {/* Standard Columns */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#16201a]">মূল কলামসমূহ</span>
              <div className="flex items-center gap-3 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSelectedFields(ALL_STANDARD_FIELDS)}
                  className="text-[#0b6b3a] hover:underline"
                >
                  সব নির্বাচন
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedFields([])}
                  className="text-[#526058] hover:underline"
                >
                  সব বাদ
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {ALL_STANDARD_FIELDS.map((field) => {
                const checked = selectedFields.includes(field);
                return (
                  <label
                    key={field}
                    className={`inline-flex items-center gap-2 px-2.5 py-2 rounded-lg border cursor-pointer transition-colors ${
                      checked
                        ? "border-[#0b6b3a] bg-[#eff7f2] text-[#16201a]"
                        : "border-[#e3e8e4] text-[#6b7670]"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleStandardField(field)}
                      className="accent-[#0b6b3a]"
                    />
                    {STANDARD_FIELD_LABELS[field]}
                  </label>
                );
              })}
            </div>
            {hasAnyPageNumbers ? (
              <label className="inline-flex items-center gap-2 text-[#3b4740] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={includePageNumber}
                  onChange={(e) => setIncludePageNumber(e.target.checked)}
                  className="accent-[#0b6b3a]"
                />
                PDF পাতা নং কলাম যোগ করুন
              </label>
            ) : null}
          </div>

          {/* Custom Columns */}
          <div className="space-y-2.5 pt-2 border-t border-[#eef1ef]">
            <div className="font-semibold text-[#16201a]">
              কাস্টম কলামসমূহ (টেবিলে এডিটযোগ্য ও Excel-এ অন্তর্ভুক্ত)
            </div>

            {customColumns.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {customColumns.map((col) => {
                  const checked = selectedCustomCols.includes(col);
                  return (
                    <div
                      key={col}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border ${
                        checked
                          ? "border-[#0b6b3a] bg-[#eff7f2] text-[#16201a]"
                          : "border-[#e3e8e4] text-[#6b7670]"
                      }`}
                    >
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCustomCol(col)}
                          className="accent-[#0b6b3a]"
                        />
                        {col}
                      </label>
                      <button
                        type="button"
                        onClick={() => onRemoveCustomColumn(col)}
                        title={`"${col}" কলাম মুছুন`}
                        className="text-[#8a968e] hover:text-[#b91c1c] ml-0.5"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-[#6b7670]">
                এখনো কোনো কাস্টম কলাম নেই। নিচে নতুন কলামের নাম লিখে যোগ করুন।
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddColumn(newColName);
                  }
                }}
                placeholder="নতুন কলামের নাম (যেমন: মোবাইল, বুথ)"
                className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-[#cfd8d2] bg-[#fafbfa] focus:outline-none focus:border-[#0b6b3a] focus:bg-white"
              />
              <button
                type="button"
                disabled={!newColName.trim()}
                onClick={() => handleAddColumn(newColName)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#0b6b3a] text-[#0b6b3a] font-medium hover:bg-[#eff7f2] disabled:opacity-40 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                কলাম যোগ
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-[#6b7670]">দ্রুত যোগ:</span>
              {SUGGESTED_CUSTOM_COLUMNS.filter(
                (s) => !customColumns.includes(s)
              ).map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => handleAddColumn(suggestion)}
                  className="px-2 py-0.5 rounded border border-[#dce2dd] text-[11px] text-[#3b4740] hover:border-[#0b6b3a] hover:text-[#0b6b3a] bg-[#fafbfa]"
                >
                  + {suggestion}
                </button>
              ))}
            </div>
          </div>

          {/* Extra Sheet & Filename */}
          <div className="space-y-3 pt-2 border-t border-[#eef1ef]">
            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-[#3b4740] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeAreaRow}
                  onChange={(e) => setIncludeAreaRow(e.target.checked)}
                  className="accent-[#0b6b3a]"
                />
                প্রথম সারিতে এলাকার নাম রাখুন (পুনরায় আপলোডের জন্য সহায়ক)
              </label>
              <label className="flex items-center gap-2 text-[#3b4740] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSlipInfoSheet}
                  onChange={(e) => setIncludeSlipInfoSheet(e.target.checked)}
                  className="accent-[#0b6b3a]"
                />
                দ্বিতীয় শিটে প্রার্থী, প্রতীক ও ভোটকেন্দ্রের তথ্য যোগ করুন
              </label>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <label
                htmlFor="excel-export-filename"
                className="font-semibold text-[#16201a] shrink-0"
              >
                ফাইলের নাম:
              </label>
              <input
                id="excel-export-filename"
                type="text"
                value={filename}
                onChange={(e) => setFilename(e.target.value)}
                placeholder="voter-list.xlsx"
                className="flex-1 px-3 py-1.5 rounded-lg border border-[#cfd8d2] bg-[#fafbfa] focus:outline-none focus:border-[#0b6b3a] focus:bg-white font-mono"
              />
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-[#e3e8e4] bg-[#fafbfa] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#526058] tabular-nums">
            মোট{" "}
            <span className="font-semibold text-[#16201a]">
              {enToBnDigits(rowsToExport.length)}
            </span>{" "}
            জন ভোটার ·{" "}
            <span className="font-semibold text-[#16201a]">
              {enToBnDigits(totalColumnsSelected)}
            </span>{" "}
            টি কলাম
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-[#cfd8d2] bg-white text-xs font-medium text-[#3b4740] hover:bg-[#f4f6f4]"
            >
              বাতিল
            </button>
            <button
              type="button"
              disabled={!rowsToExport.length || !totalColumnsSelected}
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0b6b3a] text-white text-xs font-medium hover:bg-[#09552e] disabled:opacity-40"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Excel ডাউনলোড (.xlsx)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
