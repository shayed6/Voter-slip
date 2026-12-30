import { useEffect, useMemo, useState } from "react";
import { Scissors } from "lucide-react";
import type {
  BorderPattern,
  CutMarkStyle,
  SlipConfig,
  SlipImages,
  VoterRow,
} from "../types.ts";
import { enToBnDigits, generateQrDataUrl } from "../utils/voterUtils.ts";

interface SlipSheetProps {
  voters: VoterRow[];
  config: SlipConfig;
  images: SlipImages;
  pageStart?: number;
  pageEnd?: number;
}

const SVG_DASH_MAP: Partial<
  Record<BorderPattern, { dasharray: string; linecap?: "round" | "butt" }>
> = {
  dashed: { dasharray: "6 4" },
  "dashed-wide": { dasharray: "13 7" },
  "dashed-fine": { dasharray: "3.5 3" },
  dotted: { dasharray: "1 4.5", linecap: "round" },
  "dotted-dense": { dasharray: "0.8 2.8", linecap: "round" },
};

function SlipBorderOverlay({
  pattern,
  widthPx,
  color,
  radiusPx,
}: {
  pattern: BorderPattern;
  widthPx: number;
  color: string;
  radiusPx: number;
}) {
  if (pattern === "none") return null;

  const w = Math.max(0.5, Math.min(4, widthPx));
  const half = w / 2;

  if (pattern === "double") {
    const outerInset = half;
    const innerInset = half + Math.max(2, w + 1);
    return (
      <svg className="slip-border-svg" aria-hidden="true">
        <rect
          x={outerInset}
          y={outerInset}
          rx={radiusPx}
          ry={radiusPx}
          fill="none"
          stroke={color}
          strokeWidth={Math.max(0.8, w * 0.75)}
          style={{
            width: `calc(100% - ${outerInset * 2}px)`,
            height: `calc(100% - ${outerInset * 2}px)`,
          }}
        />
        <rect
          x={innerInset}
          y={innerInset}
          rx={Math.max(0, radiusPx - 2)}
          ry={Math.max(0, radiusPx - 2)}
          fill="none"
          stroke={color}
          strokeWidth={Math.max(0.75, w * 0.65)}
          style={{
            width: `calc(100% - ${innerInset * 2}px)`,
            height: `calc(100% - ${innerInset * 2}px)`,
          }}
        />
      </svg>
    );
  }

  const dashSpec = SVG_DASH_MAP[pattern];
  return (
    <svg className="slip-border-svg" aria-hidden="true">
      <rect
        x={half}
        y={half}
        rx={radiusPx}
        ry={radiusPx}
        fill="none"
        stroke={color}
        strokeWidth={w}
        strokeDasharray={dashSpec?.dasharray}
        strokeLinecap={dashSpec?.linecap}
        style={{
          width: `calc(100% - ${w}px)`,
          height: `calc(100% - ${w}px)`,
        }}
      />
    </svg>
  );
}

function SlipCutMarks({ style }: { style: CutMarkStyle }) {
  if (style === "none") return null;

  if (style === "corners") {
    return (
      <div className="slip-cut-marks" aria-hidden="true">
        <span className="slip-cut-corner tl" />
        <span className="slip-cut-corner tr" />
        <span className="slip-cut-corner bl" />
        <span className="slip-cut-corner br" />
      </div>
    );
  }

  if (style === "cross") {
    return (
      <div className="slip-cut-marks" aria-hidden="true">
        <span className="slip-cut-cross tl" />
        <span className="slip-cut-cross tr" />
        <span className="slip-cut-cross bl" />
        <span className="slip-cut-cross br" />
      </div>
    );
  }

  return (
    <div className="slip-cut-marks" aria-hidden="true">
      <span className="slip-cut-corner tl" />
      <span className="slip-cut-corner tr" />
      <span className="slip-cut-corner bl" />
      <span className="slip-cut-corner br" />
      <span className="slip-cut-scissor">
        <Scissors className="w-2.5 h-2.5" strokeWidth={2.2} />
      </span>
    </div>
  );
}

function SlipQrImage({
  row,
  config,
}: {
  row: VoterRow;
  config: SlipConfig;
}) {
  const [src, setSrc] = useState("");

  useEffect(() => {
    let active = true;
    if (config.qrMode === "off") {
      setSrc("");
      return;
    }
    void generateQrDataUrl(config.qrMode, row, config).then((url) => {
      if (active) setSrc(url);
    });
    return () => {
      active = false;
    };
  }, [
    config.qrMode,
    config.qrCustomText,
    config.centerName,
    config.candidateName,
    row.name,
    row.voterNo,
  ]);

  if (!src) return null;
  return (
    <img
      src={src}
      alt="QR কোড"
      className="slip-qr"
      referrerPolicy="no-referrer"
    />
  );
}

export function SlipSheet({
  voters,
  config,
  images,
  pageStart,
  pageEnd,
}: SlipSheetProps) {
  const { show } = config;
  const cols = Math.max(1, Math.min(4, config.slipsCols || 2));
  const rows = Math.max(1, Math.min(6, config.slipsRows || 4));
  const perPage = cols * rows;

  const activeBorderPattern: BorderPattern = show.cutLine
    ? config.borderPattern ?? "dashed"
    : "none";
  const activeCutMarks: CutMarkStyle = show.cutLine
    ? config.cutMarkStyle ?? "none"
    : "none";
  const activeBorderColor = config.borderColor || "#444444";
  const activeBorderWidth = config.borderWidthPx ?? 1.5;
  const activeBorderRadius = config.borderRadiusPx ?? 0;

  const watermarkSrc =
    config.watermarkMode === "symbol"
      ? images.symbol
      : config.watermarkMode === "photo"
        ? images.photo
        : config.watermarkMode === "custom"
          ? images.watermark
          : "";

  const allPages = useMemo(() => {
    const chunks: Array<{ pageNumber: number; rows: VoterRow[] }> = [];
    for (let i = 0; i < voters.length; i += perPage) {
      chunks.push({
        pageNumber: Math.floor(i / perPage) + 1,
        rows: voters.slice(i, i + perPage),
      });
    }
    return chunks;
  }, [voters, perPage]);

  const visiblePages = useMemo(() => {
    if (!pageStart && !pageEnd) return allPages;
    const start = Math.max(1, pageStart ?? 1);
    const end = Math.max(start, pageEnd ?? allPages.length);
    return allPages.filter((p) => p.pageNumber >= start && p.pageNumber <= end);
  }, [allPages, pageStart, pageEnd]);

  const densityClass =
    cols >= 3 || rows >= 5
      ? " compact"
      : perPage <= 4
        ? " spacious"
        : "";

  const sheetStyle = {
    "--c": config.primaryColor,
    "--m": config.markColor,
    "--bc": activeBorderColor,
    "--bw": `${activeBorderWidth}px`,
    "--br": `${activeBorderRadius}px`,
    "--fs": String(config.fontScale / 100),
    "--pm": `${config.pageMarginMm}mm`,
    "--gap-mm": `${config.slipGapMm}mm`,
    "--cols": String(cols),
    "--rows": String(rows),
  } as React.CSSProperties;

  return (
    <div className="a4-pages-wrap">
      {visiblePages.map(({ pageNumber, rows: pageVoters }) => (
        <div key={pageNumber} className="a4-page-frame">
          <div className="a4-page-label no-print tabular-nums">
            <span>
              A4 পাতা {enToBnDigits(pageNumber)} / {enToBnDigits(allPages.length)}
            </span>
            <span>
              {enToBnDigits(cols)}×{enToBnDigits(rows)} গ্রিড ·{" "}
              {enToBnDigits(pageVoters.length)}/{enToBnDigits(perPage)} স্লিপ
            </span>
          </div>

          <div
            className={`slip-sheet l${config.layout}${show.cutLine ? "" : " nocut"}${activeBorderPattern === "double" ? " double-border" : ""}${densityClass}`}
            style={sheetStyle}
          >
            {pageVoters.map((voter) => {
              const lineOne: string[] = [];
              if (show.serial && voter.serial) {
                lineOne.push(`ক্র. নং: ${voter.serial}`);
              }
              if (show.voterNo && voter.voterNo) {
                lineOne.push(`ভোটার নং: ${voter.voterNo}`);
              }

              return (
                <div key={voter.id} className="slip-cell">
                  <div className="slip-card">
                    <SlipBorderOverlay
                      pattern={activeBorderPattern}
                      widthPx={activeBorderWidth}
                      color={activeBorderColor}
                      radiusPx={activeBorderRadius}
                    />

                    {watermarkSrc ? (
                      <div
                        className="slip-wm"
                        style={{ opacity: config.watermarkOpacity / 100 }}
                      >
                        <img
                          src={watermarkSrc}
                          alt=""
                          referrerPolicy="no-referrer"
                        />
                      </div>
                    ) : config.watermarkMode === "text" &&
                      config.watermarkText ? (
                      <div
                        className="slip-wm"
                        style={{ opacity: config.watermarkOpacity / 100 }}
                      >
                        <span>{config.watermarkText}</span>
                      </div>
                    ) : null}

                    <div className="slip-hd">{config.electionTitle}</div>

                    <div className="slip-top">
                      {images.photo ? (
                        <img
                          className="slip-ph"
                          src={images.photo}
                          alt="প্রার্থীর ছবি"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="slip-ph">প্রার্থীর ছবি</div>
                      )}

                      <div className="slip-mid">
                        <div className="slip-nm">{config.candidateName}</div>
                        {config.designation ? (
                          <div className="slip-ds">{config.designation}</div>
                        ) : null}
                        {config.markName ? (
                          <div className="slip-sl">
                            {config.markName} মার্কায় ভোট দিন
                          </div>
                        ) : null}
                        {config.slogan ? (
                          <div className="slip-sg">{config.slogan}</div>
                        ) : null}
                      </div>

                      {images.symbol ? (
                        <img
                          className="slip-sym"
                          src={images.symbol}
                          alt="নির্বাচনী প্রতীক"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="slip-sym">প্রতীক</div>
                      )}
                    </div>

                    <div className="slip-info">
                      <div className="slip-info-body">
                        <SlipQrImage row={voter} config={config} />
                        {lineOne.length > 0 ? (
                          <div>{lineOne.join(" | ")}</div>
                        ) : null}
                        {show.name && voter.name ? (
                          <div>
                            নাম: <strong>{voter.name}</strong>
                          </div>
                        ) : null}
                        {show.father && voter.father ? (
                          <div>পিতা: {voter.father}</div>
                        ) : null}
                        {show.mother && voter.mother ? (
                          <div>মাতা: {voter.mother}</div>
                        ) : null}
                        {show.occupation && voter.occupation ? (
                          <div>পেশা: {voter.occupation}</div>
                        ) : null}
                        {show.dob && voter.dob ? (
                          <div>জন্ম তারিখ: {voter.dob}</div>
                        ) : null}
                        {show.address && voter.address ? (
                          <div>ঠিকানা: {voter.address}</div>
                        ) : null}
                        {show.area && config.voterArea ? (
                          <div>ভোটার এলাকা: {config.voterArea}</div>
                        ) : null}
                      </div>
                    </div>

                    <div className="slip-ft">
                      <span>ভোটকেন্দ্র: {config.centerName}</span>
                      {config.electionDate ? (
                        <span>ভোটের তারিখ: {config.electionDate}</span>
                      ) : null}
                    </div>

                    {config.appeal ? (
                      <div className="slip-ap">{config.appeal}</div>
                    ) : null}
                  </div>

                  <SlipCutMarks style={activeCutMarks} />
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
