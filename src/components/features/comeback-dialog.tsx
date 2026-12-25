"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface ComebackDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** These two aren't switched on everywhere, so they're only mentioned where they are. */
  hasTeamBoard: boolean;
  hasSync: boolean;
}

/** Tells people once that TimeWise is back with a new version. */
export function ComebackDialog({ open, onOpenChange, hasTeamBoard, hasSync }: ComebackDialogProps) {
  const news = [
    { emoji: "⏳", text: "A 3D sand clock for your day. Drag it, flip it, it's lowkey addictive." },
    hasTeamBoard && {
      emoji: "👀",
      text: "Make your own team, drop the link and see who's logging off first.",
    },
    hasSync && {
      emoji: "🤖",
      text: "Attendance sync fills in your punches for you. Zero effort, we love that.",
    },
    {
      emoji: "☕",
      text: "Plan a break and see when you'd finish. Overtime gets its own clock too.",
    },
  ].filter((item) => item !== false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl bg-popover p-5 sm:max-w-md sm:gap-5 sm:rounded-2xl sm:p-6">
        <DialogHeader className="space-y-2 text-left">
          <DialogTitle className="pr-6 text-2xl font-bold leading-none tracking-tight sm:text-3xl">
            We&apos;re so back 🔥
          </DialogTitle>
          <DialogDescription className="text-sm leading-snug text-foreground sm:text-base">
            Mewurk left the chat, so TimeWise went and got a whole glow up. Same app you know, just
            way better, no cap.
          </DialogDescription>
        </DialogHeader>

        <ul className="space-y-2.5 text-sm leading-snug">
          {news.map(({ emoji, text }) => (
            <li key={emoji} className="flex gap-3">
              <span aria-hidden>{emoji}</span>
              <span>{text}</span>
            </li>
          ))}
        </ul>

        <p className="text-sm font-medium leading-snug sm:text-base">
          Keep using TimeWise like you always do. Your hours are right where you left them. 💙
        </p>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} className="w-full">
            Bet, let me in 🚀
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
