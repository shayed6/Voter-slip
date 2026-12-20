import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import type {
  ShowFields,
  SlipConfig,
  SlipImages,
  VoterRow,
} from "./types.ts";
import {
  SLIP_CONFIG_STORAGE_KEY,
  generateRowId,
  loadReplacementMap,
  saveReplacementMap,
} from "./utils/voterUtils.ts";
import { PdfExtractorPanel } from "./components/PdfExtractorPanel.tsx";
import { SlipDesignerPanel } from "./components/SlipDesignerPanel.tsx";

const DEFAULT_SAMPLE_VOTERS: VoterRow[] = [
  {
    id: generateRowId(),
    serial: "১",
    voterNo: "১২৩৪৫৬৭৮৯০",
    name: "মোঃ করিম উদ্দিন",
    father: "মৃত আব্দুল হামিদ",
    mother: "ফাতেমা বেগম",
    occupation: "কৃষক",
    dob: "০১/০১/১৯৮৮",
    address: "গ্রাম, ডাকঘর, উপজেলা",
  },
  {
    id: generateRowId(),
    serial: "২",
    voterNo: "১২৩৪৫৬৭৮৯১",
    name: "রহিমা আক্তার",
    father: "মোঃ রফিকুল ইসলাম",
    mother: "সালমা খাতুন",
    occupation: "গৃহিণী",
    dob: "১৫/০৫/১৯৯২",
    address: "গ্রাম, ডাকঘর, উপজেলা",
  },
];

const DEFAULT_CONFIG: SlipConfig = {
  candidateName: "প্রার্থীর নাম",
  markName: "প্রতীক",
  designation: "সংসদ সদস্য পদপ্রার্থী",
  electionTitle: "জাতীয় সংসদ নির্বাচন",
  centerName: "কেন্দ্রের নাম",
  electionDate: "১২ ফেব্রুয়ারি ২০২৬",
  slogan: "সৎ, যোগ্য ও জনবান্ধব প্রার্থীকে জয়যুক্ত করুন",
  appeal: "আপনার মূল্যবান ভোট দিন",
  voterArea: "ওয়ার্ড নং ও এলাকার নাম",
  layout: "1",
  primaryColor: "#0b6b3a",
  markColor: "#b3121b",
  fontScale: 92,
  pageMarginMm: 5,
  slipGapPx: 6,
  slipsCols: 2,
  slipsRows: 4,
  slipGapMm: 2.5,
  qrMode: "off",
  qrCustomText: "",
  watermarkMode: "off",
  watermarkText: "",
  watermarkOpacity: 12,
  show: {
    serial: true,
    voterNo: true,
    name: true,
    father: true,
    mother: true,
    occupation: false,
    dob: false,
    address: true,
    area: true,
    cutLine: true,
  },
};

function loadSavedConfig(): SlipConfig {
  try {
    const raw = localStorage.getItem(SLIP_CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<SlipConfig>;
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      show: { ...DEFAULT_CONFIG.show, ...(parsed.show ?? {}) },
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export default function App() {
  const [voters, setVoters] = useState<VoterRow[]>(DEFAULT_SAMPLE_VOTERS);
  const [config, setConfig] = useState<SlipConfig>(loadSavedConfig);
  const [images, setImages] = useState<SlipImages>({
    photo: "",
    symbol: "",
    watermark: "",
  });
  const [replacementMap, setReplacementMap] =
    useState<Record<string, string>>(loadReplacementMap);

  useEffect(() => {
    try {
      localStorage.setItem(SLIP_CONFIG_STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Ignore quota errors
    }
  }, [config]);

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  };

  const handleUpdateReplacementMap = (nextMap: Record<string, string>) => {
    setReplacementMap(nextMap);
    saveReplacementMap(nextMap);
  };

  const handleApplyExtracted = (
    rows: VoterRow[],
    area: string,
    mode: "replace" | "append"
  ) => {
    setVoters((prev) => (mode === "append" ? [...prev, ...rows] : rows));
    if (area.trim()) {
      setConfig((prev) => ({ ...prev, voterArea: area.trim() }));
    }
  };

  const handleUpdateRow = (id: string, field: keyof VoterRow, value: string) => {
    setVoters((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  };

  const handleChangeConfig = (patch: Partial<SlipConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const handleChangeShow = (key: keyof ShowFields, value: boolean) => {
    setConfig((prev) => ({
      ...prev,
      show: { ...prev.show, [key]: value },
    }));
  };

  const handleChangeImage = (key: keyof SlipImages, dataUrl: string) => {
    setImages((prev) => ({ ...prev, [key]: dataUrl }));
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="min-h-screen bg-[#f4f6f4] text-[#16201a]">
      {/* Clean 3-Zone Top Bar */}
      <header className="no-print sticky top-0 z-30 bg-white border-b border-[#dce2dd]">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4 sm:gap-8">
          <a
            href="#voter-data"
            className="text-base sm:text-lg font-bold tracking-tight text-[#0b6b3a] whitespace-nowrap shrink-0"
            style={{ fontFamily: "var(--font-display)" }}
          >
            ভোটার স্লিপ ও PDF এক্সট্রাক্টর
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#526058]">
            <a
              href="#voter-data"
              className="py-1 hover:text-[#16201a] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              PDF / Excel ও তালিকা
            </a>
            <a
              href="#slip-print"
              className="py-1 hover:text-[#16201a] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              স্লিপ ও প্রিন্ট
            </a>
          </nav>

          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0b6b3a] text-white text-xs font-medium hover:bg-[#09552e] transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            প্রিন্ট / PDF
          </button>
        </div>
      </header>

      {/* Streamlined Single-Page Workspace (no duplicate boxes) */}
      <main className="max-w-[1380px] mx-auto px-4 sm:px-6 py-6 space-y-8">
        <section id="voter-data" className="no-print scroll-mt-20">
          <PdfExtractorPanel
            voters={voters}
            voterArea={config.voterArea}
            replacementMap={replacementMap}
            onApplyExtracted={handleApplyExtracted}
            onUpdateRow={handleUpdateRow}
            onUpdateReplacementMap={handleUpdateReplacementMap}
            onOpenSlips={() => scrollToSection("slip-print")}
          />
        </section>

        <section id="slip-print" className="scroll-mt-20 space-y-3">
          <h2 className="no-print text-lg font-bold text-[#16201a]">
            ২. স্লিপ ও প্রিন্ট
          </h2>
          <SlipDesignerPanel
            voters={voters}
            config={config}
            images={images}
            onChangeConfig={handleChangeConfig}
            onChangeShow={handleChangeShow}
            onChangeImage={handleChangeImage}
            onPrint={handlePrint}
          />
        </section>
      </main>
    </div>
  );
}
