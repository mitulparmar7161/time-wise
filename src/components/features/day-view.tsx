"use client";

import { format } from "date-fns";
import { ReactNode, useEffect, useRef, useState } from "react";

import { DayLog, EditField, EditToday } from "@/components/features/day-edit";
import { DayPanel } from "@/components/features/day-panel";
import { DayTimeline } from "@/components/features/day-timeline";
import { LookPicker } from "@/components/features/look-picker";
import { SidePanel } from "@/components/features/side-panel";
import { PersonBehind, Reading, Stage } from "@/components/features/stage";
import { STATES, Teammate } from "@/components/features/team-board";
import { Button } from "@/components/ui/button";
import { LogEntry } from "@/hooks/use-time-tracking";
import { formatClock, formatDuration, getBreaks, getSegments, workedAt } from "@/lib/day-timeline";
import type { SandLook } from "@/lib/sand-look";
import { cn } from "@/lib/utils";

type DurationMode = "full" | "half";

interface DayViewProps {
  isWorkDayOver: boolean;
  isValid: boolean;
  completionTime: Date | null;
  currentTime: Date;
  overtime: number;
  timeRemaining: number;
  progress: number;
  /** Length of the day being worked: the full day, or half of it. */
  workdayMinutes: number;
  activeDurationMode: DurationMode;
  onSetWorkDuration: (mode: DurationMode) => void;
  arrivalTime: Date | null;
  onStartTimeChange: (newTime: string) => void;
  totalBreakMs: number;
  isOnBreak: boolean;
  onToggleBreak: () => void;
  logs: LogEntry[];
  fullDayHours: string;
  fullDayMinutes: string;
  onDurationSettingsChange: (hours: string, minutes: string) => void;
  onAddManualBreak: (minutes: number) => void;
  workDoneMs: number;
  /** Punches come from Resource Management, so manual edits are hidden. */
  isSynced?: boolean;
  /** On the stand of your sand picture. */
  name: string;
  /** Gives everyone their own mountains. */
  seed: string;
  look: SandLook;
  onLookChange: (look: SandLook) => void;
  isLookShared: boolean;
  /** Their sand clocks stand behind yours. */
  teammates: Teammate[];
  /** The teammate whose sand clock is in front, or null for your own. */
  viewed: Teammate | null;
  onView: (key: string | null) => void;
  /** What's left to set up and your team's clocks, shown under yours. */
  children?: ReactNode;
}

const BIG_CLOCK =
  "text-[clamp(3rem,15vw,4.25rem)] font-bold leading-[0.98] tracking-[-0.02em] md:text-[3.5rem] lg:text-[clamp(2.75rem,min(4.6vw,9vh),6.5rem)]";

const time = (date: Date | number) => format(date, "h:mm a");

/** Your own sand clock on the stage. The others go by their key on the team board. */
const YOU = "you";

const toFigure = ({ key, name, look, progress, state }: Teammate) => ({
  id: key,
  seed: key,
  name,
  look,
  progress,
  // Also when their last update is old, which only means they haven't looked at TimeWise since
  isRunning: state === "working",
});

const toPersonBehind = (teammate: Teammate): PersonBehind => {
  const { state, doneBy, isStale } = teammate;
  const until = doneBy ? time(doneBy) : "";
  const { label, dot } = STATES[state];
  return {
    ...toFigure(teammate),
    text: state === "done" ? "Done" : until,
    status:
      state === "working" || state === "break"
        ? `${label}${isStale ? " when last seen" : ""}, until ${until}`
        : label,
    dot,
  };
};

function getTeammateReadings({ state, doneBy, clock }: Teammate): Reading[] {
  if (!doneBy || state === "none") {
    return [{ id: "finish", name: "Finish time", value: "No update", label: "Today" }];
  }
  const finish = {
    id: "finish",
    name: "Finish time",
    value: time(doneBy),
    label: state === "done" ? "Finished at" : "Finishes at",
  };
  if (state === "done") return [finish];
  return [
    finish,
    {
      id: "left",
      name: "Time left",
      value: clock,
      label: "Left today",
    },
  ];
}

const TEAMMATE_HINTS: Record<Teammate["state"], (teammate: Teammate) => string> = {
  working: ({ name, clock }) => `${name} is working, ${clock} left`,
  break: ({ name, clock }) => `${name} is on a break, ${clock} left`,
  done: ({ name }) => `${name} is done for today`,
  none: ({ name }) => `${name} hasn't opened TimeWise today`,
};

export function DayView(props: DayViewProps) {
  const {
    isWorkDayOver,
    isValid,
    completionTime,
    currentTime,
    overtime,
    timeRemaining,
    progress,
    workdayMinutes,
    activeDurationMode,
    onSetWorkDuration,
    arrivalTime,
    totalBreakMs,
    isOnBreak,
    onToggleBreak,
    logs,
    workDoneMs,
    isSynced = false,
    name,
    seed,
    look,
    onLookChange,
    isLookShared,
    teammates,
    viewed,
    onView,
    children,
  } = props;
  const [editing, setEditing] = useState<EditField | null>(null);
  const [isLogOpen, setIsLogOpen] = useState(false);
  const [readingId, setReadingId] = useState("finish");
  const [plannedBreak, setPlannedBreak] = useState(0);
  const pictureRef = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const wordsRef = useRef<HTMLDivElement>(null);
  const teamRef = useRef<HTMLDivElement>(null);
  const factsRef = useRef<HTMLDivElement>(null);

  // The timeline and the break planner are about your own day, so they bring your clock back
  const isAboutYou = picked !== null || plannedBreak > 0;
  useEffect(() => {
    if (isAboutYou) onView(null);
  }, [isAboutYou, onView]);
  const viewedKey = viewed?.key ?? null;
  useEffect(() => {
    if (!viewedKey) return;
    setPicked(null);
    // On phones the list is further down than the clock
    const isStill = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    pictureRef.current?.scrollIntoView({
      block: "nearest",
      behavior: isStill ? "instant" : "smooth",
    });
  }, [viewedKey]);

  const isRunning = isValid && completionTime && arrivalTime;
  const now = currentTime.getTime();
  const start = arrivalTime?.getTime() ?? now;
  const breaks = getBreaks(logs, now);

  const end = Math.max(completionTime?.getTime() ?? 0, now, start + 60_000);

  // Everything in the middle shows the moment picked on the timeline, which is normally now.
  // Changing the day's times can leave that moment outside the day.
  const preview = picked !== null && picked >= start && picked <= end ? picked : null;
  const moment = preview ?? now;
  const workdayMs = workdayMinutes * 60_000;
  const worked = workedAt(moment, { start, now, breaks, workDoneMs });
  const isOver = worked > workdayMs;
  const isPaused =
    preview === null ? isOnBreak : breaks.some((b) => preview > b.start && preview < b.end);
  const difference = formatDuration(Math.abs(workdayMs - worked));

  const readings: Reading[] = !isRunning
    ? []
    : [
        {
          id: "finish",
          name: "Finish time",
          value: time(completionTime.getTime() + plannedBreak * 60_000),
          label: plannedBreak
            ? `With a ${formatDuration(plannedBreak * 60_000)} break`
            : isWorkDayOver
              ? "You finished at"
              : "You finish at",
        },
        {
          id: "left",
          name: isOver ? "Overtime" : "Time left",
          value: difference,
          label: isOver ? "Overtime" : "Left today",
        },
        { id: "worked", name: "Worked", value: formatDuration(worked), label: "Worked today" },
        {
          id: "breaks",
          name: "Breaks",
          value: formatDuration(totalBreakMs),
          label: "On breaks today",
        },
      ];

  const you = {
    id: YOU,
    seed,
    name,
    look,
    progress: isRunning && workdayMs ? Math.min(1, worked / workdayMs) : 0,
    isRunning: !isPaused,
  };
  const others = teammates.filter(({ key }) => key !== viewedKey).map(toPersonBehind);
  // You go first, so there's always room for you
  const behind = viewed
    ? [
        {
          ...you,
          name: "You",
          text: isRunning ? time(completionTime) : "",
          status: "Back to your own clock",
          dot: isPaused ? STATES.break.dot : STATES.working.dot,
        },
        ...others,
      ]
    : others;

  return (
    <div className="day-grid w-full min-w-0 flex-1">
      <div
        ref={wordsRef}
        className="order-2 [grid-area:words] md:order-none lg:w-fit lg:pt-[clamp(0rem,6vh,5rem)]"
      >
        {isRunning ? (
          <div data-tour="clock">
            <h2 className={BIG_CLOCK}>
              <span className="block tabular-nums">
                {formatClock(isWorkDayOver ? 0 : timeRemaining)}
              </span>
              {!isWorkDayOver && (isOnBreak ? "left, paused" : "left today")}
            </h2>
            {isWorkDayOver ? (
              <>
                <p className="mt-2 text-sm text-muted-foreground lg:short:mt-1">
                  Done at {time(completionTime)}, {formatDuration(workDoneMs)} worked.
                </p>
                <p
                  role="timer"
                  aria-label="Overtime"
                  className={cn(
                    BIG_CLOCK,
                    "mt-5 tabular-nums text-sand duration-500 animate-in fade-in slide-in-from-top-4 motion-reduce:animate-none lg:short:mt-3"
                  )}
                >
                  +{formatClock(overtime)}
                </p>
                <p className="mt-1 text-lg font-medium leading-snug">
                  {isOnBreak ? "overtime, paused" : "overtime"}
                </p>
              </>
            ) : (
              <>
                <p className="mt-5 text-lg font-medium leading-snug lg:short:mt-3">
                  {isOnBreak
                    ? `Back now, you'd be done at ${time(completionTime)}.`
                    : `You'll be done at ${time(completionTime)}.`}
                </p>
                <p className="mt-1.5 text-sm text-muted-foreground">
                  {formatDuration(workDoneMs)} worked, {Math.round(progress)}% of your day.
                </p>
              </>
            )}
            {isSynced ? (
              <p data-tour="punches" className="mt-5 text-sm lg:short:mt-3">
                {isOnBreak
                  ? "You're punched out. Punch in to carry on."
                  : "Breaks come from your punches."}
              </p>
            ) : (
              <Button
                data-tour="break"
                size="lg"
                className="mt-6 lg:short:mt-4"
                onClick={onToggleBreak}
              >
                {isOnBreak ? "End break" : "Start break"}
              </Button>
            )}
          </div>
        ) : (
          <>
            <h2 className="text-4xl font-bold leading-none tracking-tight">Set your work hours</h2>
            <p className="mt-4 max-w-[26em] text-lg font-medium leading-snug">
              Add how long your day is and when you started, and the timer begins.
            </p>
            <Button size="lg" className="mt-6" onClick={() => setEditing("hours")}>
              Set work hours
            </Button>
          </>
        )}
      </div>

      {/* On wide screens it fits as many clocks as there's room for */}
      <div
        ref={teamRef}
        className="order-4 flex min-h-0 min-w-0 flex-col gap-4 [grid-area:team] empty:hidden md:order-none lg:max-w-sm lg:short:gap-2"
      >
        {children}
      </div>

      <div
        ref={pictureRef}
        data-tour="picture"
        className="relative order-1 h-[22rem] min-h-0 [grid-area:glass] md:order-none md:h-auto"
      >
        <Stage
          front={viewed ? toFigure(viewed) : you}
          behind={behind}
          onBringForward={(id) => onView(id === YOU ? null : id)}
          obstacles={[wordsRef, teamRef, factsRef]}
          notes={
            isRunning && !viewed
              ? { left: isOver ? "0m" : difference, worked: formatDuration(worked) }
              : null
          }
          readings={viewed ? getTeammateReadings(viewed) : readings}
          selected={readingId}
          onSelect={setReadingId}
          moment={
            preview === null || viewed
              ? null
              : {
                  value: time(preview),
                  label: preview > now ? "Looking ahead" : isPaused ? "On a break" : "Working",
                }
          }
          isHintNeeded={viewed !== null}
          hint={
            viewed ? (
              <span className="font-medium tabular-nums text-foreground">
                {TEAMMATE_HINTS[viewed.state](viewed)}
                {viewed.isStale &&
                  viewed.state !== "none" &&
                  ` (${viewed.note.replace("As", "as")})`}
              </span>
            ) : behind.length ? (
              "Click a teammate's clock to bring it to the front."
            ) : (
              "Drag the sand, or click to flip it. Your time won't change."
            )
          }
        >
          {viewed ? (
            <Button
              size="sm"
              variant="outline"
              className="h-9 rounded-full px-4"
              onClick={() => onView(null)}
            >
              Back to your clock
            </Button>
          ) : (
            <LookPicker
              look={look}
              onChange={onLookChange}
              isShared={isLookShared}
              pictureRef={pictureRef}
            />
          )}
        </Stage>
        <p role="status" className="sr-only">
          {viewed && `${viewed.name}'s clock is in front.`}
        </p>
      </div>

      <div
        ref={factsRef}
        className="order-5 min-w-0 [grid-area:facts] md:order-none lg:w-full lg:max-w-sm lg:justify-self-end lg:pt-[clamp(0rem,2vh,2rem)]"
      >
        <DayPanel
          arrivalTime={arrivalTime}
          completionTime={isRunning ? completionTime : null}
          now={now}
          workdayMinutes={workdayMinutes}
          totalBreakMs={totalBreakMs}
          workDoneMs={workDoneMs}
          isWorkDayOver={isWorkDayOver}
          isSynced={isSynced}
          activeDurationMode={activeDurationMode}
          onSetWorkDuration={onSetWorkDuration}
          onEdit={setEditing}
          onOpenLog={() => setIsLogOpen(true)}
          segments={isRunning ? getSegments(start, now, breaks) : []}
          onPlanBreak={setPlannedBreak}
        />
      </div>

      <div className="order-3 min-w-0 [grid-area:line] md:order-none">
        {isRunning && (
          <DayTimeline
            start={start}
            end={end}
            done={completionTime.getTime()}
            now={now}
            breaks={breaks}
            isOnBreak={isOnBreak}
            preview={preview}
            previewText={
              preview !== null && preview > now
                ? `${formatDuration(worked)} worked by then`
                : `${isPaused ? "on a break" : "working"}, ${formatDuration(worked)} done`
            }
            onPreview={setPicked}
          />
        )}
      </div>

      <SidePanel
        open={isLogOpen}
        onOpenChange={setIsLogOpen}
        title="Today's log"
        description={
          isSynced ? "These times come from Resource Management, so correct them there." : undefined
        }
      >
        <DayLog logs={logs} />
      </SidePanel>
      <SidePanel
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        title="Edit today"
        description="Forgot to start or stop something? Fix it here."
      >
        <EditToday {...props} focus={editing} onSaved={() => setEditing(null)} />
      </SidePanel>
    </div>
  );
}
