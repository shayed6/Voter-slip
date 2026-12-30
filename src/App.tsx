import { useCallback, useEffect, useRef, useState } from "react";
import { Printer } from "lucide-react";
import type {
  SavedProfile,
  ShowFields,
  SlipConfig,
  SlipImages,
  VoterRow,
} from "./types.ts";
import {
  SLIP_CONFIG_STORAGE_KEY,
  generateRowId,
  loadReplacementMap,
  prewarmQrCodes,
  saveReplacementMap,
} from "./utils/voterUtils.ts";
import {
  clearPersistedVoters,
  loadPersistedState,
  savePersistedConfig,
  savePersistedCustomColumns,
  savePersistedImages,
  savePersistedProfiles,
  savePersistedVoters,
} from "./utils/storage.ts";
import { optimizeDataUrl } from "./utils/imageOptimize.ts";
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
  borderPattern: "dashed",
  borderWidthPx: 1.5,
  borderColor: "#444444",
  borderRadiusPx: 0,
  cutMarkStyle: "none",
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

function mergeConfig(parsed?: Partial<SlipConfig>): SlipConfig {
  if (!parsed) return DEFAULT_CONFIG;
  return {
    ...DEFAULT_CONFIG,
    ...parsed,
    show: { ...DEFAULT_CONFIG.show, ...(parsed.show ?? {}) },
  };
}

function loadLegacyConfigFallback(): SlipConfig {
  try {
    const raw = localStorage.getItem(SLIP_CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    return mergeConfig(JSON.parse(raw) as Partial<SlipConfig>);
  } catch {
    return DEFAULT_CONFIG;
  }
}

export default function App() {
  const [voters, setVoters] = useState<VoterRow[]>(DEFAULT_SAMPLE_VOTERS);
  const [customColumns, setCustomColumns] = useState<string[]>([]);
  const [config, setConfig] = useState<SlipConfig>(loadLegacyConfigFallback);
  const [images, setImages] = useState<SlipImages>({
    photo: "",
    symbol: "",
    watermark: "",
  });
  const [profiles, setProfiles] = useState<SavedProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const [replacementMap, setReplacementMap] =
    useState<Record<string, string>>(loadReplacementMap);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);
  const [isPreparingPrint, setIsPreparingPrint] = useState(false);

  const activeBatchRef = useRef<VoterRow[]>(DEFAULT_SAMPLE_VOTERS);

  // Restore saved voters, photos/symbols, config, and profiles from IndexedDB on load
  useEffect(() => {
    let active = true;
    void loadPersistedState().then((state) => {
      if (!active) return;
      if (Array.isArray(state.voters)) {
        setVoters(state.voters);
      }
      if (Array.isArray(state.customColumns)) {
        setCustomColumns(state.customColumns);
      }
      if (state.config) {
        setConfig(mergeConfig(state.config));
      }
      if (state.images) {
        const rawPhoto = state.images.photo ?? "";
        const rawSymbol = state.images.symbol ?? "";
        const rawWm = state.images.watermark ?? "";
        setImages({
          photo: rawPhoto,
          symbol: rawSymbol,
          watermark: rawWm,
        });
        // Silently compress previously stored oversized base64 images for fast printing
        const MAX_RAW_LEN = 220_000;
        if (
          rawPhoto.length > MAX_RAW_LEN ||
          rawSymbol.length > MAX_RAW_LEN ||
          rawWm.length > MAX_RAW_LEN
        ) {
          void Promise.all([
            rawPhoto.length > MAX_RAW_LEN
              ? optimizeDataUrl(rawPhoto, 340, true)
              : Promise.resolve(rawPhoto),
            rawSymbol.length > MAX_RAW_LEN
              ? optimizeDataUrl(rawSymbol, 380, false)
              : Promise.resolve(rawSymbol),
            rawWm.length > MAX_RAW_LEN
              ? optimizeDataUrl(rawWm, 380, false)
              : Promise.resolve(rawWm),
          ]).then(([photo, symbol, watermark]) => {
            if (!active) return;
            setImages({ photo, symbol, watermark });
          });
        }
      }
      if (Array.isArray(state.profiles)) {
        setProfiles(state.profiles);
      }
      if (state.activeProfileId !== undefined) {
        setActiveProfileId(state.activeProfileId);
      }
      if (typeof state.savedAt === "number") {
        setSavedAt(state.savedAt);
      }
      setIsHydrated(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Debounced auto-save for voters
  useEffect(() => {
    if (!isHydrated) return;
    const timer = setTimeout(() => {
      void savePersistedVoters(voters).then((ts) => setSavedAt(ts));
    }, 350);
    return () => clearTimeout(timer);
  }, [voters, isHydrated]);

  // Debounced auto-save for custom voter columns
  useEffect(() => {
    if (!isHydrated) return;
    const timer = setTimeout(() => {
      void savePersistedCustomColumns(customColumns).then((ts) =>
        setSavedAt(ts)
      );
    }, 250);
    return () => clearTimeout(timer);
  }, [customColumns, isHydrated]);

  // Debounced auto-save for config (IndexedDB + localStorage fallback)
  useEffect(() => {
    if (!isHydrated) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(SLIP_CONFIG_STORAGE_KEY, JSON.stringify(config));
      } catch {
        // Ignore quota errors
      }
      void savePersistedConfig(config).then((ts) => setSavedAt(ts));
    }, 300);
    return () => clearTimeout(timer);
  }, [config, isHydrated]);

  // Auto-save for candidate photo, election symbol, and watermark
  useEffect(() => {
    if (!isHydrated) return;
    const timer = setTimeout(() => {
      void savePersistedImages(images).then((ts) => setSavedAt(ts));
    }, 250);
    return () => clearTimeout(timer);
  }, [images, isHydrated]);

  // Auto-save saved profiles
  useEffect(() => {
    if (!isHydrated) return;
    const timer = setTimeout(() => {
      void savePersistedProfiles(profiles, activeProfileId).then((ts) =>
        setSavedAt(ts)
      );
    }, 250);
    return () => clearTimeout(timer);
  }, [profiles, activeProfileId, isHydrated]);

  // Restore paginated screen preview after browser print finishes
  useEffect(() => {
    const handleAfterPrint = () => {
      setIsPreparingPrint(false);
    };
    window.addEventListener("afterprint", handleAfterPrint);
    return () => window.removeEventListener("afterprint", handleAfterPrint);
  }, []);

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
    mode: "replace" | "append",
    importedCustomColumns?: string[]
  ) => {
    setVoters((prev) => (mode === "append" ? [...prev, ...rows] : rows));
    if (area.trim()) {
      setConfig((prev) => ({ ...prev, voterArea: area.trim() }));
    }
    if (importedCustomColumns && importedCustomColumns.length > 0) {
      setCustomColumns((prev) => {
        const merged = [...prev];
        for (const col of importedCustomColumns) {
          if (col && !merged.includes(col)) merged.push(col);
        }
        return merged;
      });
    }
  };

  const handleUpdateRow = (id: string, field: keyof VoterRow, value: string) => {
    setVoters((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  };

  const handleUpdateCustomField = (
    id: string,
    colName: string,
    value: string
  ) => {
    setVoters((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const nextCustom = { ...(row.customFields ?? {}), [colName]: value };
        return { ...row, customFields: nextCustom };
      })
    );
  };

  const handleAddCustomColumn = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setCustomColumns((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
  };

  const handleRemoveCustomColumn = (name: string) => {
    setCustomColumns((prev) => prev.filter((c) => c !== name));
    setVoters((prev) =>
      prev.map((row) => {
        if (!row.customFields || !(name in row.customFields)) return row;
        const nextCustom = { ...row.customFields };
        delete nextCustom[name];
        return {
          ...row,
          customFields: Object.keys(nextCustom).length ? nextCustom : undefined,
        };
      })
    );
  };

  const handleClearAll = () => {
    setVoters([]);
    void clearPersistedVoters();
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

  const handleSelectProfile = (id: string) => {
    const target = profiles.find((p) => p.id === id);
    if (!target) return;
    setActiveProfileId(target.id);
    setConfig(mergeConfig(target.config));
    setImages({
      photo: target.images.photo ?? "",
      symbol: target.images.symbol ?? "",
      watermark: target.images.watermark ?? "",
    });
  };

  const handleSaveNewProfile = (name: string) => {
    const profile: SavedProfile = {
      id: generateRowId(),
      name,
      updatedAt: Date.now(),
      config: { ...config, show: { ...config.show } },
      images: { ...images },
    };
    setProfiles((prev) => [profile, ...prev]);
    setActiveProfileId(profile.id);
  };

  const handleUpdateActiveProfile = () => {
    if (!activeProfileId) return;
    setProfiles((prev) =>
      prev.map((p) =>
        p.id === activeProfileId
          ? {
              ...p,
              updatedAt: Date.now(),
              config: { ...config, show: { ...config.show } },
              images: { ...images },
            }
          : p
      )
    );
  };

  const handleDeleteProfile = (id: string) => {
    setProfiles((prev) => prev.filter((p) => p.id !== id));
    if (activeProfileId === id) {
      setActiveProfileId(null);
    }
  };

  const handleActiveBatchChange = useCallback((batchVoters: VoterRow[]) => {
    activeBatchRef.current = batchVoters;
  }, []);

  const handlePrint = async () => {
    setIsPreparingPrint(true);
    try {
      await prewarmQrCodes(activeBatchRef.current, config);
    } catch {
      // Proceed to print even if QR generation fails on a single item
    }
    // Wait two animation frames so all pages in the active batch mount cleanly
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => resolve());
      });
    });
    window.print();
    // Safety fallback in case browser doesn't emit afterprint reliably
    setTimeout(() => {
      setIsPreparingPrint(false);
    }, 1500);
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
            disabled={isPreparingPrint}
            onClick={() => void handlePrint()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0b6b3a] text-white text-xs font-medium hover:bg-[#09552e] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            {isPreparingPrint ? "প্রস্তুত হচ্ছে..." : "প্রিন্ট / PDF"}
          </button>
        </div>
      </header>

      {/* Streamlined Single-Page Workspace */}
      <main className="max-w-[1380px] mx-auto px-4 sm:px-6 py-6 space-y-8">
        <section id="voter-data" className="no-print scroll-mt-20">
          <PdfExtractorPanel
            voters={voters}
            customColumns={customColumns}
            voterArea={config.voterArea}
            slipConfig={config}
            replacementMap={replacementMap}
            savedAt={savedAt}
            onApplyExtracted={handleApplyExtracted}
            onUpdateRow={handleUpdateRow}
            onUpdateCustomField={handleUpdateCustomField}
            onAddCustomColumn={handleAddCustomColumn}
            onRemoveCustomColumn={handleRemoveCustomColumn}
            onUpdateReplacementMap={handleUpdateReplacementMap}
            onClearAll={handleClearAll}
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
            profiles={profiles}
            activeProfileId={activeProfileId}
            isPreparingPrint={isPreparingPrint}
            onChangeConfig={handleChangeConfig}
            onChangeShow={handleChangeShow}
            onChangeImage={handleChangeImage}
            onSelectProfile={handleSelectProfile}
            onSaveNewProfile={handleSaveNewProfile}
            onUpdateActiveProfile={handleUpdateActiveProfile}
            onDeleteProfile={handleDeleteProfile}
            onPrint={() => void handlePrint()}
            onActiveBatchChange={handleActiveBatchChange}
          />
        </section>
      </main>
    </div>
  );
}
