"use client";

import { format } from "date-fns";
import { KeyboardEvent, PointerEvent, ReactNode, useEffect, useRef, useState } from "react";

import { DayBreak, formatDuration, pickLabels } from "@/lib/day-timeline";
import { cn } from "@/lib/utils";

const LABEL_WIDTH = 116;
const END_WIDTH = 88;

const time = (value: number) => format(value, "h:mm a");

function Stop({
  at,
  align = "center",
  top,
  bottom,
}: {
  at: string;
  align?: "start" | "center" | "end";
  top: ReactNode;
  bottom: ReactNode;
}) {
  return (
    <li
      className={cn(
        "absolute top-0 whitespace-nowrap",
        align === "center" && "-translate-x-1/2 text-center",
        align === "end" && "-translate-x-full text-right"
      )}
      style={{ left: at }}
    >
      <span className="block">{top}</span>
      <span className="block">{bottom}</span>
    </li>
  );
}

/** Today from punch in to finish, drawn to scale. Point at it or drag along it to see any moment. */
export function DayTimeline({
  start,
  end,
  done,
  now,
  breaks,
  isOnBreak,
  preview,
  previewText,
  onPreview,
}: {
  start: number;
  end: number;
  done: number;
  now: number;
  breaks: DayBreak[];
  isOnBreak: boolean;
  /** The moment being looked at, or null for now. */
  preview: number | null;
  previewText: string;
  onPreview: (time: number | null) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!trackRef.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(trackRef.current);
    return () => observer.disconnect();
  }, []);

  const share = (value: number) => Math.min(1, Math.max(0, (value - start) / (end - start)));
  const at = (value: number) => `${share(value) * 100}%`;
  const span = (from: number, to: number) => ({
    left: at(from),
    width: `${(share(to) - share(from)) * 100}%`,
  });

  const isOver = now > done;
  const shows = pickLabels(
    breaks.map((b) => share((b.start + b.end) / 2) * width),
    LABEL_WIDTH,
    { trackWidth: width, startWidth: END_WIDTH, endWidth: isOver ? END_WIDTH * 2 : END_WIDTH }
  );

  const shown = preview ?? now;
  const text = preview === null ? `Now, ${time(now)}` : `${time(preview)}: ${previewText}`;
  // Keeps the label on the page near both ends
  const half = Math.min(width / 2, text.length * 3.9 + 4);
  const labelLeft = Math.min(Math.max(share(shown) * width, half), width - half);

  const handlePointer = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const position = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    onPreview(start + position * (end - start));
  };
  const handleKey = (event: KeyboardEvent) => {
    const step = event.shiftKey ? 30 : 5;
    const next: Record<string, number | null> = {
      ArrowRight: shown + step * 60_000,
      ArrowLeft: shown - step * 60_000,
      Home: start,
      End: end,
      Escape: null,
    };
    if (!(event.key in next)) return;
    event.preventDefault();
    const target = next[event.key];
    onPreview(target === null ? null : Math.min(end, Math.max(start, target)));
  };

  return (
    <section
      aria-label="Today's timeline"
      data-tour="timeline"
      className="font-mono text-[0.8rem] text-muted-foreground"
    >
      <p
        className={cn(
          "relative w-max max-w-full truncate font-medium text-foreground",
          width ? "-translate-x-1/2" : "invisible"
        )}
        style={{ left: labelLeft }}
      >
        {text}
      </p>

      <div
        role="slider"
        tabIndex={0}
        aria-label="Look at a moment of the day"
        aria-valuemin={start}
        aria-valuemax={end}
        aria-valuenow={Math.round(shown)}
        aria-valuetext={text}
        className="-my-1 cursor-ew-resize touch-pan-y rounded py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onPointerDown={handlePointer}
        onPointerMove={handlePointer}
        onPointerLeave={() => onPreview(null)}
        onPointerCancel={() => onPreview(null)}
        onBlur={() => onPreview(null)}
        onKeyDown={handleKey}
      >
        <div ref={trackRef} className="relative h-3">
          <div className="absolute inset-x-0 top-1.5 h-px bg-border" />
          <div
            className="absolute top-[5px] h-[3px] bg-foreground"
            style={span(start, Math.min(now, done))}
          />
          {isOver && <div className="absolute top-[5px] h-[3px] bg-sand" style={span(done, now)} />}
          {breaks.map((b) => (
            <div
              key={b.start}
              title={`Break, ${time(b.start)} to ${time(b.end)}`}
              className="absolute inset-y-0 min-w-1 bg-background"
              style={span(b.start, b.end)}
            >
              <div className="absolute inset-x-0.5 top-[5px] border-t-[3px] border-dotted border-muted-foreground" />
            </div>
          ))}
          <div
            className={cn(
              "absolute top-0 h-3 w-3 -translate-x-1/2 rounded-full border-2 border-foreground",
              isOnBreak ? "bg-background" : "bg-foreground"
            )}
            style={{ left: at(now) }}
          />
          {preview !== null && (
            <div
              className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded bg-sand"
              style={{ left: at(preview) }}
            />
          )}
        </div>
      </div>

      <ol className="relative h-9 leading-[1.15rem]">
        <Stop at="0%" align="start" top={time(start)} bottom="Punched in" />
        {breaks.map(
          (b, i) =>
            shows[i] && (
              <Stop
                key={b.start}
                at={at((b.start + b.end) / 2)}
                top={time(b.start)}
                bottom={`Break, ${formatDuration(b.end - b.start)}`}
              />
            )
        )}
        <Stop
          at="100%"
          align="end"
          top={isOver ? `Done at ${time(done)}` : time(done)}
          bottom={isOver ? `${formatDuration(now - done)} over` : "Done"}
        />
      </ol>
    </section>
  );
}
