"use client";

import { RefObject, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SAND_COLORS, SAND_FRAMES, SandLook } from "@/lib/sand-look";
import { cn } from "@/lib/utils";

const FRAME_NAMES = { black: "Black", white: "White", oak: "Oak" };

/** Opens beside the picture on wide screens and under its button on others, so changes show. */
export function LookPicker({
  look,
  onChange,
  isShared,
  pictureRef,
}: {
  look: SandLook;
  onChange: (look: SandLook) => void;
  isShared: boolean;
  pictureRef: RefObject<HTMLElement | null>;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [isBeside, setIsBeside] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const anchorRef = useRef<HTMLElement | null>(null);
  const isCustom = !SAND_COLORS.some(({ color }) => color === look.color);

  const changeOpen = (opens: boolean) => {
    if (opens) {
      const isWide = window.matchMedia("(min-width: 1024px)").matches;
      anchorRef.current = isWide ? pictureRef.current : buttonRef.current;
      setIsBeside(isWide);
    }
    setIsOpen(opens);
  };

  return (
    <Popover open={isOpen} onOpenChange={changeOpen}>
      <PopoverAnchor virtualRef={anchorRef as RefObject<HTMLElement>} />
      <PopoverTrigger asChild>
        <Button
          ref={buttonRef}
          variant="outline"
          size="sm"
          aria-label="Change colours"
          title="Change colours"
          className="gap-2 bg-background lg:max-xl:px-3"
        >
          <span aria-hidden className="h-3 w-3 rounded-full" style={{ background: look.color }} />
          <span className="lg:max-xl:hidden">Colours</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side={isBeside ? "right" : "bottom"}
        align={isBeside ? "start" : "center"}
        collisionPadding={8}
        className="w-72 space-y-4 rounded-2xl text-sm"
      >
        <div role="group" aria-label="Sand colour">
          <p className="mb-2 font-semibold">Your sand</p>
          <div className="grid grid-cols-5 gap-2">
            {SAND_COLORS.map(({ name, color }) => (
              <button
                key={color}
                type="button"
                aria-label={name}
                title={name}
                aria-pressed={look.color === color}
                onClick={() => onChange({ ...look, color })}
                className={cn(
                  "aspect-square rounded-full outline-none ring-offset-2 ring-offset-popover transition-shadow focus-visible:ring-2 focus-visible:ring-ring",
                  look.color === color && "ring-2 ring-foreground"
                )}
                style={{ background: color }}
              />
            ))}
          </div>
          <label className="mt-3 flex cursor-pointer items-center justify-between gap-3">
            Or any colour you like
            <input
              type="color"
              value={look.color}
              onChange={(e) => onChange({ ...look, color: e.target.value })}
              className={cn(
                "h-8 w-14 cursor-pointer rounded border bg-transparent p-0.5",
                isCustom && "ring-2 ring-foreground"
              )}
            />
          </label>
        </div>
        <div role="group" aria-label="Frame colour">
          <p className="mb-2 font-semibold">Your frame</p>
          <div className="grid grid-cols-3 gap-2">
            {SAND_FRAMES.map((frame) => (
              <button
                key={frame}
                type="button"
                data-frame={frame}
                aria-pressed={look.frame === frame}
                onClick={() => onChange({ ...look, frame })}
                className={cn(
                  "min-h-9 rounded-full border border-[--frame-edge] bg-[--frame] font-medium text-[--frame-text] outline-none ring-offset-2 ring-offset-popover focus-visible:ring-2 focus-visible:ring-ring",
                  look.frame === frame && "ring-2 ring-foreground"
                )}
              >
                {FRAME_NAMES[frame]}
              </button>
            ))}
          </div>
        </div>
        {isShared && (
          <p className="text-xs text-muted-foreground">Your team sees these colours too.</p>
        )}
      </PopoverContent>
    </Popover>
  );
}
