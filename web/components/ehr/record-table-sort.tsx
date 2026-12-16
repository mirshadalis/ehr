"use client";

import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import type { OwnerRecord } from "@/lib/ehr/owner-records";
import { cn } from "@/lib/utils";

export type RecordSortField = "category" | "date" | "status";
export type SortDirection = "asc" | "desc";

export interface RecordSortState {
  field: RecordSortField;
  direction: SortDirection;
}

export function nextRecordSort(
  current: RecordSortState,
  field: RecordSortField,
): RecordSortState {
  if (current.field === field) {
    return { field, direction: current.direction === "asc" ? "desc" : "asc" };
  }
  // Natural default direction per column: A→Z for category, newest first for date, Confirmed first for status
  return { field, direction: field === "category" ? "asc" : "desc" };
}

function statusRank(record: OwnerRecord, submittedIds?: Record<string, string>): number {
  if (record.confirmed) return 2;
  if (submittedIds && submittedIds[record.id]) return 1;
  return 0;
}

export function sortOwnerRecords(
  records: OwnerRecord[],
  sort: RecordSortState,
  submittedIds?: Record<string, string>,
): OwnerRecord[] {
  const dir = sort.direction === "asc" ? 1 : -1;
  return [...records].sort((a, b) => {
    let cmp = 0;
    if (sort.field === "category") {
      cmp = a.category.localeCompare(b.category, undefined, { sensitivity: "base" });
      if (cmp === 0) cmp = a.id.localeCompare(b.id);
    } else if (sort.field === "date") {
      cmp = Date.parse(a.createdAt) - Date.parse(b.createdAt);
      if (cmp === 0) cmp = a.category.localeCompare(b.category);
    } else {
      cmp = statusRank(a, submittedIds) - statusRank(b, submittedIds);
      if (cmp === 0) cmp = Date.parse(b.createdAt) - Date.parse(a.createdAt);
    }
    return cmp * dir;
  });
}

interface SortableThProps {
  label: string;
  field: RecordSortField;
  sort: RecordSortState;
  onSort: (field: RecordSortField) => void;
  align?: "left" | "right";
  className?: string;
}

export function SortableTh({
  label,
  field,
  sort,
  onSort,
  align = "left",
  className,
}: SortableThProps) {
  const active = sort.field === field;
  const ariaSort = active ? (sort.direction === "asc" ? "ascending" : "descending") : "none";

  return (
    <th aria-sort={ariaSort} className={cn("px-3 py-2.5", align === "right" && "text-right", className)}>
      <button
        type="button"
        onClick={() => onSort(field)}
        className={cn(
          "group inline-flex cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-left font-semibold transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
          active ? "text-primary" : "text-muted-foreground",
          align === "right" && "ml-auto flex-row-reverse",
        )}
        title={`Sort by ${label} (${active ? (sort.direction === "asc" ? "ascending" : "descending") : "click to sort"})`}
      >
        <span>{label}</span>
        {active ? (
          sort.direction === "asc" ? (
            <ArrowUp className="h-3.5 w-3.5 shrink-0 text-primary" />
          ) : (
            <ArrowDown className="h-3.5 w-3.5 shrink-0 text-primary" />
          )
        ) : (
          <ArrowUpDown className="h-3.5 w-3.5 shrink-0 opacity-45 transition-opacity group-hover:opacity-100" />
        )}
      </button>
    </th>
  );
}
