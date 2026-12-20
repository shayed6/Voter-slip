import { useEffect, useMemo, useState } from "react";
import type { SlipConfig, SlipImages, VoterRow } from "../types.ts";
import { enToBnDigits, generateQrDataUrl } from "../utils/voterUtils.ts";

interface SlipSheetProps {
  voters: VoterRow[];
  config: SlipConfig;
  images: SlipImages;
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

export function SlipSheet({ voters, config, images }: SlipSheetProps) {
  const { show } = config;
  const cols = Math.max(1, Math.min(4, config.slipsCols || 2));
  const rows = Math.max(1, Math.min(6, config.slipsRows || 4));
  const perPage = cols * rows;

  const watermarkSrc =
    config.watermarkMode === "symbol"
      ? images.symbol
      : config.watermarkMode === "photo"
        ? images.photo
        : config.watermarkMode === "custom"
          ? images.watermark
          : "";

  const pages = useMemo(() => {
    const chunks: VoterRow[][] = [];
    for (let i = 0; i < voters.length; i += perPage) {
      chunks.push(voters.slice(i, i + perPage));
    }
    return chunks;
  }, [voters, perPage]);

  const densityClass =
    cols >= 3 || rows >= 5
      ? " compact"
      : perPage <= 4
        ? " spacious"
        : "";

  const sheetStyle = {
    "--c": config.primaryColor,
    "--m": config.markColor,
    "--fs": String(config.fontScale / 100),
    "--pm": `${config.pageMarginMm}mm`,
    "--gap-mm": `${config.slipGapMm}mm`,
    "--cols": String(cols),
    "--rows": String(rows),
  } as React.CSSProperties;

  return (
    <div className="a4-pages-wrap">
      {pages.map((pageVoters, pageIndex) => (
        <div key={pageIndex} className="a4-page-frame">
          <div className="a4-page-label no-print tabular-nums">
            <span>
              A4 পাতা {enToBnDigits(pageIndex + 1)} / {enToBnDigits(pages.length)}
            </span>
            <span>
              {enToBnDigits(cols)}×{enToBnDigits(rows)} গ্রিড ·{" "}
              {enToBnDigits(pageVoters.length)}/{enToBnDigits(perPage)} স্লিপ
            </span>
          </div>

          <div
            className={`slip-sheet l${config.layout}${show.cutLine ? "" : " nocut"}${densityClass}`}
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
                <div key={voter.id} className="slip-card">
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
                  ) : config.watermarkMode === "text" && config.watermarkText ? (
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
                      {lineOne.length > 0 ? <div>{lineOne.join(" | ")}</div> : null}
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
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
