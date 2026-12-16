/**
 * Strict client-side clinical document validator.
 * Blocks executables/scripts and enforces the 1 MiB hosted staging ceiling
 * so uploaded records remain safe and reliably downloadable.
 */

export const MAX_CLINICAL_FILE_BYTES = 1024 * 1024; // 1 MiB hard limit

export const ALLOWED_CLINICAL_EXTENSIONS = [
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".txt",
  ".csv",
  ".json",
  ".xml",
  ".dcm",
  ".rtf",
] as const;

export const CLINICAL_FILE_ACCEPT = ALLOWED_CLINICAL_EXTENSIONS.join(",");

const BLOCKED_EXTENSIONS = new Set([
  ".exe",
  ".dll",
  ".msi",
  ".bat",
  ".cmd",
  ".com",
  ".scr",
  ".pif",
  ".vbs",
  ".vbe",
  ".js",
  ".jse",
  ".mjs",
  ".cjs",
  ".ps1",
  ".psm1",
  ".sh",
  ".bash",
  ".zsh",
  ".app",
  ".dmg",
  ".pkg",
  ".deb",
  ".rpm",
  ".apk",
  ".ipa",
  ".jar",
  ".war",
  ".html",
  ".htm",
  ".svg",
  ".php",
  ".py",
  ".rb",
  ".pl",
  ".zip",
  ".rar",
  ".7z",
  ".tar",
  ".gz",
]);

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/plain",
  "text/csv",
  "application/csv",
  "application/vnd.ms-excel",
  "application/json",
  "text/json",
  "application/xml",
  "text/xml",
  "application/dicom",
  "application/rtf",
  "text/rtf",
]);

const ALLOWED_EXTENSION_SET = new Set<string>(ALLOWED_CLINICAL_EXTENSIONS);

const TEXT_EXTENSIONS = new Set([".txt", ".csv", ".json", ".xml", ".rtf"]);

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function extractExtension(fileName: string): string {
  const trimmed = fileName.trim().toLowerCase();
  const lastDot = trimmed.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === trimmed.length - 1) return "";
  return trimmed.slice(lastDot);
}

export type FileValidationResult =
  | { valid: true }
  | { valid: false; error: string };

export function validateClinicalFile(file: File): FileValidationResult {
  const ext = extractExtension(file.name);

  if (ext && BLOCKED_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: `Blocked unsafe file type (${ext}). Only clinical documents are allowed: PDF, PNG, JPG, WEBP, TXT, CSV, JSON, XML, RTF, or DICOM (.dcm).`,
    };
  }

  if (!ext || !ALLOWED_EXTENSION_SET.has(ext)) {
    return {
      valid: false,
      error: `Unsupported file format${ext ? ` (${ext})` : ""}. Allowed clinical formats: PDF, PNG, JPG, WEBP, TXT, CSV, JSON, XML, RTF, DICOM (.dcm).`,
    };
  }

  const normalizedMime = file.type.trim().toLowerCase();
  if (normalizedMime) {
    const isDicomOctet = ext === ".dcm" && normalizedMime === "application/octet-stream";
    const isCsvExcel = ext === ".csv" && normalizedMime === "application/vnd.ms-excel";
    const mimeAllowed =
      (ALLOWED_MIME_TYPES.has(normalizedMime) &&
        (normalizedMime !== "application/vnd.ms-excel" || isCsvExcel)) ||
      isDicomOctet;

    if (!mimeAllowed) {
      return {
        valid: false,
        error: `Unsupported MIME type (${normalizedMime}) for ${file.name}. Upload a genuine PDF, image, text, JSON, XML, CSV, or DICOM file.`,
      };
    }
  }

  if (file.size <= 0) {
    return {
      valid: false,
      error: "Selected file is empty (0 bytes). Choose a valid clinical document.",
    };
  }

  if (file.size > MAX_CLINICAL_FILE_BYTES) {
    return {
      valid: false,
      error: `File exceeds the 1 MiB clinical upload limit (${formatFileSize(file.size)} selected). Compress or split the file to 1 MiB or less.`,
    };
  }

  return { valid: true };
}

function hasExecutableSignature(bytes: Uint8Array, ext: string): string | null {
  // Windows PE / DOS executable (MZ) — only block on non-text or if PE header present
  if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) {
    return "Windows executable (MZ) binary content";
  }
  // Linux ELF executable (\x7fELF)
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x7f &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x4c &&
    bytes[3] === 0x46
  ) {
    return "ELF executable binary content";
  }
  // macOS Mach-O binary
  if (
    bytes.length >= 4 &&
    ((bytes[0] === 0xfe && bytes[1] === 0xed && bytes[2] === 0xfa && (bytes[3] === 0xce || bytes[3] === 0xcf)) ||
      ((bytes[0] === 0xce || bytes[0] === 0xcf) && bytes[1] === 0xfa && bytes[2] === 0xed && bytes[3] === 0xfe))
  ) {
    return "Mach-O executable binary content";
  }
  // ZIP / JAR / APK archive (PK\x03\x04)
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  ) {
    return "compressed archive / executable package content";
  }
  // Shell script shebang (#!)
  if (bytes.length >= 2 && bytes[0] === 0x23 && bytes[1] === 0x21) {
    return "executable script (#!) content";
  }
  // Active HTML/SVG/JS payload disguised as a clinical document
  if (TEXT_EXTENSIONS.has(ext) || ext === ".pdf") {
    const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes).trimStart().toLowerCase();
    if (
      head.startsWith("<!doctype html") ||
      head.startsWith("<html") ||
      head.startsWith("<script") ||
      head.startsWith("<svg") ||
      head.startsWith("<iframe") ||
      (head.startsWith("<?xml") && head.includes("<svg"))
    ) {
      return "active HTML/SVG/script markup";
    }
  }
  return null;
}

export async function validateClinicalFileBytes(file: File): Promise<FileValidationResult> {
  const basic = validateClinicalFile(file);
  if (!basic.valid) return basic;

  try {
    const slice = await file.slice(0, 128).arrayBuffer();
    const head = new Uint8Array(slice);
    const ext = extractExtension(file.name);
    const threat = hasExecutableSignature(head, ext);
    if (threat) {
      return {
        valid: false,
        error: `Rejected "${file.name}": detected ${threat}. Only genuine clinical documents (≤ 1 MiB) may be uploaded.`,
      };
    }
  } catch {
    return {
      valid: false,
      error: "Unable to read the selected file. Please choose another clinical document.",
    };
  }

  return { valid: true };
}
