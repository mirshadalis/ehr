"use client";

import { explorerAddressUrl, explorerTxUrl, shortAddress } from "@/lib/ehr/wallet-encryption";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { Copy, ExternalLink } from "lucide-react";
import { toast } from "sonner";

export function TxLink({
  hash,
  label,
  className,
}: {
  hash: string;
  label?: string;
  className?: string;
}) {
  return (
    <a
      href={explorerTxUrl(hash)}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "inline-flex items-center gap-1 rounded-md border border-border bg-muted/60 px-2 py-0.5 font-mono text-xs text-primary transition-colors hover:border-primary/40 hover:bg-primary/5",
        className,
      )}
    >
      <span>{label ?? shortAddress(hash, 6)}</span>
      <ExternalLink className="h-3 w-3 shrink-0" />
    </a>
  );
}

export function AddressChip({
  address,
  copyable = true,
  explorer = false,
  className,
}: {
  address: string;
  copyable?: boolean;
  explorer?: boolean;
  className?: string;
}) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      toast.success("Address copied");
    } catch {
      toast.error("Could not copy address");
    }
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border border-border bg-muted/60 px-2 py-0.5 font-mono text-xs text-foreground",
        className,
      )}
      title={address}
    >
      <span>{shortAddress(address, 5)}</span>
      {copyable && (
        <Tooltip content="Copy full address">
          <button
            type="button"
            onClick={() => void copy()}
            className="cursor-pointer rounded p-0.5 text-muted-foreground transition-all hover:scale-110 hover:text-foreground active:scale-95"
            aria-label={`Copy address ${address}`}
          >
            <Copy className="h-3 w-3" />
          </button>
        </Tooltip>
      )}
      {explorer && (
        <Tooltip content="View on BaseScan">
          <a
            href={explorerAddressUrl(address)}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded p-0.5 text-muted-foreground transition-all hover:scale-110 hover:text-primary"
            aria-label={`View ${address} on BaseScan`}
          >
            <ExternalLink className="h-3 w-3" />
          </a>
        </Tooltip>
      )}
    </span>
  );
}
