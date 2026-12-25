"use client";

import { format } from "date-fns";
import { FormEvent, useEffect, useState } from "react";

import { ConnectGuide } from "@/components/features/connect-guide";
import { NavButton } from "@/components/features/nav-button";
import { SidePanel } from "@/components/features/side-panel";
import { Button } from "@/components/ui/button";
import { Icons } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { useAttendanceSync } from "@/hooks/use-attendance-sync";
import { cn } from "@/lib/utils";

type Sync = ReturnType<typeof useAttendanceSync>;

const CONNECT_ERRORS: Record<string, string> = {
  "invalid-token": "That doesn't look like a token. Copy the whole Authorization value.",
  "needs-employee-id":
    "Enter your employee ID too. It's the employeeId number in the same request.",
  rejected: "Resource Management didn't accept this token. Copy a fresh one and try again.",
  error: "Couldn't reach Resource Management. Try again in a minute.",
  disabled: "Attendance sync is turned off.",
  "signed-out":
    "You're not signed in to Resource Management yet. Sign in there first, then connect.",
};

const BUTTONS: Record<string, { text: string; short: string; dot: string | null }> = {
  connected: { text: "Synced", short: "Synced", dot: "bg-green-500" },
  error: { text: "Sync issue", short: "Sync issue", dot: "bg-amber-500" },
  expired: { text: "Reconnect attendance", short: "Reconnect", dot: null },
  disconnected: { text: "Connect attendance", short: "Connect", dot: null },
};

/** Send people a link that ends in this to open the panel straight away. */
const CONNECT_HASH = "#connect";
/** Set while the page is loaded again to look for the extension. */
const CHECK_KEY = "timewise_extension_check";

export function AttendanceSync({
  sync,
  open,
  onOpenChange,
}: {
  sync: Sync;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [wasChecked, setWasChecked] = useState(false);
  const [wantsGuide, setWantsGuide] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (sessionStorage.getItem(CHECK_KEY)) {
      sessionStorage.removeItem(CHECK_KEY);
      setWasChecked(true);
      onOpenChange(true);
    }
    const openFromLink = () => {
      const { hash, pathname, search } = window.location;
      if (hash !== CONNECT_HASH) return;
      window.history.replaceState(null, "", pathname + search);
      onOpenChange(true);
    };
    openFromLink();
    window.addEventListener("hashchange", openFromLink);
    return () => window.removeEventListener("hashchange", openFromLink);
  }, [onOpenChange]);

  const { status, today, updatedAt, extension, hasExtension, canRunExtension, signInUrl } = sync;
  if (status === "loading" || status === "disabled") return null;

  const checkExtension = () => {
    // The extension only reaches pages that are loaded after it was added
    sessionStorage.setItem(CHECK_KEY, "true");
    window.location.reload();
  };

  const handleDisconnect = async () => {
    setIsBusy(true);
    await sync.disconnect();
    setIsBusy(false);
  };

  const isLinked = status === "connected" || status === "error";
  const canUseGuide = hasExtension || (canRunExtension && signInUrl !== null);
  const { text, short, dot } = BUTTONS[status];

  const guide = (
    <ConnectGuide
      extension={extension}
      signInUrl={signInUrl}
      // A refused token from the extension means that sign-in ran out
      problem={CONNECT_ERRORS[extension === "rejected" ? "signed-out" : extension]}
      wasChecked={wasChecked}
      onCheck={checkExtension}
      onConnect={sync.connectWithExtension}
    />
  );
  const tokenForm = <TokenForm sync={sync} />;

  return (
    <>
      <NavButton
        aria-label={text}
        data-tour={status === "connected" ? "synced" : "sync"}
        onClick={() => onOpenChange(true)}
        className={cn(
          !isLinked &&
            "min-h-8 rounded-full bg-sand px-2.5 font-semibold text-black hover:bg-sand/85 hover:no-underline sm:px-3.5"
        )}
      >
        {dot && <span aria-hidden className={cn("h-2 w-2 rounded-full", dot)} />}
        <span className="sm:hidden">{short}</span>
        <span className="hidden sm:inline">{text}</span>
      </NavButton>

      <SidePanel
        open={open}
        onOpenChange={onOpenChange}
        title={isLinked ? "Attendance sync" : "Connect your attendance"}
        description={
          isLinked
            ? "Your punches come from Resource Management and refresh every minute."
            : "TimeWise then fills in your punches and breaks for you. You only set this up once."
        }
      >
        {isLinked ? (
          <div className="space-y-4 text-sm">
            <div className="space-y-1 border-y py-4">
              <p className="flex items-center gap-2 text-base font-semibold">
                <Icons.CheckCircle className="h-5 w-5 flex-none text-green-600 dark:text-green-500" />
                {today?.employeeName
                  ? `You're connected, ${today.employeeName}`
                  : "You're connected"}
              </p>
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
            {!hasExtension && canUseGuide && (
              <div className="space-y-4 border-t pt-5">
                <p>
                  The token you pasted runs out after a while. With the browser extension, TimeWise
                  reconnects by itself.
                </p>
                {wantsGuide || wasChecked ? (
                  guide
                ) : (
                  <Button variant="outline" onClick={() => setWantsGuide(true)}>
                    Set up the extension
                  </Button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-6 text-sm">
            {status === "expired" && (
              <p role="alert" className="rounded-xl border border-destructive p-4">
                Your sign-in ran out, so your punches have stopped. Connect again below.
              </p>
            )}
            {canUseGuide ? (
              <>
                {guide}
                <details className="border-t pt-4" open={extension === "needs-employee-id"}>
                  <summary className="cursor-pointer font-medium underline-offset-4 hover:underline">
                    Can&apos;t add extensions? Paste a token instead
                  </summary>
                  <div className="pt-4">{tokenForm}</div>
                </details>
              </>
            ) : (
              <>
                {!canRunExtension && signInUrl && (
                  <div className="space-y-1 rounded-xl border p-4">
                    <p className="text-base font-semibold">
                      Use Chrome, Edge or Brave on a computer.
                    </p>
                    <p>
                      Open TimeWise there and press <strong>Connect attendance</strong>. The
                      extension it needs doesn&apos;t work on phones, or in Firefox and Safari. You
                      can also paste a token below.
                    </p>
                  </div>
                )}
                {tokenForm}
              </>
            )}
          </div>
        )}
      </SidePanel>
    </>
  );
}

/** For people who can't use the extension. */
function TokenForm({ sync }: { sync: Sync }) {
  const [token, setToken] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [needsEmployeeId, setNeedsEmployeeId] = useState(sync.extension === "needs-employee-id");

  const handleConnect = async (event: FormEvent) => {
    event.preventDefault();
    setIsBusy(true);
    setError(null);
    const result = await sync.connect(token, employeeId);
    if (result === "connected") return; // The panel shows that instead
    setIsBusy(false);
    if (result === "needs-employee-id") setNeedsEmployeeId(true);
    setError(CONNECT_ERRORS[result]);
  };

  return (
    <form onSubmit={handleConnect} className="space-y-4">
      <ol className="list-decimal space-y-1 pl-4 text-muted-foreground">
        <li>
          Sign in to Resource Management and open the <code>/face-attendance/live</code> page.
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
      {(needsEmployeeId || sync.extension === "needs-employee-id") && (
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
        This token opens your whole Resource Management account until it expires. Only paste your
        own, on your own device. TimeWise uses it only to read today&apos;s punches.
      </p>
      <Button type="submit" className="w-full" disabled={isBusy || !token.trim()}>
        {isBusy ? "Connecting..." : "Connect"}
      </Button>
    </form>
  );
}
