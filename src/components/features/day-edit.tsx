"use client";

import { format } from "date-fns";
import { FormEvent, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LogEntry } from "@/hooks/use-time-tracking";
import { formatDuration } from "@/lib/day-timeline";

export type EditField = "start" | "break" | "hours";

export function DayLog({ logs }: { logs: LogEntry[] }) {
  if (!logs.length) return <p className="text-muted-foreground">Nothing yet today.</p>;

  return (
    <ol aria-label="Log" className="divide-y border-y">
      {[...logs].reverse().map((log, index) => (
        <li key={index} className="flex items-baseline gap-4 py-2.5">
          <time className="w-24 flex-none font-mono text-[0.8rem] text-muted-foreground">
            {format(new Date(log.timestamp), "h:mm:ss a")}
          </time>
          <span className="min-w-0 break-words">{log.message}</span>
        </li>
      ))}
    </ol>
  );
}

/** Remounts each time the panel opens, so the fields always start from the current values. */
export function EditToday({
  arrivalTime,
  onStartTimeChange,
  totalBreakMs,
  onAddManualBreak,
  fullDayHours,
  fullDayMinutes,
  onDurationSettingsChange,
  focus,
  onSaved,
}: {
  arrivalTime: Date | null;
  onStartTimeChange: (newTime: string) => void;
  totalBreakMs: number;
  onAddManualBreak: (minutes: number) => void;
  fullDayHours: string;
  fullDayMinutes: string;
  onDurationSettingsChange: (hours: string, minutes: string) => void;
  focus: EditField | null;
  onSaved: () => void;
}) {
  const [start, setStart] = useState(arrivalTime ? format(arrivalTime, "HH:mm") : "");
  const [breakMinutes, setBreakMinutes] = useState("");
  const [hours, setHours] = useState(fullDayHours);
  const [minutes, setMinutes] = useState(fullDayMinutes);

  const breakAmount = parseInt(breakMinutes, 10);
  const canChangeBreak = breakAmount > 0;
  const changeBreak = (sign: 1 | -1) => {
    if (!canChangeBreak) return;
    onAddManualBreak(sign * breakAmount);
    setBreakMinutes("");
    const isRefused = sign < 0 && breakAmount * 60_000 > totalBreakMs;
    if (!isRefused) onSaved();
  };
  const submit = (action: () => void) => (event: FormEvent) => {
    event.preventDefault();
    action();
  };

  return (
    <div className="divide-y border-t">
      <form
        className="py-5"
        onSubmit={submit(() => {
          onStartTimeChange(start);
          onSaved();
        })}
      >
        <Label htmlFor="punch-in">Punched in at</Label>
        <div className="mt-2 flex gap-2">
          <Input
            id="punch-in"
            type="time"
            className="w-40 font-mono"
            value={start}
            autoFocus={focus === "start"}
            onChange={(e) => setStart(e.target.value)}
          />
          <Button type="submit" disabled={!start}>
            Save time
          </Button>
        </div>
      </form>

      <form className="py-5" onSubmit={submit(() => changeBreak(1))}>
        <Label htmlFor="break-minutes">Change break time</Label>
        <p className="mt-1 text-sm text-muted-foreground">
          {formatDuration(totalBreakMs)} so far today.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Input
            id="break-minutes"
            type="number"
            min={1}
            inputMode="numeric"
            className="w-24 font-mono"
            value={breakMinutes}
            autoFocus={focus === "break"}
            onChange={(e) => setBreakMinutes(e.target.value)}
          />
          <span className="mr-1 text-sm">minutes</span>
          <Button type="submit" disabled={!canChangeBreak}>
            Add
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!canChangeBreak}
            onClick={() => changeBreak(-1)}
          >
            Remove
          </Button>
        </div>
      </form>

      <form
        className="py-5"
        onSubmit={submit(() => {
          onDurationSettingsChange(hours, minutes);
          onSaved();
        })}
      >
        <p className="text-sm font-medium">Length of a full day</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Input
            id="full-day-hours"
            aria-label="Hours"
            inputMode="numeric"
            className="w-16 font-mono"
            value={hours}
            autoFocus={focus === "hours"}
            onChange={(e) => setHours(e.target.value)}
          />
          <span className="mr-1 text-sm">hours</span>
          <Input
            aria-label="Minutes"
            inputMode="numeric"
            className="w-16 font-mono"
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
          <span className="mr-1 text-sm">minutes</span>
          <Button type="submit">Save hours</Button>
        </div>
      </form>
    </div>
  );
}
