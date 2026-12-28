"use client";

import { ReactNode, useEffect, useRef } from "react";

import { Icons } from "@/components/ui/icons";

/** A list that opens above the message field, with or without a search. Escape closes only this. */
export function PickerPanel({
  label,
  placeholder,
  search,
  onSearch,
  onClose,
  note,
  children,
}: {
  label: string;
  placeholder?: string;
  search?: string;
  /** Without it there's no search field. */
  onSearch?: (search: string) => void;
  onClose: () => void;
  note?: string;
  children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!field.current) panel.current?.focus();
    else if (!window.matchMedia("(pointer: coarse)").matches) field.current.focus();
  }, []);

  return (
    <section
      ref={panel}
      tabIndex={-1}
      aria-label={label}
      data-own-escape
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
      className="flex h-[min(18rem,36dvh)] flex-none flex-col gap-2 rounded-2xl border bg-popover p-3 text-popover-foreground outline-none"
    >
      <div className="flex flex-none items-center gap-3">
        {onSearch ? (
          <input
            ref={field}
            type="search"
            value={search}
            aria-label={placeholder}
            placeholder={placeholder}
            onChange={(event) => onSearch(event.target.value)}
            className="h-9 min-w-0 flex-1 rounded-full border border-input bg-background px-3.5 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring sm:text-sm [&::-webkit-search-cancel-button]:grayscale"
          />
        ) : (
          <h3 className="flex-1 px-2 font-semibold">{label}</h3>
        )}
        {note && <span className="flex-none text-xs text-muted-foreground">{note}</span>}
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="flex h-9 w-9 flex-none items-center justify-center rounded-full outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icons.X className="h-4 w-4" />
        </button>
      </div>
      <div className="-mr-2 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-2 [scrollbar-color:hsl(var(--border))_transparent] [scrollbar-width:thin]">
        {children}
      </div>
    </section>
  );
}
