"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  RotateCcw,
  ShieldCheck,
  Table as TableIcon,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";
import { AddressChip, TxLink } from "@/components/ehr/tx-badge";
import { Badge, Button } from "@/components/ui";
import { formatFileSize } from "@/lib/ehr/file-validation";
import {
  SAFE_INLINE_MIME_TYPES,
  extensionForMime,
  triggerBlobDownload,
  type DecryptedPreview,
} from "@/lib/ehr/preview-detect";
import { cn } from "@/lib/utils";

interface DocumentPreviewModalProps {
  preview: DecryptedPreview | null;
  onClose: () => void;
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  for (const line of lines.slice(0, 200)) {
    const cells: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === "," && !inQuotes) {
        cells.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    rows.push(cells);
  }
  return rows;
}

function DocumentKindIcon({ kind }: { kind: DecryptedPreview["kind"] }) {
  switch (kind) {
    case "image":
      return <FileImage className="h-5 w-5" />;
    case "csv":
      return <FileSpreadsheet className="h-5 w-5" />;
    case "json":
      return <FileCode2 className="h-5 w-5" />;
    default:
      return <FileText className="h-5 w-5" />;
  }
}

export function DocumentPreviewModal({ preview, onClose }: DocumentPreviewModalProps) {
  const [zoom, setZoom] = useState(100);
  const [copied, setCopied] = useState(false);
  const [csvViewMode, setCsvViewMode] = useState<"table" | "raw">("table");
  const [prevPreviewId, setPrevPreviewId] = useState<string | null>(null);

  // Reset per-document controls cleanly when switching documents without useEffect setState
  if (preview && preview.id !== prevPreviewId) {
    setPrevPreviewId(preview.id);
    setZoom(100);
    setCopied(false);
    setCsvViewMode("table");
  }

  useEffect(() => {
    if (!preview) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [preview, onClose]);

  const csvRows = useMemo(() => {
    if (!preview || preview.kind !== "csv" || !preview.textPreview) return [];
    return parseCsvRows(preview.textPreview);
  }, [preview]);

  async function handleCopyText() {
    if (!preview?.textPreview) return;
    try {
      await navigator.clipboard.writeText(preview.textPreview);
      setCopied(true);
      toast.success("Copied decrypted document text");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Unable to copy to clipboard");
    }
  }

  function handleDownloadCurrent() {
    if (!preview) return;
    const fallbackExt = extensionForMime(preview.mimeType, preview.kind);
    const fileName = preview.fileName ?? `${preview.category}-${preview.id.slice(0, 8)}${fallbackExt}`;
    triggerBlobDownload(preview.bytes, fileName, preview.mimeType);
    toast.success(`Downloaded ${fileName}`);
  }

  function handleOpenNewTab() {
    if (!preview) return;
    if (!SAFE_INLINE_MIME_TYPES.has(preview.mimeType.toLowerCase())) {
      handleDownloadCurrent();
      return;
    }
    if (preview.objectUrl) {
      window.open(preview.objectUrl, "_blank", "noopener,noreferrer");
      return;
    }
    const copy = new Uint8Array(preview.bytes.byteLength);
    copy.set(preview.bytes);
    const url = URL.createObjectURL(new Blob([copy.buffer], { type: preview.mimeType }));
    window.open(url, "_blank", "noopener,noreferrer");
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  return (
    <AnimatePresence>
      {preview && (
        <motion.div
          key="doc-preview-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label={`Document preview: ${preview.fileName ?? preview.category}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#06081F]/70 p-3 backdrop-blur-[2px] sm:p-6"
        >
          <motion.div
            key={preview.id}
            initial={{ opacity: 0, scale: 0.97, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-modal"
          >
            {/* Header Bar */}
            <div className="flex flex-col gap-3 border-b border-border bg-muted/25 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <DocumentKindIcon kind={preview.kind} />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="secondary">{preview.category}</Badge>
                    <Badge variant="success" className="gap-1">
                      <ShieldCheck className="h-3 w-3" />
                      Verified Digest
                    </Badge>
                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
                      {formatFileSize(preview.bytes.byteLength)} · {preview.mimeType}
                    </span>
                  </div>
                  <h2 className="mt-1.5 truncate text-base font-bold text-foreground">
                    {preview.fileName ?? `${preview.category} (${preview.id.slice(0, 8)})`}
                  </h2>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <span>Anchor tx:</span>
                      <TxLink hash={preview.transactionHash} />
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span>Author:</span>
                      <AddressChip address={preview.author} />
                    </span>
                  </div>
                </div>
              </div>

              <Button
                variant="outline"
                size="icon-sm"
                onClick={onClose}
                aria-label="Close document preview"
                className="shrink-0 self-end sm:self-start"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            {/* Action Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-5 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {preview.kind === "image" && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label="Zoom out"
                      disabled={zoom <= 50}
                      onClick={() => setZoom((z) => Math.max(50, z - 25))}
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </Button>
                    <span className="min-w-[3.2rem] text-center font-mono text-xs font-semibold text-foreground">
                      {zoom}%
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label="Zoom in"
                      disabled={zoom >= 250}
                      onClick={() => setZoom((z) => Math.min(250, z + 25))}
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </Button>
                    {zoom !== 100 && (
                      <Button size="sm" variant="ghost" onClick={() => setZoom(100)}>
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reset
                      </Button>
                    )}
                  </>
                )}

                {preview.kind === "csv" && (
                  <div className="inline-flex rounded-md border border-border bg-muted/40 p-0.5">
                    <button
                      type="button"
                      onClick={() => setCsvViewMode("table")}
                      className={cn(
                        "inline-flex items-center gap-1 rounded px-2 py-1 text-2xs font-semibold transition-colors",
                        csvViewMode === "table"
                          ? "bg-primary text-white"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <TableIcon className="h-3 w-3" />
                      Table
                    </button>
                    <button
                      type="button"
                      onClick={() => setCsvViewMode("raw")}
                      className={cn(
                        "inline-flex items-center gap-1 rounded px-2 py-1 text-2xs font-semibold transition-colors",
                        csvViewMode === "raw"
                          ? "bg-primary text-white"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Code2 className="h-3 w-3" />
                      Raw CSV
                    </button>
                  </div>
                )}

                {preview.textPreview && (
                  <Button size="sm" variant="outline" onClick={() => void handleCopyText()}>
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-success" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copied ? "Copied" : "Copy Text"}
                  </Button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(preview.kind === "pdf" || preview.kind === "image") && (
                  <Button size="sm" variant="outline" onClick={handleOpenNewTab}>
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open in New Tab
                  </Button>
                )}
                <Button size="sm" onClick={handleDownloadCurrent}>
                  <Download className="h-3.5 w-3.5" />
                  Download
                </Button>
              </div>
            </div>

            {/* Document Content Area */}
            <div className="min-h-[300px] flex-1 overflow-auto bg-muted/20 p-5">
              {preview.kind === "image" && preview.objectUrl && (
                <div
                  className={cn(
                    "flex min-h-[340px] max-h-[68vh] overflow-auto rounded-lg border border-border bg-card p-4",
                    zoom <= 100 ? "items-center justify-center" : "items-start justify-start",
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={preview.objectUrl}
                    alt={`Decrypted ${preview.category} document`}
                    style={
                      zoom === 100
                        ? undefined
                        : { width: `${zoom}%`, maxWidth: "none" }
                    }
                    className={cn(
                      "rounded-md object-contain transition-[width] duration-150",
                      zoom === 100 ? "max-h-[62vh] max-w-full" : "h-auto shrink-0",
                    )}
                  />
                </div>
              )}

              {preview.kind === "pdf" && preview.objectUrl && (
                <div className="space-y-3">
                  <object
                    data={`${preview.objectUrl}#view=FitH`}
                    type="application/pdf"
                    aria-label={`Decrypted PDF preview: ${preview.fileName ?? preview.category}`}
                    className="h-[64vh] w-full rounded-lg border border-border bg-card"
                  >
                    <iframe
                      src={`${preview.objectUrl}#view=FitH`}
                      title={`Decrypted PDF preview: ${preview.fileName ?? preview.category}`}
                      className="h-[64vh] w-full rounded-lg border border-border bg-card"
                    />
                  </object>
                  <p className="text-center text-2xs text-muted-foreground">
                    If your browser blocks inline PDF viewing, use{" "}
                    <button
                      type="button"
                      onClick={handleOpenNewTab}
                      className="font-semibold text-primary hover:underline"
                    >
                      Open in New Tab
                    </button>{" "}
                    or{" "}
                    <button
                      type="button"
                      onClick={handleDownloadCurrent}
                      className="font-semibold text-primary hover:underline"
                    >
                      Download
                    </button>
                    .
                  </p>
                </div>
              )}

              {preview.kind === "csv" && csvViewMode === "table" && csvRows.length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-border bg-card">
                  <table className="data-table w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border bg-muted/40">
                        {csvRows[0].map((header, idx) => (
                          <th key={idx} className="whitespace-nowrap px-3 py-2 font-semibold">
                            {header || `Column ${idx + 1}`}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {csvRows.slice(1).map((row, rowIdx) => (
                        <tr key={rowIdx} className="border-b border-border last:border-b-0">
                          {row.map((cell, cellIdx) => (
                            <td key={cellIdx} className="whitespace-nowrap px-3 py-2 font-mono">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {(preview.kind === "text" ||
                preview.kind === "json" ||
                (preview.kind === "csv" && (csvViewMode === "raw" || csvRows.length === 0))) && (
                <div className="rounded-lg border border-border bg-card p-5 shadow-card">
                  <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-foreground">
                    {preview.textPreview}
                  </pre>
                </div>
              )}

              {preview.kind === "binary" && (
                <div className="flex flex-col items-center justify-center rounded-lg border border-border bg-card px-6 py-14 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <FileText className="h-6 w-6" />
                  </span>
                  <h3 className="mt-3 text-sm font-semibold text-foreground">
                    {preview.mimeType === "application/dicom"
                      ? "DICOM Medical Imaging File (.dcm)"
                      : "Encrypted Clinical Binary Payload"}
                  </h3>
                  <p className="mt-1 max-w-md text-xs text-muted-foreground">
                    Decrypted and verified in memory ({formatFileSize(preview.bytes.byteLength)}).
                    Download the file to open it in a dedicated viewer.
                  </p>
                  <Button className="mt-4" onClick={handleDownloadCurrent}>
                    <Download className="h-4 w-4" />
                    Download Decrypted File
                  </Button>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
