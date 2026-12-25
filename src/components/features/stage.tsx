"use client";

import { useTheme } from "next-themes";
import {
  KeyboardEvent,
  PointerEvent,
  ReactNode,
  RefObject,
  useEffect,
  useRef,
  useState,
} from "react";

import type { Figure, StageAnchors, StageState } from "@/lib/stage";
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

/** Someone whose sand picture stands behind the one in front. */
export interface PersonBehind extends Figure {
  /** On their pedestal, for example "6:09 PM". */
  text: string;
  /** For example "On a break, until 6:09 PM". */
  status: string;
  /** Class with the colour of the dot beside their name. */
  dot: string;
}

/** Movement in pixels that makes a tap a turn. */
const DRAG_FROM = 4;
/** Room under a picture behind for its name, in pixels. */
const NAME_TAG_HEIGHT = 26;

/**
 * The 3D sand picture, centred in this element, with buttons to choose the time on its pedestal.
 * The ring can be turned and the glass tapped, which moves the sand but never the time. Other
 * people's pictures stand behind it, and a click brings one to the front. On wide screens the room
 * fills the whole page. Without 3D support nothing shows here, and the rest of the page says the
 * same things.
 */
export function Stage({
  front,
  behind,
  onBringForward,
  obstacles,
  notes,
  readings,
  selected,
  onSelect,
  moment,
  hint,
  isHintNeeded,
  children,
}: Pick<StageState, "front"> & {
  behind: PersonBehind[];
  onBringForward: (id: string) => void;
  /** Parts of the page that the pictures behind keep clear of. */
  obstacles: RefObject<HTMLElement>[];
  /** Beside the sand, when nobody stands there. */
  notes: { left: string; worked: string } | null;
  readings: Reading[];
  selected: string;
  onSelect: (id: string) => void;
  /** Shown on the pedestal instead, while another moment of the day is being looked at. */
  moment: Pick<Reading, "value" | "label"> | null;
  /** One line under the buttons. */
  hint: ReactNode;
  /** The line says something that isn't on the page otherwise, so it shows without 3D too. */
  isHintNeeded: boolean;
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
  const state: StageState = { front, behind, isPreview: moment !== null, text, label };
  const latest = useRef(state);
  latest.current = state;
  const stage = useRef<Stage3D | null>(null);
  const { resolvedTheme } = useTheme();
  const obstaclesRef = useRef(obstacles);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let isGone = false;
    import("@/lib/stage")
      .then(({ startStage }) => {
        if (isGone || !canvasRef.current || !spaceRef.current) return;
        stage.current = startStage({
          canvas: canvasRef.current,
          space: spaceRef.current,
          obstacles: obstaclesRef.current.flatMap(({ current }) => current ?? []),
          getState: () => latest.current,
          onAnchors: setAnchors,
        });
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
  const stateKey = JSON.stringify(state, (key, value) =>
    key === "progress" ? Math.round(value * 500) : value
  );
  useEffect(() => stage.current?.wake(), [stateKey, resolvedTheme]);

  const shine = (event: PointerEvent) => {
    if (event.pointerType === "mouse") stage.current?.shine({ x: event.clientX, y: event.clientY });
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
        onPointerMove={shine}
        onPointerLeave={() => stage.current?.shine(null)}
      >
        <canvas
          ref={canvasRef}
          aria-hidden
          className="pointer-events-none absolute -inset-x-4 -top-16 -z-10 h-[calc(100%+7rem)] w-[calc(100%+2rem)] border-border bg-background text-foreground [mask-image:linear-gradient(to_bottom,black_calc(100%-3rem),transparent)] sm:-inset-x-7 sm:w-[calc(100%+3.5rem)] lg:fixed lg:inset-0 lg:h-full lg:w-full lg:[mask-image:none]"
        />
        {anchors?.behind.map(({ id, ...box }) => {
          const person = behind.find((other) => other.id === id);
          return (
            person && (
              <Behind key={id} person={person} box={box} onClick={() => onBringForward(id)} />
            )
          );
        })}
        {anchors && <Ring stage={stage} anchors={anchors} />}
        {anchors && notes && !anchors.behind.length && (
          <>
            <Note x={anchors.side} y={anchors.top} value={notes.left} name="left" />
            <Note x={anchors.side} y={anchors.bottom} value={notes.worked} name="worked" />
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
        className={cn(
          "flex-none pt-1.5 text-center text-xs text-muted-foreground cramped:hidden",
          (!isReady || !reading) && !isHintNeeded && "invisible"
        )}
      >
        {hint}
      </p>
    </div>
  );
}

/** Someone's picture behind the main one, with their name under it. A click brings it forward. */
function Behind({
  person: { name, status, dot },
  box,
  onClick,
}: {
  person: PersonBehind;
  box: { left: number; top: number; width: number; height: number };
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-behind
      aria-label={`Bring ${name}'s clock to the front. ${status}.`}
      title={`${name}: ${status}`}
      className="group absolute flex cursor-pointer flex-col items-center justify-end outline-none"
      style={{ ...box, height: box.height + NAME_TAG_HEIGHT }}
      onClick={(event) => {
        event.stopPropagation(); // The pedestal around it has its own click
        onClick();
      }}
    >
      <span className="flex h-6 max-w-full items-center gap-1.5 rounded-full border bg-background px-2 text-xs font-medium transition-colors group-hover:border-foreground group-hover:bg-foreground group-hover:text-background group-focus-visible:ring-2 group-focus-visible:ring-ring">
        <span aria-hidden className={cn("h-1.5 w-1.5 flex-none rounded-full", dot)} />
        <span className="truncate">{name}</span>
      </span>
    </button>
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
