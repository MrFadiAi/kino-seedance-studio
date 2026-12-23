"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import {
  Check,
  ChevronDown,
  Clapperboard,
  Search,
  Sparkles,
  Star,
  Zap,
} from "lucide-react";
import { useStudio } from "@/lib/store";
import { cn, estimateClipPrice, modelModeBadge, shortModelName } from "@/lib/utils";

/** One live entry of the /api/atlas/models catalog. */
export interface CatalogModel {
  id: string;
  displayName?: string;
  group?: string;
  description?: string;
  price?: string;
}

interface ModelPickerProps {
  /** settings.videoModel — "auto" | "muapi" | an exact Atlas model id. */
  value: string;
  /** Live catalog (null while loading / unavailable). */
  catalog: CatalogModel[] | null;
  /** Effective clip duration in seconds, for per-second price estimates. */
  duration: number;
  /** Resolved label shown for "auto" (later phase); default plain "Auto". */
  autoLabel?: string;
  onSelect: (value: string) => void;
}

interface PickerRow {
  key: string;
  kind: "special" | "model";
  value: string;
  label: string;
  model?: CatalogModel;
  /** First entry of a group — the family's newest (catalog is pre-ranked). */
  starred?: boolean;
}

type ListItem =
  | { type: "header"; key: string; label: string }
  | { type: "row"; row: PickerRow; index: number };

/** Mode words so "image" / "text" / "reference" queries hit the right routes. */
const MODE_SEARCH_WORDS: Record<string, string> = {
  "image-to-video": "image i2v",
  "text-to-video": "text t2v",
  "reference-to-video": "reference ref r2v",
  "video-extend": "extend ext",
};

function searchHaystack(m: CatalogModel): string {
  const mode = m.id.split("/").pop()?.toLowerCase() ?? "";
  return `${m.displayName ?? ""} ${m.id} ${m.group ?? ""} ${MODE_SEARCH_WORDS[mode] ?? ""}`.toLowerCase();
}

/**
 * Searchable video-engine picker replacing the native 319-option select.
 * Combobox pattern: the search input owns focus and drives an
 * aria-activedescendant listbox of pinned specials, recents and the
 * grouped, pre-ranked live catalog.
 */
export function ModelPicker({
  value,
  catalog,
  duration,
  autoLabel,
  onSelect,
}: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const recentIds = useStudio((s) => s.settings.recentVideoModels);

  const catalogMap = useMemo(() => {
    const map = new Map<string, CatalogModel>();
    for (const m of catalog ?? []) map.set(m.id, m);
    return map;
  }, [catalog]);

  // Grouped catalog sections, preserving the pre-ranked (newest-first) order.
  const groups = useMemo(() => {
    if (!catalog?.length) return [];
    const map = new Map<string, CatalogModel[]>();
    for (const m of catalog) {
      const label = m.group ?? "Atlas Cloud";
      const arr = map.get(label) ?? [];
      arr.push(m);
      map.set(label, arr);
    }
    return Array.from(map.entries());
  }, [catalog]);

  // Last picks, pruned to ids still present in the catalog.
  const recents = useMemo(() => {
    const out: CatalogModel[] = [];
    for (const id of recentIds ?? []) {
      const m = catalogMap.get(id);
      if (m) out.push(m);
      if (out.length >= 3) break;
    }
    return out;
  }, [recentIds, catalogMap]);

  const q = query.trim().toLowerCase();
  const filteredGroups = useMemo(() => {
    if (!q) return groups;
    return groups
      .map(
        ([label, models]) =>
          [label, models.filter((m) => searchHaystack(m).includes(q))] as const,
      )
      .filter(([, models]) => models.length > 0);
  }, [groups, q]);

  // Render list: section headers interleaved with rows that carry their
  // flat option index (rows[i] is option i — keyboard nav stays aligned).
  const listItems = useMemo<ListItem[]>(() => {
    const items: ListItem[] = [{ type: "header", key: "h:pinned", label: "Pinned" }];
    let index = 0;
    const push = (row: PickerRow) => items.push({ type: "row", row, index: index++ });
    push({ key: "pinned:auto", kind: "special", value: "auto", label: autoLabel ?? "Auto" });
    push({ key: "pinned:muapi", kind: "special", value: "muapi", label: "Seedance 2.5 · MuAPI" });
    if (!q && recents.length) {
      items.push({ type: "header", key: "h:recent", label: "Recent" });
      for (const m of recents) {
        push({
          key: `recent:${m.id}`,
          kind: "model",
          value: m.id,
          model: m,
          label: m.displayName ?? shortModelName(m.id),
        });
      }
    }
    for (const [group, models] of filteredGroups) {
      items.push({ type: "header", key: `h:${group}`, label: group });
      models.forEach((m, i) => {
        push({
          key: `group:${m.id}`,
          kind: "model",
          value: m.id,
          model: m,
          label: m.displayName ?? shortModelName(m.id),
          starred: i === 0,
        });
      });
    }
    return items;
  }, [autoLabel, q, recents, filteredGroups]);

  const rows = useMemo(
    () => listItems.filter((it) => it.type === "row").map((it) => it.row),
    [listItems],
  );

  const openPopover = () => {
    setQuery("");
    const idx = rows.findIndex((r) => r.value === value);
    setActiveIndex(idx >= 0 ? idx : 0);
    setOpen(true);
  };

  const closePopover = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };

  const selectRow = (v: string) => {
    onSelect(v);
    closePopover(true);
  };

  // Anchor the active row: the current selection while browsing, the first
  // match while searching. (Deliberately not keyed on activeIndex — arrow
  // navigation must not re-anchor.)
  useEffect(() => {
    if (!open) return;
    if (q) {
      const firstModel = rows.findIndex((r) => r.kind === "model");
      setActiveIndex(firstModel >= 0 ? firstModel : 0);
      return;
    }
    const idx = rows.findIndex((r) => r.value === value);
    if (idx >= 0) setActiveIndex(idx);
    else if (activeIndex > rows.length - 1) setActiveIndex(Math.max(0, rows.length - 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, q, rows]);

  // Keep the active row visible inside the scrolling list.
  useEffect(() => {
    if (!open) return;
    document.getElementById(`kino-model-opt-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open, rows]);

  // Click-outside closes.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        closePopover(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (rows.length) setActiveIndex((i) => (i + 1) % rows.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (rows.length) setActiveIndex((i) => (i - 1 + rows.length) % rows.length);
    } else if (e.key === "Home") {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === "End") {
      e.preventDefault();
      if (rows.length) setActiveIndex(rows.length - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const row = rows[activeIndex];
      if (row) selectRow(row.value);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closePopover(true);
    } else if (e.key === "Tab") {
      // Let focus move on naturally; just dismiss.
      setOpen(false);
    }
  };

  // Clicks on headers/empty space keep the search focused instead of blurring.
  const onPopoverMouseDown = (e: ReactMouseEvent) => {
    if (e.target !== inputRef.current) e.preventDefault();
  };

  const triggerLabel =
    value === "auto"
      ? (autoLabel ?? "Auto")
      : value === "muapi"
        ? "Seedance 2.5 · MuAPI"
        : (catalogMap.get(value)?.displayName ?? shortModelName(value));

  const renderRow = (row: PickerRow, index: number) => {
    const selected = row.value === value;
    const active = index === activeIndex;
    const rowProps = {
      id: `kino-model-opt-${index}`,
      role: "option" as const,
      "aria-selected": selected,
      onMouseEnter: () => setActiveIndex(index),
      onMouseDown: (e: ReactMouseEvent) => e.preventDefault(),
      onClick: () => selectRow(row.value),
    };
    if (row.kind === "special") {
      return (
        <div
          key={row.key}
          {...rowProps}
          className={cn(
            "flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-xs transition-colors",
            active ? "bg-ink-700 text-bone-100" : "text-bone-300",
          )}
        >
          <span className="flex size-4 shrink-0 items-center justify-center">
            {row.value === "auto" ? (
              <Sparkles className="size-3.5 text-safelight-400" aria-hidden />
            ) : (
              <Zap className="size-3.5 text-safelight-400" aria-hidden />
            )}
          </span>
          <span className="min-w-0 flex-1 truncate font-medium">{row.label}</span>
          {row.value === "muapi" && (
            <span className="shrink-0 rounded border border-safelight-600/40 bg-safelight-950/50 px-1 py-px font-mono text-[9px] uppercase tracking-[0.08em] text-safelight-300/90">
              fallback route
            </span>
          )}
        </div>
      );
    }
    const model = row.model;
    if (!model) return null;
    const price = estimateClipPrice(model.price, duration);
    const preview = model.id.toLowerCase().includes("preview");
    return (
      <div
        key={row.key}
        {...rowProps}
        title={model.description || model.displayName || model.id}
        className={cn(
          "flex cursor-pointer items-center gap-2 px-2.5 py-1.5 transition-colors",
          active && "bg-ink-700",
        )}
      >
        <span className="flex size-4 shrink-0 items-center justify-center">
          {selected ? (
            <Check className="size-3 text-safelight-400" aria-hidden />
          ) : row.starred ? (
            <Star
              className="size-3 fill-safelight-400/80 text-safelight-400"
              aria-hidden
            />
          ) : null}
        </span>
        <span
          className={cn(
            "min-w-0 flex-1 truncate",
            active ? "text-bone-100" : "text-bone-300",
          )}
        >
          {row.label}
        </span>
        {preview && (
          <span className="shrink-0 rounded border border-safelight-600/50 bg-safelight-950/60 px-1 py-px font-mono text-[9px] uppercase tracking-[0.08em] text-safelight-300">
            preview
          </span>
        )}
        <span className="shrink-0 rounded border border-ink-600 bg-ink-800 px-1 py-px font-mono text-[9px] tracking-[0.08em] text-bone-500">
          {modelModeBadge(model.id)}
        </span>
        {price && (
          <span className="w-20 shrink-0 text-right font-mono text-[10.5px] tabular-nums text-bone-500">
            {price}
          </span>
        )}
      </div>
    );
  };

  const noMatches = Boolean(q) && catalog !== null && rows.length === 2;

  return (
    <div ref={rootRef} className="relative min-w-[160px] flex-1">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => (open ? setOpen(false) : openPopover())}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={
          catalog?.length
            ? `Video engine — ${catalog.length} live Atlas models`
            : "Video generation model"
        }
        className={cn(
          "flex h-8 w-full items-center gap-1.5 rounded-lg border px-2 text-left transition-colors focus-visible:outline-none",
          open
            ? "border-safelight-600 bg-ink-850"
            : "border-ink-700 bg-ink-850 hover:border-ink-600 focus-visible:border-safelight-600",
        )}
      >
        <Clapperboard className="size-3.5 shrink-0 text-safelight-400" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-bone-100">
          {triggerLabel}
        </span>
        <ChevronDown
          className={cn(
            "size-3.5 shrink-0 text-bone-500 transition-transform duration-200",
            open && "rotate-180",
          )}
          aria-hidden
        />
      </button>

      {open && (
        <div
          onMouseDown={onPopoverMouseDown}
          className="absolute bottom-full left-0 z-50 mb-1.5 flex w-[380px] max-w-[calc(100vw-1.5rem)] animate-fade-up flex-col overflow-hidden rounded-lg border border-ink-600 bg-ink-850 shadow-[var(--shadow-overlay)]"
        >
          {/* Search input owns focus; the list follows via aria-activedescendant */}
          <div className="relative shrink-0 border-b border-ink-700 p-1.5">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-3 -translate-y-1/2 text-bone-600"
              aria-hidden
            />
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-controls="kino-model-listbox"
              aria-expanded
              aria-activedescendant={
                rows[activeIndex] ? `kino-model-opt-${activeIndex}` : undefined
              }
              aria-label="Search video models"
              autoFocus
              spellCheck={false}
              value={query}
              placeholder="Search models…"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              className="w-full rounded-md border border-ink-600 bg-ink-900 py-1.5 pl-7 pr-2 text-xs text-bone-100 transition-colors placeholder:text-bone-600 focus:border-safelight-600 focus:outline-none"
            />
          </div>

          <div
            ref={listRef}
            id="kino-model-listbox"
            role="listbox"
            aria-label="Video models"
            className="max-h-[min(60vh,calc(100dvh_-_20rem))] overflow-y-auto py-1"
          >
            {listItems.map((item) =>
              item.type === "header" ? (
                <div key={item.key} role="presentation" className="tc px-2.5 pb-1 pt-2">
                  {item.label}
                </div>
              ) : (
                renderRow(item.row, item.index)
              ),
            )}
            {catalog === null && (
              <div className="px-2.5 py-4 text-center text-xs text-bone-500">
                Loading live catalog…
              </div>
            )}
            {noMatches && (
              <div className="px-2.5 py-6 text-center text-xs text-bone-500">
                No models match “{query}”
              </div>
            )}
          </div>

          {/* Legend + keyboard hints */}
          <div className="tc flex shrink-0 items-center justify-between gap-2 border-t border-ink-700 px-2.5 py-1.5">
            <span className="flex items-center gap-1">
              <Star
                className="size-2.5 fill-safelight-400/80 text-safelight-400"
                aria-hidden
              />
              newest of family
            </span>
            <span>↑↓ move · ↵ select · esc close</span>
          </div>
        </div>
      )}
    </div>
  );
}
