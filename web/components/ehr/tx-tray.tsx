"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock, ExternalLink, RefreshCw, XCircle } from "lucide-react";
import { useEhr } from "@/components/providers/ehr-provider";
import { Badge, Button } from "@/components/ui";
import { chainClient, explorerTxUrl, shortAddress } from "@/lib/ehr/wallet-encryption";
import { cn } from "@/lib/utils";

export function TransactionTray() {
  const { transactions, provider, isDemo, updateTxStatus, clearTransactions } = useEhr();
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (transactions.length === 0) return null;

  const pendingCount = transactions.filter(
    (t) => t.status === "submitted" || t.status === "mined",
  ).length;

  async function recheckReceipts() {
    if (isDemo || !provider) return;
    setChecking(true);
    try {
      const client = chainClient(provider);
      for (const tx of transactions) {
        if (tx.status !== "submitted") continue;
        try {
          const receipt = await client.getTransactionReceipt({ hash: tx.hash });
          updateTxStatus(tx.hash, receipt.status === "success" ? "mined" : "failed");
        } catch {
          // Receipt not yet available
        }
      }
    } finally {
      setChecking(false);
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Recent transactions"
        className={cn(
          "inline-flex h-9 items-center gap-1.5 rounded-lg border border-border/80 bg-background px-2.5 text-xs font-medium text-foreground shadow-card transition-colors hover:border-primary/30 hover:bg-primary/5",
        )}
      >
        {pendingCount > 0 ? (
          <Clock className="h-3.5 w-3.5 text-warning" />
        ) : (
          <CheckCircle2 className="h-3.5 w-3.5 text-success" />
        )}
        <span className="hidden sm:inline">
          {pendingCount > 0 ? `${pendingCount} syncing` : `${transactions.length} tx`}
        </span>
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-80 rounded-xl border border-border bg-card p-3 shadow-dropdown">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <p className="text-xs font-semibold">Recent Transactions</p>
            <div className="flex items-center gap-1">
              {!isDemo && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={checking}
                  onClick={() => void recheckReceipts()}
                  className="h-7 px-2 text-2xs"
                >
                  <RefreshCw className={`h-3 w-3 ${checking ? "animate-spin" : ""}`} />
                  Check again
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={clearTransactions}
                className="h-7 px-2 text-2xs text-muted-foreground"
              >
                Clear
              </Button>
            </div>
          </div>

          <div className="mt-2 max-h-72 space-y-2 overflow-y-auto">
            {transactions.map((tx) => (
              <div
                key={tx.hash}
                className="flex items-start justify-between gap-2 rounded-lg border border-border bg-muted/30 p-2.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-foreground">{tx.label}</p>
                  <a
                    href={explorerTxUrl(tx.hash)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-0.5 inline-flex items-center gap-1 font-mono text-2xs text-primary hover:underline"
                  >
                    {shortAddress(tx.hash, 6)}
                    <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                </div>
                <Badge
                  variant={
                    tx.status === "synced"
                      ? "success"
                      : tx.status === "failed"
                        ? "destructive"
                        : tx.status === "mined"
                          ? "info"
                          : "warning"
                  }
                  className="shrink-0 text-2xs"
                >
                  {tx.status === "submitted" && "Pending"}
                  {tx.status === "mined" && "Mined · Syncing"}
                  {tx.status === "synced" && "Synced"}
                  {tx.status === "failed" && (
                    <span className="inline-flex items-center gap-0.5">
                      <XCircle className="h-3 w-3" /> Failed
                    </span>
                  )}
                </Badge>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
