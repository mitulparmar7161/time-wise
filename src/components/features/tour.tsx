"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface TourCard {
  /** The `data-tour` value of the part of the page this points at. */
  target: string;
  title: string;
  text: string;
}

const TEAM = {
  title: "Your team",
  text: "Your teammates' sand clocks stand behind yours. Click one, or a name in the list, to bring it to the front and see their time. Team board has the invite link and your other teams.",
};

/** For each step, the first card whose target is on the page is shown. Steps without one are left out. */
const STEPS: TourCard[][] = [
  [
    {
      target: "clock",
      title: "Your day, counting down",
      text: "The big clock shows how much of your workday is left, and when you'll be done. If you work longer, a second clock counts your overtime.",
    },
  ],
  [
    {
      target: "break",
      title: "Stepping away?",
      text: "Press Start break when you stop and End break when you're back. Your finish time moves with it.",
    },
    {
      target: "punches",
      title: "Breaks take care of themselves",
      text: "You're synced, so punching out starts a break and punching in ends it. There's nothing to press here.",
    },
  ],
  [
    {
      target: "picture",
      title: "Your sand clock",
      text: "The sand falls as you work. Drag it or click to turn it over: that's just for fun and never changes your time. The buttons below pick what the stand shows, and your colours.",
    },
  ],
  [
    {
      target: "day",
      title: "How your finish time adds up",
      text: "Today adds up your start, hours and breaks, with a pencil beside what you can change. Plan a break shows when you'd finish, and Activity lists your day so far.",
    },
  ],
  [
    {
      target: "timeline",
      title: "Look back or ahead",
      text: "Click or drag along this line to see any moment of your day, even later on. Back to now takes you back.",
    },
  ],
  [
    { target: "team", ...TEAM },
    { target: "team-board", ...TEAM },
    {
      target: "team-join",
      title: "Create or join a team",
      text: "Create a team and send the invite link, or join with the link a teammate sent you. Then their sand clocks stand behind yours.",
    },
  ],
  [
    {
      target: "chat",
      title: "Talk to your team",
      text: "Write to everyone in your team or to one person, react and reply, and play quick games together. The number shows how many messages you haven't read. Turn on notifications in there, so you don't miss any.",
    },
  ],
  [
    {
      target: "sync",
      title: "Connect your attendance",
      text: "Press this orange button and follow the three steps. After that, your punches fill in your day by themselves.",
    },
    {
      target: "synced",
      title: "You're synced",
      text: "Your punches arrive by themselves about once a minute. Open this to check them or to disconnect.",
    },
  ],
  [
    {
      target: "guide",
      title: "That's the tour",
      text: "Open it again from here whenever you like.",
    },
  ],
];

const findTarget = (target: string) =>
  [...document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]`)].find((element) => {
    const { width, height } = element.getBoundingClientRect();
    return width > 0 && height > 0;
  });

const getCards = () =>
  STEPS.flatMap((options) => options.find(({ target }) => findTarget(target)) ?? []);

/** Between the highlighted part and its outline, the outline and the card, and the window's edge. */
const PADDING = 8;
const GAP = 14;
const EDGE = 16;
/** Cards go under or over parts lower than this, and beside taller ones. */
const LOW = 96;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

function getLayout(target: HTMLElement, { offsetWidth: w, offsetHeight: h }: HTMLElement) {
  const { innerWidth, innerHeight } = window;
  const box = target.getBoundingClientRect();
  const left = Math.max(4, box.left - PADDING);
  const top = Math.max(4, box.top - PADDING);
  const right = Math.min(innerWidth - 4, box.right + PADDING);
  const bottom = Math.min(innerHeight - 4, box.bottom + PADDING);

  const middle = (left + right - w) / 2;
  const beside = [
    { x: right + GAP, y: top },
    { x: left - GAP - w, y: top },
  ];
  const stacked = [
    { x: middle, y: bottom + GAP },
    { x: middle, y: top - GAP - h },
  ];
  // The first place that covers the least of the highlighted part, which is normally none of it
  const [place] = (bottom - top < LOW ? [...stacked, ...beside] : [...beside, ...stacked])
    .map(({ x, y }) => {
      const cardLeft = clamp(x, EDGE, innerWidth - w - EDGE);
      const cardTop = clamp(y, EDGE, innerHeight - h - EDGE);
      const across = Math.min(right, cardLeft + w) - Math.max(left, cardLeft);
      const down = Math.min(bottom, cardTop + h) - Math.max(top, cardTop);
      return { left: cardLeft, top: cardTop, covers: Math.max(0, across) * Math.max(0, down) };
    })
    .sort((a, b) => a.covers - b.covers);

  return {
    spot: { left, top, width: right - left, height: Math.max(0, bottom - top) },
    card: { left: place.left, top: place.top },
  };
}

function TourSteps({ onClose }: { onClose: () => void }) {
  const [cards] = useState(getCards);
  const [index, setIndex] = useState(0);
  const [layout, setLayout] = useState<ReturnType<typeof getLayout> | null>(null);
  const [hasMoved, setHasMoved] = useState(false); // It only glides between steps
  const cardRef = useRef<HTMLDivElement>(null);
  const [opener] = useState(() => document.activeElement);

  const { target, title, text } = cards[index];
  const isLast = index === cards.length - 1;

  const measure = useCallback(() => {
    const element = findTarget(target);
    if (element && cardRef.current) setLayout(getLayout(element, cardRef.current));
  }, [target]);

  useLayoutEffect(() => {
    const element = findTarget(target);
    if (element && cardRef.current) {
      // On phones, brings the highlighted part and its card into view together
      const { top, height } = element.getBoundingClientRect();
      const both = height + PADDING + GAP + cardRef.current.offsetHeight;
      const margin = Math.max(EDGE + PADDING, (window.innerHeight - both) / 2);
      window.scrollBy({ top: top - margin, behavior: "instant" });
    }
    measure();
  }, [target, measure]);

  useEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    if (cardRef.current) observer.observe(cardRef.current);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure);
    };
  }, [measure]);

  const setStep = (next: number) => {
    setHasMoved(true);
    setIndex(next);
  };

  // On the window, because a click beside the card takes the focus off it
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") setStep(Math.min(index + 1, cards.length - 1));
      if (event.key === "ArrowLeft") setStep(Math.max(index - 1, 0));
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [index, cards.length]);

  const glide = hasMoved && "transition-all duration-300 ease-out motion-reduce:transition-none";

  return (
    <>
      <div
        aria-hidden
        className={cn(
          "pointer-events-none fixed z-50 rounded-2xl border-2 border-sand",
          "shadow-[0_0_0_100vmax_rgb(0_0_0/0.6)] dark:shadow-[0_0_0_100vmax_rgb(0_0_0/0.72)]",
          glide
        )}
        style={layout?.spot ?? { visibility: "hidden" }}
      />
      <DialogPrimitive.Content
        ref={cardRef}
        // A stray click beside the card shouldn't end the tour
        onInteractOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          cardRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
        }}
        className={cn(
          "fixed z-50 w-[min(22rem,calc(100vw-2rem))] rounded-2xl border bg-popover p-5 text-popover-foreground shadow-2xl outline-none",
          glide
        )}
        style={layout?.card ?? { visibility: "hidden" }}
      >
        <div className="flex min-h-6 items-center justify-between gap-3 text-xs">
          <p className="text-muted-foreground">
            Step {index + 1} of {cards.length}
          </p>
          {!isLast && (
            <button
              type="button"
              onClick={onClose}
              className="-my-2 rounded py-2 font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              Skip tour
            </button>
          )}
        </div>
        <div aria-live="polite">
          <DialogPrimitive.Title className="mt-2 text-base font-semibold leading-snug">
            {title}
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {text}
          </DialogPrimitive.Description>
        </div>
        <div className="mt-4 flex items-center justify-between gap-3">
          <div aria-hidden className="flex gap-1.5">
            {cards.map((card, i) => (
              <span
                key={card.target}
                className={cn(
                  "h-1.5 rounded-full transition-all duration-300 motion-reduce:transition-none",
                  i === index ? "w-4 bg-sand" : "w-1.5 bg-muted-foreground/40"
                )}
              />
            ))}
          </div>
          <div className="flex gap-2">
            {index > 0 && (
              <Button type="button" size="sm" variant="ghost" onClick={() => setStep(index - 1)}>
                Back
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              onClick={() => (isLast ? onClose() : setStep(index + 1))}
            >
              {isLast ? "Done" : "Next"}
            </Button>
          </div>
        </div>
      </DialogPrimitive.Content>
    </>
  );
}

/** Walks through the dashboard one part at a time. */
export function Tour({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <div>
          <TourSteps onClose={() => onOpenChange(false)} />
        </div>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
