import { ReactNode } from "react";

import type { Board } from "@/components/features/team-board";
import { Button } from "@/components/ui/button";
import type { AttendanceSyncStatus } from "@/hooks/use-attendance-sync";
import { cn } from "@/lib/utils";

function Row({
  title,
  text,
  className,
  children,
}: {
  title: string;
  text: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 rounded-xl border bg-background p-3 lg:short:py-1",
        className
      )}
    >
      <div className="min-w-0 leading-snug">
        <p className="line-clamp-2 font-semibold">{title}</p>
        <p className="text-xs text-muted-foreground lg:short:hidden">{text}</p>
      </div>
      <div className="flex flex-none gap-2">{children}</div>
    </div>
  );
}

/** What's left to set up, right on the dashboard. Nothing shows once it's all done. */
export function SetupCard({
  syncStatus,
  board,
  onConnect,
  onAddTeam,
}: {
  syncStatus: AttendanceSyncStatus;
  board: Board;
  onConnect: () => void;
  onAddTeam: (kind: "create" | "invite") => void;
}) {
  const isExpired = syncStatus === "expired";
  const needsSync = isExpired || syncStatus === "disconnected";
  const needsTeam = board.status === "out";
  if (!needsSync && !needsTeam) return null;

  return (
    <section aria-label="Set up TimeWise" className="flex-none space-y-2 text-sm">
      {needsSync && (
        <Row
          // The orange button in the header does the same, so the shortest windows leave this out
          className="lg:cramped:hidden"
          title={isExpired ? "Your attendance sign-in ran out" : "Connect your attendance"}
          text={
            isExpired
              ? "Connect again to keep your punches coming in."
              : "Your punches then fill in by themselves."
          }
        >
          <Button size="sm" className="bg-sand text-black hover:bg-sand/85" onClick={onConnect}>
            {isExpired ? "Reconnect" : "Connect"}
          </Button>
        </Row>
      )}
      {needsTeam && (
        <Row
          title={board.lostTeam ? `You're no longer in ${board.lostTeam}` : "See your team here"}
          text={
            board.lostTeam
              ? "Ask for a new invite link, or join another team."
              : "Join with the link a teammate sent you."
          }
        >
          <Button size="sm" onClick={() => onAddTeam("invite")}>
            Join
          </Button>
          <Button size="sm" variant="outline" onClick={() => onAddTeam("create")}>
            Create
          </Button>
        </Row>
      )}
    </section>
  );
}
