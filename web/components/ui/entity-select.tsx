"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { Avatar } from "./avatar";
import { Badge } from "./badge";
import { Field } from "./input";
import { cn } from "@/lib/utils";

export type EntityOption = {
  value: string;
  label: string;
  subtitle?: string;
  badge?: string;
  badgeVariant?: "default" | "secondary" | "success" | "destructive" | "warning" | "info" | "outline";
  avatarName?: string;
  keywords?: string;
};

interface EntitySelectProps {
  label?: string;
  hint?: string;
  error?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  options: EntityOption[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  clearable?: boolean;
  className?: string;
}

export function EntitySelect({
  label,
  hint,
  error,
  placeholder = "Select an option…",
  searchPlaceholder = "Search…",
  emptyText = "No matching options",
  options,
  value,
  onChange,
  disabled = false,
  clearable = false,
  className,
}: EntitySelectProps) {
  const controlId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const selected = useMemo(
    () => options.find((o) => o.value.toLowerCase() === value.toLowerCase()) ?? null,
    [options, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.subtitle?.toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q) ||
        o.badge?.toLowerCase().includes(q) ||
        o.keywords?.toLowerCase().includes(q),
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => searchRef.current?.focus(), 10);
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function handleSelect(nextValue: string) {
    onChange(nextValue);
    setOpen(false);
    setQuery("");
  }

  function onListKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((idx) => (filtered.length ? (idx + 1) % filtered.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((idx) =>
        filtered.length ? (idx - 1 + filtered.length) % filtered.length : 0,
      );
    } else if (e.key === "Enter" && filtered[activeIndex]) {
      e.preventDefault();
      handleSelect(filtered[activeIndex].value);
    }
  }

  return (
    <Field id={controlId} label={label} hint={hint} error={error} className={className}>
      <div ref={rootRef} className="relative">
        <button
          id={controlId}
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => {
            if (disabled) return;
            setActiveIndex(0);
            setOpen((prev) => !prev);
          }}
          className={cn(
            "flex min-h-[42px] w-full items-center justify-between gap-2 rounded-lg border border-input bg-card px-3 py-1.5 text-left text-sm shadow-card transition-all",
            "hover:border-primary/40 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
            "disabled:cursor-not-allowed disabled:opacity-50",
            open && "border-primary ring-2 ring-primary/20",
            error && "border-destructive",
          )}
        >
          {selected ? (
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              {selected.avatarName && (
                <Avatar name={selected.avatarName} size="sm" className="h-7 w-7 shrink-0 text-2xs" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{selected.label}</p>
                {selected.subtitle && (
                  <p className="truncate text-2xs text-muted-foreground">{selected.subtitle}</p>
                )}
              </div>
              {selected.badge && (
                <Badge
                  variant={selected.badgeVariant ?? "secondary"}
                  className="shrink-0 whitespace-nowrap text-2xs"
                >
                  {selected.badge}
                </Badge>
              )}
            </div>
          ) : (
            <span className="truncate text-muted-foreground">{placeholder}</span>
          )}

          <div className="flex shrink-0 items-center gap-1">
            {clearable && selected && !disabled && (
              <span
                role="button"
                tabIndex={-1}
                aria-label="Clear selection"
                onClick={(e) => {
                  e.stopPropagation();
                  onChange("");
                }}
                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </span>
            )}
            <ChevronDown
              className={cn(
                "h-4 w-4 text-muted-foreground transition-transform duration-150",
                open && "rotate-180 text-primary",
              )}
            />
          </div>
        </button>

        <AnimatePresence>
          {open && (
            <motion.div
              role="listbox"
              onKeyDown={onListKeyDown}
              initial={{ opacity: 0, y: -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className="absolute left-0 right-0 top-full z-50 mt-1.5 overflow-hidden rounded-xl border border-border bg-card/98 shadow-dropdown backdrop-blur-md"
            >
            <div className="flex items-center gap-2 border-b border-border bg-muted/30 px-3 py-2">
              <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                placeholder={searchPlaceholder}
                className="w-full bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="text-muted-foreground hover:text-foreground"
                  aria-label="Clear search"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="max-h-64 overflow-y-auto p-1.5">
              {filtered.length === 0 ? (
                <p className="px-3 py-6 text-center text-xs text-muted-foreground">{emptyText}</p>
              ) : (
                filtered.map((opt, idx) => {
                  const isSelected = opt.value.toLowerCase() === value.toLowerCase();
                  const isHighlighted = idx === activeIndex;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleSelect(opt.value)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors",
                        isSelected
                          ? "bg-primary/10 text-foreground"
                          : isHighlighted
                            ? "bg-muted/70 text-foreground"
                            : "text-foreground hover:bg-muted/60",
                      )}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        {opt.avatarName && (
                          <Avatar
                            name={opt.avatarName}
                            size="sm"
                            className="h-7 w-7 shrink-0 text-2xs"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{opt.label}</p>
                          {opt.subtitle && (
                            <p className="truncate text-2xs text-muted-foreground">
                              {opt.subtitle}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {opt.badge && (
                          <Badge
                            variant={opt.badgeVariant ?? "secondary"}
                            className="whitespace-nowrap text-2xs"
                          >
                            {opt.badge}
                          </Badge>
                        )}
                        {isSelected && (
                          <motion.span
                            initial={{ scale: 0.5, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{ type: "spring", stiffness: 500, damping: 25 }}
                          >
                            <Check className="h-4 w-4 text-primary" />
                          </motion.span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
        </AnimatePresence>
      </div>
    </Field>
  );
}
