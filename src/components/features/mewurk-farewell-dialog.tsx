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

interface MewurkFarewellDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function MewurkFarewellDialog({ open, onOpenChange }: MewurkFarewellDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-2rem)] rounded-lg sm:max-w-md">
        <DialogHeader className="items-center space-y-3 text-center sm:text-center">
          <div
            aria-hidden="true"
            className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-3xl"
          >
            👋
          </div>
          <DialogTitle className="font-headline text-2xl text-primary">
            Mewurk has left the chat
          </DialogTitle>
          <DialogDescription className="text-base text-foreground/80">
            No cap, the Mewurk integration in TimeWise is officially over. Mewurk logs and employee
            search? Gone, fr. 💀
          </DialogDescription>
          <p className="font-medium text-foreground">
            Until we find another solution, the manual time tracker is your bestie. ✨
          </p>
        </DialogHeader>

        <div className="space-y-2 rounded-lg border border-primary/10 bg-primary/5 p-4 text-center">
          <p className="font-semibold text-foreground">Thanks for riding with us! 💙</p>
          <p className="text-sm text-muted-foreground">
            Your support and feedback lowkey made TimeWise what it is. You can still track your work
            hours, breaks and overtime right here. We move! 🚀
          </p>
        </div>

        <DialogFooter className="sm:justify-center">
          <Button onClick={() => onOpenChange(false)} className="w-full px-8 sm:w-auto">
            Bet, got it 🤝
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
