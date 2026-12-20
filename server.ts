import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";
import { getGeminiClient } from "./server/gemini.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png"]);
const MAX_BASE64_LENGTH = 20 * 1024 * 1024; // ~15MB raw image

const VOTER_OCR_SYSTEM_INSTRUCTION = `তুমি একজন অত্যন্ত নির্ভুল বাংলা ভোটার তালিকা OCR বিশেষজ্ঞ। প্রদত্ত ছবিটি বাংলাদেশ নির্বাচন কমিশনের একটি ভোটার তালিকার পাতা। এর মূল PDF ফন্ট নষ্ট বা স্ক্যান করা হতে পারে, তাই ছবিটি চোখে দেখে প্রতিটি অক্ষর ও সংখ্যা নিখুঁত ইউনিকোড বাংলায় পড়বে।

যুক্তাক্ষর (ক্ষ, ক্ত, স্ত, স্থ, প্র, ব্র, ন্দ, ন্ত, ম্ম, ন্ম, ব্য, ঙ্গ, দ্ধ, ট্র, ড্ড, ত্ত, জ্জ, ত্র, ক্র, শ্র, স্ম, স্প, ষ্ট, ষ্ঠ, ষ্ণ, ল্ল, প্প, ক্ষ্ম, ন্ত্র, দ্ব, স্ব, দ্য, ধ্য ইত্যাদি) ও কার চিহ্ন (ি, ী, ু, ূ, ৃ, ে, ৈ, ো, ৌ, ং, ঃ, ঁ) অবশ্যই শতভাগ সঠিক হতে হবে। রেফ ও য-ফলা যেন বাদ না যায়।

প্রতিটি ভোটারের জন্য এক লাইন লেখো, ঘরগুলো " | " দিয়ে আলাদা করে, ঠিক এই ক্রমে:
ক্রমিক নং | ভোটার নং | নাম | পিতা | মাতা | পেশা | জন্ম তারিখ | ঠিকানা

কঠোর নিয়ম:
1. শুধু ডেটা লাইনগুলো দাও। কোনো ভূমিকা, শিরোনাম, ব্যাখ্যা, সারসংক্ষেপ, বা মার্কডাউন/কোড ব্লক দেবে না।
2. কোনো ঘরের তথ্য না থাকলে ঘরটা ফাঁকা রাখো, কিন্তু " | " বাদ দেবে না। প্রতিটি ভোটারের লাইনে ঠিক ৮টি ঘর (৭টি "|") থাকবে।
3. সংখ্যা যেভাবে ছবিতে আছে সেভাবেই রাখো (বাংলা বা ইংরেজি)। ভোটার নং এর সব অঙ্ক হুবহু ঠিক রাখো, কোনো অঙ্ক বাদ বা পরিবর্তন করবে না।
4. যে নাম, পিতা, মাতা, পেশা, তারিখ বা ঠিকানা পরিষ্কার পড়া যায় না, সেখানে অনুমান করবে না। ওই ঘরে শুধু [?] লিখো। (অস্পষ্ট কোনো শব্দ আংশিক পড়া গেলে অনুমান না করে পুরো ঘর বা অস্পষ্ট অংশে [?] লিখো।)
5. কোনো ভোটার বাদ দেবে না, ডুপ্লিকেটও করবে না। ছবিতে সাধারণত ২ বা ৩ কলামে সাজানো থাকে—বাম থেকে ডান, উপর থেকে নিচে ঠিক যে ক্রমে ভোটার আছে সেই ক্রমে দাও। (ভোটার বক্সে স্বামী লেখা থাকলেও পিতা/স্বামীর ঘরে সেটিই লিখো।)
6. এই পাতার শীর্ষে বা হেডারে যদি "ভোটার এলাকার নাম ও নম্বর" (বা "ভোটার এলাকার নাম") দেখা যায়, তবে একদম প্রথম লাইনে শুধু একবার এই ফরম্যাটে লেখো:
এলাকা: <এলাকার নাম ও নম্বর>
7. পাতার শেষে বা হেডারে থাকা পাতার নম্বর, মুদ্রণের তারিখ, মোট ভোটার সংখ্যা ইত্যাদি বাদ দাও।`;

interface NormalizedPageResult {
  pageNumber: number;
  area: string;
  lines: string[];
  rawText: string;
  voterCount: number;
  unclearCount: number;
}

function normalizeVoterOutput(
  text: string,
  pageNumber: number
): NormalizedPageResult {
  const cleaned = text
    .replace(/^```[a-zA-Z]*\s*/gm, "")
    .replace(/```\s*$/gm, "")
    .replace(/\r/g, "");

  const rawLines = cleaned
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  let area = "";
  const lines: string[] = [];
  let unclearCount = 0;

  for (const line of rawLines) {
    if (/^এলাকা\s*[:：]/.test(line)) {
      if (!area) {
        area = line.replace(/^এলাকা\s*[:：]\s*/, "").trim();
      }
      continue;
    }

    // Ignore accidental header rows if model echoes them
    if (
      line.includes("ক্রমিক নং") &&
      line.includes("ভোটার নং") &&
      line.includes("পিতা") &&
      line.includes("মাতা")
    ) {
      continue;
    }

    if (!line.includes("|")) {
      continue;
    }

    const rawParts = line.split("|").map((part) => part.trim());
    // Ensure strictly 8 columns
    const parts: string[] = [];
    for (let i = 0; i < 8; i++) {
      if (i < 7) {
        parts.push(rawParts[i] ?? "");
      } else {
        // If there was an extra '|' inside address, join remaining with ', '
        const rest = rawParts.slice(7).filter((x) => x.length > 0);
        parts.push(rest.join(", "));
      }
    }

    // Skip empty rows where everything is blank
    if (parts.every((p) => p.length === 0)) {
      continue;
    }

    for (const p of parts) {
      if (p.includes("[?]")) {
        unclearCount += 1;
      }
    }

    lines.push(parts.join(" | "));
  }

  const rawTextParts: string[] = [];
  if (area) {
    rawTextParts.push(`এলাকা: ${area}`);
  }
  rawTextParts.push(...lines);

  return {
    pageNumber,
    area,
    lines,
    rawText: rawTextParts.join("\n"),
    voterCount: lines.length,
    unclearCount,
  };
}

function getHttpStatusFromError(err: unknown): number {
  if (err && typeof err === "object") {
    const e = err as { status?: number; statusCode?: number; code?: string | number };
    if (typeof e.status === "number" && e.status >= 400 && e.status < 600) {
      return e.status;
    }
    if (typeof e.statusCode === "number" && e.statusCode >= 400 && e.statusCode < 600) {
      return e.statusCode;
    }
    if (typeof e.code === "number" && e.code >= 400 && e.code < 600) {
      return e.code;
    }
  }
  return 500;
}

function formatErrorMessage(err: unknown): { status: number; message: string } {
  const status = getHttpStatusFromError(err);
  const rawMessage = err instanceof Error ? err.message : String(err);

  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 500,
      message: "সার্ভারে GEMINI_API_KEY কনফিগার করা হয়নি।",
    };
  }
  if (
    status === 403 ||
    rawMessage.includes("PERMISSION_DENIED") ||
    rawMessage.includes("API_KEY_INVALID")
  ) {
    return {
      status: status === 403 ? 403 : 400,
      message:
        "API কী যাচাই করা যায়নি। অনুগ্রহ করে Settings > Secrets প্যানেল থেকে কী পরীক্ষা করুন।",
    };
  }
  if (status === 429 || rawMessage.includes("RESOURCE_EXHAUSTED")) {
    return {
      status: 429,
      message:
        "অনেক বেশি অনুরোধ পাঠানো হয়েছে (রেট লিমিট)। কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করুন।",
    };
  }
  return {
    status,
    message: rawMessage || "পাতাটি পড়ার সময় সমস্যা হয়েছে।",
  };
}

async function callGeminiWithRetry(
  imageBase64: string,
  mimeType: string,
  pageNumber: number
): Promise<string> {
  const ai = getGeminiClient();
  const prompt = `এই ভোটার তালিকার পাতা (পৃষ্ঠা ${pageNumber}) ছবি দেখে সব ভোটারের তথ্য সঠিক ইউনিকোড বাংলায়, ঠিক ৮টি " | "-আলাদা করা ঘরে লেখো। কোনো ভূমিকা বা ব্যাখ্যা দেবে না।`;

  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction: VOTER_OCR_SYSTEM_INSTRUCTION,
        input: [
          {
            type: "image",
            mime_type: mimeType,
            data: imageBase64,
          },
          {
            type: "text",
            text: prompt,
          },
        ],
        generation_config: {
          thinking_level: "medium",
        },
        store: false,
      });

      return interaction.output_text ?? "";
    } catch (err) {
      lastError = err;
      const status = getHttpStatusFromError(err);
      const retryable = status === 429 || status === 500 || status === 503;
      if (!retryable || attempt === 2) {
        throw err;
      }
      const delayMs = 900 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: "25mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.post("/api/extract-voter-page", async (req, res) => {
    try {
      const body = req.body as {
        imageBase64?: unknown;
        mimeType?: unknown;
        pageNumber?: unknown;
      };

      const imageBase64 =
        typeof body.imageBase64 === "string" ? body.imageBase64.trim() : "";
      const mimeType =
        typeof body.mimeType === "string" ? body.mimeType.trim() : "image/jpeg";
      const pageNumber = Number(body.pageNumber);

      if (!imageBase64 || imageBase64.length > MAX_BASE64_LENGTH) {
        res.status(400).json({
          error: "অবৈধ বা অতিরিক্ত বড় ছবির ডেটা পাঠানো হয়েছে।",
        });
        return;
      }
      if (!ALLOWED_MIME_TYPES.has(mimeType)) {
        res.status(400).json({
          error: "শুধুমাত্র JPEG বা PNG ছবির ফরম্যাট সমর্থিত।",
        });
        return;
      }
      if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > 2000) {
        res.status(400).json({
          error: "পাতার নম্বর সঠিক নয়।",
        });
        return;
      }

      const rawOutput = await callGeminiWithRetry(
        imageBase64,
        mimeType,
        pageNumber
      );
      const parsed = normalizeVoterOutput(rawOutput, pageNumber);
      res.json(parsed);
    } catch (err) {
      const formatted = formatErrorMessage(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, "0.0.0.0", () => {
    console.log(`Voter Slip & PDF Extractor server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
