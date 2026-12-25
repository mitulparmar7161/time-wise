"use client";

import { format } from "date-fns";
import { ReactNode, useEffect, useState } from "react";

import type { EditField } from "@/components/features/day-edit";
import { Icons } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DaySegment, formatDuration } from "@/lib/day-timeline";
import { cn } from "@/lib/utils";

type DurationMode = "full" | "half";

const LINK =
  "rounded font-medium underline underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-2 focus-visible:ring-ring";
const PILL =
  "min-h-8 rounded-full text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring";
const PILL_ON = "bg-foreground font-medium text-background";
const PILL_OFF = "text-muted-foreground hover:text-foreground";

const time = (value: Date | number) => format(value, "h:mm a");

/** The card beside the sand picture: how today adds up, planning a break, and what happened so far. */
export function DayPanel({
  arrivalTime,
  completionTime,
  now,
  workdayMinutes,
  totalBreakMs,
  workDoneMs,
  isWorkDayOver,
  isSynced,
  activeDurationMode,
  onSetWorkDuration,
  onEdit,
  onOpenLog,
  segments,
  onPlanBreak,
}: {
  arrivalTime: Date | null;
  completionTime: Date | null;
  now: number;
  workdayMinutes: number;
  totalBreakMs: number;
  workDoneMs: number;
  isWorkDayOver: boolean;
  isSynced: boolean;
  activeDurationMode: DurationMode;
  onSetWorkDuration: (mode: DurationMode) => void;
  onEdit: (field: EditField) => void;
  onOpenLog: () => void;
  segments: DaySegment[];
  /** Minutes, or 0 while the plan tab is closed. Shows on the pedestal. */
  onPlanBreak: (minutes: number) => void;
}) {
  const [tab, setTab] = useState("today");
  const [breakMinutes, setBreakMinutes] = useState(30);
  const planned = tab === "plan" && !isWorkDayOver ? breakMinutes : 0;
  useEffect(() => onPlanBreak(planned), [planned, onPlanBreak]);

  const value = (field: EditField, label: string, text: string) =>
    isSynced ? (
      text
    ) : (
      <button
        type="button"
        aria-label={label}
        className="group -my-1 inline-flex items-center gap-1.5 rounded py-1 outline-none hover:underline hover:underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => onEdit(field)}
      >
        {text}
        <Icons.Pencil className="h-3.5 w-3.5 text-muted-foreground group-hover:text-foreground" />
      </button>
    );

  return (
    <section
      aria-label="Your day"
      data-tour="day"
      className="flex-none rounded-2xl border bg-popover p-4 lg:short:p-3"
    >
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="grid h-auto w-full grid-cols-3 rounded-full bg-muted p-1">
          {[
            ["today", "Today"],
            ["plan", "Plan a break"],
            ["activity", "Activity"],
          ].map(([id, name]) => (
            <TabsTrigger key={id} value={id} className="min-h-7 rounded-full px-2 py-1">
              {name}
            </TabsTrigger>
          ))}
        </TabsList>

        {/* One height for every tab, so nothing below moves */}
        <div className="mt-3 h-[13rem] lg:short:mt-2 lg:short:h-[11.75rem]">
          <TabsContent value="today" className="mt-0 h-full">
            <div className="flex h-full flex-col justify-between">
              <dl className="text-sm">
                <Row label="You started at">
                  {value(
                    "start",
                    "Edit punch-in time",
                    arrivalTime ? time(arrivalTime) : "Not yet"
                  )}
                </Row>
                <Row
                  sign="+"
                  label={activeDurationMode === "half" ? "Half day of work" : "Full day of work"}
                >
                  {value("hours", "Edit work hours", formatDuration(workdayMinutes * 60_000))}
                </Row>
                <Row sign="+" label="Breaks so far">
                  {value("break", "Edit break time", formatDuration(totalBreakMs))}
                </Row>
                <Row sign="=" label={isWorkDayOver ? "You finished at" : "You finish at"} isTotal>
                  {completionTime ? time(completionTime) : "Not yet"}
                </Row>
              </dl>
              <div
                role="group"
                aria-label="Length of today"
                className="grid grid-cols-2 gap-1 rounded-full border p-1"
              >
                {(["full", "half"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={activeDurationMode === mode}
                    onClick={() => onSetWorkDuration(mode)}
                    className={cn(
                      PILL,
                      "min-h-7",
                      activeDurationMode === mode ? PILL_ON : PILL_OFF
                    )}
                  >
                    {mode === "full" ? "Full day" : "Half day"}
                  </button>
                ))}
              </div>
            </div>
          </TabsContent>

          <TabsContent value="plan" className="mt-0 h-full">
            <Plan
              completionTime={completionTime}
              now={now}
              workdayMs={workdayMinutes * 60_000}
              workDoneMs={workDoneMs}
              isWorkDayOver={isWorkDayOver}
              breakMinutes={breakMinutes}
              onBreakMinutes={setBreakMinutes}
            />
          </TabsContent>

          <TabsContent value="activity" className="mt-0 h-full">
            <div className="flex h-full flex-col">
              {/* Older stretches that don't fit wrap into a second column, which is cut off */}
              <ol
                aria-label="Today so far, latest first"
                className="flex min-h-0 flex-1 flex-col flex-wrap content-start overflow-hidden text-sm"
              >
                {[...segments].reverse().map((segment, index) => (
                  <li key={segment.start} className="w-full">
                    <div className="flex items-center gap-3 px-1 py-[0.4rem]">
                      {segment.type === "work" ? (
                        <Icons.Clock className="h-4 w-4 flex-none" />
                      ) : (
                        <Icons.Coffee className="h-4 w-4 flex-none text-muted-foreground" />
                      )}
                      <span className="w-12 flex-none font-medium">
                        {segment.type === "work" ? "Work" : "Break"}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-muted-foreground">
                        {time(segment.start)} to {index === 0 ? "now" : time(segment.end)}
                      </span>
                      <span className="flex-none tabular-nums">
                        {formatDuration(segment.end - segment.start)}
                      </span>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="flex-none pt-2 text-sm">
                <button type="button" className={LINK} onClick={onOpenLog}>
                  See full log
                </button>
              </div>
            </div>
          </TabsContent>
        </div>
      </Tabs>
    </section>
  );
}

/** One line of the sum that ends in the finish time. */
function Row({
  sign,
  label,
  isTotal,
  children,
}: {
  sign?: "+" | "=";
  label: string;
  isTotal?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-baseline justify-between gap-3 py-[0.35rem]",
        isTotal && "mt-1 border-t pt-2 text-base font-semibold"
      )}
    >
      <dt className={cn("flex gap-2", !isTotal && "text-muted-foreground")}>
        <span className="w-3 flex-none text-center">{sign ?? "\u00a0"}</span>
        {label}
      </dt>
      <dd className={cn("text-right tabular-nums", !isTotal && "font-medium")}>{children}</dd>
    </div>
  );
}

function Plan({
  completionTime,
  now,
  workdayMs,
  workDoneMs,
  isWorkDayOver,
  breakMinutes,
  onBreakMinutes,
}: {
  completionTime: Date | null;
  now: number;
  workdayMs: number;
  workDoneMs: number;
  isWorkDayOver: boolean;
  breakMinutes: number;
  onBreakMinutes: (minutes: number) => void;
}) {
  // Starts at the half hour before the finish time, when that's still ahead
  const [leaveAt, setLeaveAt] = useState(() => {
    if (!completionTime) return "";
    const half = Math.floor(completionTime.getTime() / 1_800_000) * 1_800_000;
    return half > now ? format(half, "HH:mm") : "";
  });

  if (!completionTime) return <p className="text-sm">Set your work hours first.</p>;
  if (isWorkDayOver) {
    return (
      <p className="text-sm leading-relaxed">
        You&apos;ve done your hours for today, so there&apos;s nothing left to plan. Anything from
        here is overtime.
      </p>
    );
  }

  const describeLeaving = () => {
    if (!leaveAt) return "Pick a time to see how it adds up.";
    const [hours, minutes] = leaveAt.split(":").map(Number);
    const leaving = new Date(now).setHours(hours, minutes, 0, 0);
    if (leaving <= now) return "That time has already passed.";
    const spare = workDoneMs + (leaving - now) - workdayMs;
    if (Math.abs(spare) < 60_000) return "That's exactly your hours.";
    return spare < 0
      ? `You'd be ${formatDuration(-spare)} short.`
      : `You'd have ${formatDuration(spare)} of overtime.`;
  };

  return (
    <div className="flex h-full flex-col justify-between text-sm">
      <div>
        <label htmlFor="plan-break" className="flex justify-between gap-3">
          If you take another break of
          <span className="font-medium tabular-nums">{formatDuration(breakMinutes * 60_000)}</span>
        </label>
        <input
          id="plan-break"
          type="range"
          min={0}
          max={120}
          step={5}
          value={breakMinutes}
          aria-valuetext={`${breakMinutes} minutes`}
          onChange={(e) => onBreakMinutes(Number(e.target.value))}
          className="mt-2 block h-6 w-full cursor-pointer accent-sand"
        />
        <p className="mt-1 text-base font-semibold tabular-nums">
          You&apos;d finish at {time(completionTime.getTime() + breakMinutes * 60_000)}
        </p>
      </div>
      <div className="border-t pt-3 lg:short:pt-2">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="plan-leave">If you leave at</label>
          <Input
            id="plan-leave"
            type="time"
            value={leaveAt}
            onChange={(e) => setLeaveAt(e.target.value)}
            className="h-9 w-36 font-mono"
          />
        </div>
        <p className="mt-1.5 text-base font-semibold tabular-nums">{describeLeaving()}</p>
      </div>
    </div>
  );
}
