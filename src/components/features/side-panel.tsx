"use client";

import * as SheetPrimitive from "@radix-ui/react-dialog";
import { ReactNode, useRef } from "react";

import { SheetOverlay, SheetPortal } from "@/components/ui/sheet";

/** Slides in from the right on wide screens and covers the page on small ones. */
export function SidePanel({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  // Radix only gives focus back to its own trigger buttons
  const opener = useRef<Element | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current) opener.current = document.activeElement;
  wasOpen.current = open;

  return (
    <SheetPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <SheetPortal>
        <SheetOverlay className="bg-black/40" />
        <SheetPrimitive.Content
          {...(!description && { "aria-describedby": undefined })}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (opener.current instanceof HTMLElement) opener.current.focus();
          }}
          className="fixed inset-y-0 right-0 z-50 flex w-full flex-col overflow-y-auto overscroll-contain bg-background text-foreground outline-none duration-500 ease-out data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right motion-reduce:duration-0 lg:w-[min(640px,52vw)] lg:border-l"
        >
          <div className="sticky top-0 z-10 flex justify-end bg-background px-4 py-3">
            <SheetPrimitive.Close className="min-h-10 rounded-full border px-4 font-mono text-[0.8rem] hover:border-foreground">
              Close
            </SheetPrimitive.Close>
          </div>
          <div className="space-y-6 px-6 pb-12 sm:px-12">
            <div>
              <SheetPrimitive.Title className="text-4xl font-bold leading-none tracking-tight sm:text-5xl">
                {title}
              </SheetPrimitive.Title>
              {description && (
                <SheetPrimitive.Description className="mt-3 max-w-[34em] text-lg font-medium leading-snug">
                  {description}
                </SheetPrimitive.Description>
              )}
            </div>
            {children}
          </div>
        </SheetPrimitive.Content>
      </SheetPortal>
    </SheetPrimitive.Root>
  );
}
