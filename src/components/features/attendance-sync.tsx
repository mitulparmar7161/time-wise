"use client";

import { format } from "date-fns";
import { FormEvent, useState } from "react";

import { InstallExtension } from "@/components/features/install-extension";
import { NavButton } from "@/components/features/nav-button";
import { SidePanel } from "@/components/features/side-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { useAttendanceSync } from "@/hooks/use-attendance-sync";

const CONNECT_ERRORS: Record<string, string> = {
  "invalid-token": "That doesn't look like a token. Copy the whole Authorization value.",
  "needs-employee-id":
    "Enter your employee ID too. It's the employeeId number in the same request.",
  rejected: "Resource Management didn't accept this token. Copy a fresh one and try again.",
  error: "Couldn't reach Resource Management. Try again in a minute.",
  disabled: "Attendance sync is turned off.",
  "signed-out":
    "Sign in to Resource Management in this browser. TimeWise connects by itself after that.",
};

const BUTTON_TEXT: Record<string, string> = {
  connected: "Synced",
  error: "Sync issue",
  expired: "Sync expired",
  disconnected: "Sync attendance",
};

const DOT_COLOR: Record<string, string> = {
  connected: "bg-green-500",
  error: "bg-amber-500",
  expired: "bg-red-500",
  disconnected: "bg-muted-foreground/50",
};

export function AttendanceSync({
  sync,
  hasTeamBoard,
}: {
  sync: ReturnType<typeof useAttendanceSync>;
  hasTeamBoard: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [token, setToken] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [needsEmployeeId, setNeedsEmployeeId] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wantsPaste, setWantsPaste] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  const { status, today, updatedAt, extension, offersExtension } = sync;
  if (status === "loading" || status === "disabled") return null;

  const resetForm = () => {
    setToken("");
    setEmployeeId("");
    setNeedsEmployeeId(false);
    setWantsPaste(false);
    setError(null);
  };

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open);
    if (!open) resetForm(); // Don't leave the token sitting in the page
  };

  const handleConnect = async (event: FormEvent) => {
    event.preventDefault();
    setIsBusy(true);
    setError(null);
    const result = await sync.connect(token, employeeId);
    setIsBusy(false);

    if (result === "connected") {
      resetForm();
      return;
    }
    if (result === "needs-employee-id") setNeedsEmployeeId(true);
    setError(CONNECT_ERRORS[result]);
  };

  const handleDisconnect = async () => {
    setIsBusy(true);
    await sync.disconnect();
    setIsBusy(false);
  };

  const isLinked = status === "connected" || status === "error";
  const showsPaste =
    (extension === "missing" && !offersExtension) ||
    extension === "needs-employee-id" ||
    wantsPaste;
  // A refused token from the extension means that sign-in ran out
  const extensionError = CONNECT_ERRORS[extension === "rejected" ? "signed-out" : extension];

  return (
    <>
      <NavButton
        aria-label={BUTTON_TEXT[status]}
        data-tour={status === "connected" ? "synced" : "sync"}
        onClick={() => setIsOpen(true)}
      >
        <span aria-hidden className={`h-2 w-2 rounded-full ${DOT_COLOR[status]}`} />
        <span className="sm:hidden">Sync</span>
        <span className="hidden sm:inline">{BUTTON_TEXT[status]}</span>
      </NavButton>

      <SidePanel
        open={isOpen}
        onOpenChange={handleOpenChange}
        title="Attendance sync"
        description={
          isLinked
            ? "Your punches come from Resource Management and refresh every minute."
            : "Fill the dashboard from your Resource Management punches."
        }
      >
        {isLinked ? (
          <div className="space-y-4 text-sm">
            <div className="space-y-1 border-y py-4">
              {today?.employeeName && <p className="font-semibold">{today.employeeName}</p>}
              <p className="text-muted-foreground">
                {today?.punches.length
                  ? `${today.punches.length} punches today`
                  : "No punches yet today, so the manual tracker is showing."}
              </p>
              {updatedAt && (
                <p className="text-muted-foreground">Last updated {format(updatedAt, "hh:mm a")}</p>
              )}
            </div>
            {status === "error" && (
              <p role="alert" className="text-amber-700 dark:text-amber-400">
                The last refresh failed. TimeWise will keep trying.
              </p>
            )}
            {today?.hasSequenceError && (
              <p className="text-amber-700 dark:text-amber-400">
                A punch looks missing or doubled today, so the break time may be off.
              </p>
            )}
            <Button variant="outline" onClick={handleDisconnect} disabled={isBusy}>
              Disconnect
            </Button>
            {offersExtension && (
              <div className="border-t pt-5">
                <InstallExtension />
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleConnect} className="space-y-4 text-sm">
            {hasTeamBoard && (
              <p className="text-muted-foreground">
                Your name, status and finish time will also show on the team board, in a team called
                Everyone on sync. You can leave it at any time.
              </p>
            )}
            {status === "expired" && (
              <p role="alert" className="text-destructive">
                Your sign-in ran out.{" "}
                {offersExtension ? "Connect again below." : "Paste a new token to reconnect."}
              </p>
            )}
            {extension !== "missing" && (
              <div className="space-y-3">
                <Button
                  type="button"
                  className="w-full"
                  onClick={sync.connectWithExtension}
                  disabled={extension === "connecting"}
                >
                  {extension === "connecting" ? "Connecting..." : "Connect with the extension"}
                </Button>
                {extensionError && (
                  <p role="alert" className="text-destructive">
                    {extensionError}
                  </p>
                )}
                <p className="text-muted-foreground">
                  The extension passes your sign-in to TimeWise, which uses it only to read
                  today&apos;s punches.
                </p>
              </div>
            )}
            {offersExtension && <InstallExtension />}
            {!showsPaste && (
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                onClick={() => setWantsPaste(true)}
              >
                Paste a token instead
              </Button>
            )}
            {showsPaste && (
              <>
                <ol className="list-decimal space-y-1 pl-4 text-muted-foreground">
                  <li>
                    Sign in to Resource Management and open the <code>/face-attendance/live</code>{" "}
                    page.
                  </li>
                  <li>Press F12, open Network, then reload the page.</li>
                  <li>
                    Click the request starting with <code>live?date=</code>.
                  </li>
                  <li>
                    Under Request Headers, copy the <code>Authorization</code> value.
                  </li>
                </ol>
                <div className="space-y-1.5">
                  <Label htmlFor="rm-token">Token</Label>
                  <Input
                    id="rm-token"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder="Bearer ..."
                  />
                </div>
                {(needsEmployeeId || extension === "needs-employee-id") && (
                  <div className="space-y-1.5">
                    <Label htmlFor="rm-employee-id">Employee ID</Label>
                    <Input
                      id="rm-employee-id"
                      inputMode="numeric"
                      autoComplete="off"
                      value={employeeId}
                      onChange={(e) => setEmployeeId(e.target.value)}
                    />
                  </div>
                )}
                {error && (
                  <p role="alert" className="text-destructive">
                    {error}
                  </p>
                )}
                <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
                  This token opens your whole Resource Management account until it expires. Only
                  paste your own, on your own device. TimeWise uses it only to read today&apos;s
                  punches.
                </p>
                <Button
                  type="submit"
                  variant={extension === "missing" ? "default" : "outline"}
                  className="w-full"
                  disabled={isBusy || !token.trim()}
                >
                  {isBusy ? "Connecting..." : "Connect"}
                </Button>
              </>
            )}
          </form>
        )}
      </SidePanel>
    </>
  );
}
