"use client";

import * as SheetPrimitive from "@radix-ui/react-dialog";
import { ReactNode, useRef } from "react";

import { SheetOverlay, SheetPortal } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

/** Slides in from the right on wide screens and covers the page on small ones. */
export function SidePanel({
  open,
  onOpenChange,
  title,
  description,
  isFilled = false,
  actions,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  /**
   * Wider, and with a small title. The content gets the rest of the height and does its own
   * scrolling.
   */
  isFilled?: boolean;
  /** Buttons beside Close. */
  actions?: ReactNode;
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
          onEscapeKeyDown={(event) => {
            // Something inside is open that Escape closes first
            const { target } = event;
            if (target instanceof Element && target.closest("[data-own-escape]")) {
              event.preventDefault();
            }
          }}
          className={cn(
            "fixed inset-y-0 right-0 z-50 flex w-full flex-col overflow-y-auto overscroll-contain bg-background text-foreground outline-none duration-500 ease-out data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right motion-reduce:duration-0 lg:w-[min(640px,52vw)] lg:border-l",
            isFilled &&
              "h-dvh overflow-hidden sm:w-[min(480px,100vw)] sm:border-l lg:w-[min(920px,76vw)]"
          )}
        >
          <div className="sticky top-0 z-10 flex flex-none items-center justify-end gap-3 bg-background px-4 py-3">
            {isFilled && (
              <SheetPrimitive.Title className="min-w-0 flex-1 truncate text-xl font-bold leading-tight tracking-tight">
                {title}
              </SheetPrimitive.Title>
            )}
            {actions}
            <SheetPrimitive.Close className="min-h-10 rounded-full border px-4 font-mono text-[0.8rem] hover:border-foreground">
              Close
            </SheetPrimitive.Close>
          </div>
          {isFilled ? (
            <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4">{children}</div>
          ) : (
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
          )}
        </SheetPrimitive.Content>
      </SheetPortal>
    </SheetPrimitive.Root>
  );
}
