"use client";

import { useTheme } from "next-themes";
import { KeyboardEvent, PointerEvent, ReactNode, useEffect, useRef, useState } from "react";

import type { StageAnchors, StageState } from "@/lib/stage";
import { cn } from "@/lib/utils";

type Stage3D = NonNullable<ReturnType<typeof import("@/lib/stage").startStage>>;

export interface Reading {
  id: string;
  name: string;
  /** For example "6:56 PM" or "4h 32m". */
  value: string;
  /** Shown in small letters above the value. */
  label: string;
}

/** Movement in pixels that makes a tap a turn. */
const DRAG_FROM = 4;

/**
 * The 3D sand picture, centred in this element, with buttons to choose the time on its pedestal.
 * The ring can be turned and the glass tapped, which moves the sand but never the time. On wide
 * screens its room fills the whole page. Without 3D support nothing shows here, and the rest of the
 * page says the same things.
 */
export function Stage({
  progress,
  isPaused,
  left,
  worked,
  readings,
  selected,
  onSelect,
  moment,
  name,
  seed,
  look,
  children,
}: Pick<StageState, "progress" | "isPaused" | "name" | "seed" | "look"> & {
  /** Notes beside the sand. */
  left: string;
  worked: string;
  readings: Reading[];
  selected: string;
  onSelect: (id: string) => void;
  /** Shown on the pedestal instead, while another moment of the day is being looked at. */
  moment: Pick<Reading, "value" | "label"> | null;
  /** Goes after the buttons. */
  children?: ReactNode;
}) {
  const reading = readings.find(({ id }) => id === selected) ?? readings[0];
  const shown = moment ?? reading;
  const text = shown?.value.toUpperCase() ?? "";
  const label = shown?.label.toUpperCase() ?? "";

  const spaceRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [anchors, setAnchors] = useState<StageAnchors | null>(null);
  const [isReady, setIsReady] = useState(false);
  const selectNext = () => {
    const next = readings[(readings.indexOf(reading) + 1) % readings.length];
    if (next) onSelect(next.id);
  };
  const state = { progress, isPaused, isPreview: moment !== null, text, label, name, seed, look };
  const latest = useRef(state);
  latest.current = state;
  const stage = useRef<Stage3D | null>(null);
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    let stop: (() => void) | undefined;
    let isGone = false;
    import("@/lib/stage")
      .then(({ startStage }) => {
        if (isGone || !canvasRef.current || !spaceRef.current) return;
        stage.current = startStage(
          canvasRef.current,
          spaceRef.current,
          () => latest.current,
          setAnchors
        );
        if (!stage.current) return;
        stop = stage.current.stop;
        setIsReady(true);
      })
      .catch(() => {
        // The page works without it
      });
    return () => {
      isGone = true;
      stop?.();
    };
  }, []);

  // While sand is falling it redraws by itself. This is for everything else.
  const step = Math.round(progress * 500);
  useEffect(
    () => stage.current?.wake(),
    [step, isPaused, state.isPreview, text, label, name, seed, look, resolvedTheme]
  );

  const leanTowards = (event: PointerEvent) => {
    // Not while a button is down, so the picture stays put under the pointer
    if (event.pointerType !== "mouse" || event.buttons || !spaceRef.current) return;
    const { left: x, top: y, width, height } = spaceRef.current.getBoundingClientRect();
    stage.current?.leanTowards(
      ((event.clientX - x) / width) * 2 - 1,
      1 - ((event.clientY - y) / height) * 2
    );
  };

  return (
    <div className="flex h-full w-full flex-col">
      <div
        ref={spaceRef}
        data-stage
        className={cn(
          "relative min-h-0 flex-1 select-none",
          isReady && reading && "cursor-pointer"
        )}
        onClick={selectNext}
        onPointerMove={leanTowards}
        onPointerLeave={() => stage.current?.leanTowards(0, 0)}
      >
        <canvas
          ref={canvasRef}
          aria-hidden
          className="pointer-events-none absolute -inset-x-4 -top-16 -z-10 h-[calc(100%+7rem)] w-[calc(100%+2rem)] border-border bg-background text-foreground [mask-image:linear-gradient(to_bottom,black_calc(100%-3rem),transparent)] sm:-inset-x-7 sm:w-[calc(100%+3.5rem)] lg:fixed lg:inset-0 lg:h-full lg:w-full lg:[mask-image:none]"
        />
        {anchors && <Ring stage={stage} anchors={anchors} />}
        {anchors && readings.length > 0 && (
          <>
            <Note x={anchors.side} y={anchors.top} value={left} name="left" />
            <Note x={anchors.side} y={anchors.bottom} value={worked} name="worked" />
          </>
        )}
      </div>

      <div className="flex flex-none flex-wrap items-center justify-center gap-1 pt-2">
        <div
          role="group"
          aria-label="Show on the pedestal"
          className={cn(
            "flex flex-wrap justify-center gap-1",
            (!isReady || !readings.length) && "invisible"
          )}
        >
          {readings.map(({ id, name: title }) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === reading.id}
              onClick={() => onSelect(id)}
              className={cn(
                "min-h-8 rounded-full px-3 text-[0.8rem] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring lg:max-xl:px-2.5",
                id === reading.id
                  ? "bg-foreground font-medium text-background"
                  : "bg-background text-muted-foreground hover:text-foreground"
              )}
            >
              {title}
            </button>
          ))}
          <p className="sr-only">{reading && `${reading.name}: ${reading.value}`}</p>
        </div>
        {children}
      </div>
      <p
        aria-hidden
        className={cn(
          "flex-none pt-1.5 text-center text-xs text-muted-foreground cramped:hidden",
          (!isReady || !reading) && "invisible"
        )}
      >
        Drag the sand, or click to flip it. Your time won&apos;t change.
      </p>
    </div>
  );
}

/** Beyond this it's the frame that's being held, not the sand. The glass has a radius of 1. */
const FRAME_FROM = 0.95;
/** A press shorter than this, in milliseconds, is a click. */
const CLICK_MS = 350;

/**
 * The part of the picture that can be played with, in the right place over the canvas. Dragging
 * moves the sand, or spins the ring when it's held by the frame. A click turns it over.
 */
function Ring({
  stage,
  anchors: { middle, radius, fingertip },
}: {
  stage: { current: Stage3D | null };
  anchors: StageAnchors;
}) {
  const grip = useRef<{
    x: number;
    y: number;
    since: number;
    moved: boolean;
    /** Set when the frame is held. */
    turn: { bearing: number; angle: number } | null;
  }>();
  const fingerRef = useRef<HTMLSpanElement>(null);

  const locate = (event: PointerEvent) =>
    stage.current?.locateOnGlass(event.clientX, event.clientY) ?? { x: 0, y: 0 };
  const isOnGlass = ({ x, y }: { x: number; y: number }) => Math.hypot(x, y) < FRAME_FROM;

  /** Shows what the finger covers, and whether the sand or the frame would move. */
  const showFinger = (event: PointerEvent, isVisible: boolean) => {
    const finger = fingerRef.current;
    if (!finger) return;
    const { left, top } = event.currentTarget.getBoundingClientRect();
    finger.style.opacity = isVisible ? "1" : "0";
    finger.style.translate = `${event.clientX - left - fingertip}px ${event.clientY - top - fingertip}px`;
  };

  const handleDown = (event: PointerEvent) => {
    if (event.button !== 0 || !stage.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const at = locate(event);
    const angle = stage.current.getAngle();
    const turn = isOnGlass(at) ? null : { bearing: Math.atan2(at.y, at.x), angle };
    if (turn) stage.current.hold(angle);
    else stage.current.touch(at);
    grip.current = {
      x: event.clientX,
      y: event.clientY,
      since: event.timeStamp,
      moved: false,
      turn,
    };
    showFinger(event, !turn);
  };
  const handleMove = (event: PointerEvent) => {
    const at = locate(event);
    const held = grip.current;
    const isFrame = held ? !!held.turn : !isOnGlass(at);
    event.currentTarget.toggleAttribute("data-frame-held", isFrame);
    showFinger(event, !isFrame && (!!held || event.pointerType === "mouse"));
    if (!held) return;
    held.moved ||= Math.hypot(event.clientX - held.x, event.clientY - held.y) > DRAG_FROM;
    if (!held.turn) return stage.current?.touch(at);
    if (!held.moved) return;
    const bearing = Math.atan2(at.y, at.x);
    // The short way round, also where the angle jumps from 180 to -180 degrees
    const change = bearing - held.turn.bearing;
    held.turn.angle += Math.atan2(Math.sin(change), Math.cos(change));
    held.turn.bearing = bearing;
    stage.current?.hold(held.turn.angle);
  };
  const handleUp = (event: PointerEvent) => {
    const held = grip.current;
    grip.current = undefined;
    if (!held) return;
    stage.current?.touch(null);
    stage.current?.hold(null);
    if (event.pointerType !== "mouse") showFinger(event, false);
    const isClick = !held.moved && event.timeStamp - held.since < CLICK_MS;
    if (isClick && event.type === "pointerup") {
      stage.current?.turnOver(locate(event).x < 0 ? 1 : -1);
    }
  };
  const handleKey = (event: KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    stage.current?.turnOver(event.key === "ArrowLeft" ? 1 : -1);
  };

  return (
    <button
      type="button"
      aria-label="Turn the sand over. The left and right arrow keys choose which way."
      data-ring
      className="absolute cursor-pointer touch-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring data-[frame-held]:cursor-grab data-[frame-held]:active:cursor-grabbing"
      style={{
        left: middle.x - radius,
        top: middle.y - radius,
        width: radius * 2,
        height: radius * 2,
      }}
      onPointerDown={handleDown}
      onPointerMove={handleMove}
      onPointerUp={handleUp}
      onPointerCancel={handleUp}
      onPointerLeave={(event) => !grip.current && showFinger(event, false)}
      onKeyDown={handleKey}
      onClick={(event) => {
        event.stopPropagation(); // The pedestal around it has its own click
        if (event.detail === 0) stage.current?.turnOver(-1);
      }}
    >
      <span
        ref={fingerRef}
        aria-hidden
        className="pointer-events-none absolute left-0 top-0 rounded-full border border-foreground/50 bg-background/20 opacity-0 transition-opacity"
        style={{ width: fingertip * 2, height: fingertip * 2 }}
      />
    </button>
  );
}

/** A short line pointing at the sand, with what it means. */
function Note({ x, y, value, name }: { x: number; y: number; value: string; name: string }) {
  return (
    <p
      aria-hidden
      data-note
      className="pointer-events-none absolute flex -translate-y-1/2 items-center gap-2 whitespace-nowrap text-sm leading-tight"
      style={{ left: x, top: y }}
    >
      <span className="w-4 border-t border-foreground sm:w-6" />
      <span>
        <span className="block font-medium tabular-nums">{value}</span>
        <span className="block text-muted-foreground">{name}</span>
      </span>
    </p>
  );
}
