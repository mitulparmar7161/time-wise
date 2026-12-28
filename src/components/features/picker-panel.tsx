"use client";

import { ReactNode, useEffect, useRef } from "react";

/** The search field and results that open above the message field. Escape closes only this. */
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
  placeholder: string;
  search: string;
  onSearch: (search: string) => void;
  onClose: () => void;
  note?: string;
  children: ReactNode;
}) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!window.matchMedia("(pointer: coarse)").matches) field.current?.focus();
  }, []);

  return (
    <section
      aria-label={label}
      data-own-escape
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
      className="flex h-[min(18rem,45dvh)] flex-none flex-col gap-2 rounded-2xl border bg-popover p-3 text-popover-foreground"
    >
      <div className="flex flex-none items-center gap-3">
        <input
          ref={field}
          type="search"
          value={search}
          aria-label={placeholder}
          placeholder={placeholder}
          onChange={(event) => onSearch(event.target.value)}
          className="h-9 min-w-0 flex-1 rounded-full border border-input bg-background px-3.5 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring sm:text-sm [&::-webkit-search-cancel-button]:grayscale"
        />
        {note && <span className="flex-none text-xs text-muted-foreground">{note}</span>}
      </div>
      <div className="-mr-2 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-2 [scrollbar-color:hsl(var(--border))_transparent] [scrollbar-width:thin]">
        {children}
      </div>
    </section>
  );
}
