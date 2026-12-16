import type { Address, Hex } from "viem";

export type PreviewKind = "text" | "json" | "csv" | "image" | "pdf" | "binary";

export type DecryptedPreview = {
  id: string;
  category: string;
  fileName?: string;
  bytes: Uint8Array;
  kind: PreviewKind;
  mimeType: string;
  textPreview?: string;
  objectUrl?: string;
  transactionHash: Hex;
  author: Address;
};

export function extensionForMime(mimeType: string, kind: PreviewKind): string {
  switch (mimeType.toLowerCase()) {
    case "application/pdf":
      return ".pdf";
    case "image/png":
      return ".png";
    case "image/jpeg":
      return ".jpg";
    case "image/webp":
      return ".webp";
    case "application/json":
      return ".json";
    case "text/csv":
    case "application/csv":
      return ".csv";
    case "application/xml":
    case "text/xml":
      return ".xml";
    case "application/rtf":
    case "text/rtf":
      return ".rtf";
    case "application/dicom":
      return ".dcm";
    case "text/plain":
      return ".txt";
    default:
      if (kind === "json") return ".json";
      if (kind === "csv") return ".csv";
      if (kind === "text") return ".txt";
      if (kind === "pdf") return ".pdf";
      return ".bin";
  }
}

export const SAFE_INLINE_MIME_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
]);

function createObjectUrl(bytes: Uint8Array, mimeType: string): string {
  const safeMime = SAFE_INLINE_MIME_TYPES.has(mimeType.toLowerCase())
    ? mimeType
    : "application/octet-stream";
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return URL.createObjectURL(new Blob([copy.buffer], { type: safeMime }));
}

function sanitizeFileName(fileName: string): string {
  const withoutControls = Array.from(fileName, (char) => {
    const code = char.charCodeAt(0);
    return code <= 0x1f || code === 0x7f ? "_" : char;
  }).join("");
  const cleaned = withoutControls
    .replace(/[<>:"/\\|?*]+/g, "_")
    .replace(/^\.+/, "")
    .trim();
  return cleaned.slice(0, 180) || "clinical-record.bin";
}

function isWebP(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  );
}

function isDicom(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 132 &&
    bytes[128] === 0x44 && // D
    bytes[129] === 0x49 && // I
    bytes[130] === 0x43 && // C
    bytes[131] === 0x4d // M
  );
}

function looksLikeCsv(text: string, fileName?: string, mimeHint?: string): boolean {
  const lowerName = fileName?.toLowerCase() ?? "";
  const lowerMime = mimeHint?.toLowerCase() ?? "";
  if (lowerName.endsWith(".csv") || lowerMime.includes("csv")) return true;
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return false;
  const headerCommas = (lines[0].match(/,/g) ?? []).length;
  if (headerCommas < 1) return false;
  return lines.slice(1, 5).every((line) => (line.match(/,/g) ?? []).length === headerCommas);
}

export function detectDocumentPreview(params: {
  id: string;
  category: string;
  bytes: Uint8Array;
  transactionHash: Hex;
  author: Address;
  fileName?: string;
  mimeHint?: string;
}): DecryptedPreview {
  const { id, category, bytes, transactionHash, author, fileName, mimeHint } = params;
  const lowerName = fileName?.toLowerCase() ?? "";
  const lowerMime = mimeHint?.toLowerCase() ?? "";

  // 1. PDF magic bytes (%PDF) or explicit PDF hint
  if (
    (bytes.length >= 4 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46) ||
    lowerMime === "application/pdf" ||
    lowerName.endsWith(".pdf")
  ) {
    return {
      id,
      category,
      fileName: fileName ?? `${category}-${id.slice(0, 8)}.pdf`,
      bytes,
      kind: "pdf",
      mimeType: "application/pdf",
      objectUrl: createObjectUrl(bytes, "application/pdf"),
      transactionHash,
      author,
    };
  }

  // 2. PNG
  if (
    (bytes.length >= 4 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47) ||
    lowerMime === "image/png" ||
    lowerName.endsWith(".png")
  ) {
    return {
      id,
      category,
      fileName: fileName ?? `${category}-${id.slice(0, 8)}.png`,
      bytes,
      kind: "image",
      mimeType: "image/png",
      objectUrl: createObjectUrl(bytes, "image/png"),
      transactionHash,
      author,
    };
  }

  // 3. JPEG
  if (
    (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) ||
    lowerMime === "image/jpeg" ||
    lowerName.endsWith(".jpg") ||
    lowerName.endsWith(".jpeg")
  ) {
    return {
      id,
      category,
      fileName: fileName ?? `${category}-${id.slice(0, 8)}.jpg`,
      bytes,
      kind: "image",
      mimeType: "image/jpeg",
      objectUrl: createObjectUrl(bytes, "image/jpeg"),
      transactionHash,
      author,
    };
  }

  // 4. WebP
  if (isWebP(bytes) || lowerMime === "image/webp" || lowerName.endsWith(".webp")) {
    return {
      id,
      category,
      fileName: fileName ?? `${category}-${id.slice(0, 8)}.webp`,
      bytes,
      kind: "image",
      mimeType: "image/webp",
      objectUrl: createObjectUrl(bytes, "image/webp"),
      transactionHash,
      author,
    };
  }

  // 5. DICOM medical imaging binary
  if (isDicom(bytes) || lowerMime === "application/dicom" || lowerName.endsWith(".dcm")) {
    return {
      id,
      category,
      fileName: fileName ?? `${category}-${id.slice(0, 8)}.dcm`,
      bytes,
      kind: "binary",
      mimeType: "application/dicom",
      transactionHash,
      author,
    };
  }

  // 6. UTF-8 text / JSON / CSV / XML / RTF
  try {
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const trimmed = decoded.trim();

    if (
      lowerMime.includes("json") ||
      lowerName.endsWith(".json") ||
      trimmed.startsWith("{") ||
      trimmed.startsWith("[")
    ) {
      try {
        const pretty = JSON.stringify(JSON.parse(trimmed), null, 2);
        return {
          id,
          category,
          fileName: fileName ?? `${category}-${id.slice(0, 8)}.json`,
          bytes,
          kind: "json",
          mimeType: "application/json",
          textPreview: pretty.slice(0, 48_000),
          transactionHash,
          author,
        };
      } catch {
        // Fall through to CSV / plain text
      }
    }

    if (looksLikeCsv(decoded, fileName, mimeHint)) {
      return {
        id,
        category,
        fileName: fileName ?? `${category}-${id.slice(0, 8)}.csv`,
        bytes,
        kind: "csv",
        mimeType: "text/csv",
        textPreview: decoded.slice(0, 48_000),
        transactionHash,
        author,
      };
    }

    const textMime = lowerName.endsWith(".xml") || lowerMime.includes("xml")
      ? "application/xml"
      : lowerName.endsWith(".rtf") || lowerMime.includes("rtf")
        ? "application/rtf"
        : "text/plain";

    return {
      id,
      category,
      fileName: fileName ?? `${category}-${id.slice(0, 8)}${extensionForMime(textMime, "text")}`,
      bytes,
      kind: "text",
      mimeType: textMime,
      textPreview: decoded.slice(0, 48_000),
      transactionHash,
      author,
    };
  } catch {
    return {
      id,
      category,
      fileName: fileName ?? `${category}-${id.slice(0, 8)}.bin`,
      bytes,
      kind: "binary",
      mimeType: "application/octet-stream",
      transactionHash,
      author,
    };
  }
}

export function triggerBlobDownload(bytes: Uint8Array, fileName: string, mimeType: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const safeDownloadMime = SAFE_INLINE_MIME_TYPES.has(mimeType.toLowerCase())
    ? mimeType
    : "application/octet-stream";
  const url = URL.createObjectURL(new Blob([copy.buffer], { type: safeDownloadMime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = sanitizeFileName(fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
