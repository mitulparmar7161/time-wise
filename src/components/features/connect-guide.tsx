import { ReactNode, useState } from "react";

import { Button } from "@/components/ui/button";
import { Icons } from "@/components/ui/icons";
import type { ExtensionStatus } from "@/hooks/use-attendance-sync";
import { cn } from "@/lib/utils";

const EXTENSIONS_PAGE = "chrome://extensions";
const STEPS = ["Download", "Add to browser", "Sign in"];

function howToUnzip() {
  const { userAgent } = navigator;
  if (/Windows/.test(userAgent)) return "right-click it and choose Extract All";
  if (/Macintosh/.test(userAgent)) return "double-click it";
  return "right-click it and choose Extract";
}

function Task({ number, children }: { number: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-foreground text-sm font-semibold text-background"
      >
        {number}
      </span>
      <div className="min-w-0 flex-1 space-y-2.5 pt-0.5">{children}</div>
    </li>
  );
}

/** Shows what to look for at the top of the browser's extensions page. */
function ExtensionsPicture({ shows }: { shows: "developer-mode" | "load-unpacked" }) {
  const isLast = shows === "load-unpacked";
  const marked = "ring-2 ring-sand ring-offset-2 ring-offset-background";
  return (
    <div
      aria-hidden
      className="select-none overflow-hidden rounded-xl border bg-background p-3 text-xs"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium">Extensions</span>
        <span className={cn("flex items-center gap-2 rounded px-1", !isLast && marked)}>
          Developer mode
          <span className="flex h-3.5 w-6 justify-end rounded-full bg-foreground p-0.5">
            <span className="h-2.5 w-2.5 rounded-full bg-background" />
          </span>
        </span>
      </div>
      {isLast && (
        <div className="mt-3 flex gap-2 whitespace-nowrap p-0.5">
          <span className={cn("rounded-full border px-2.5 py-1 font-medium", marked)}>
            Load unpacked
          </span>
          <span className="min-w-0 truncate rounded-full border px-2.5 py-1 text-muted-foreground">
            Pack extension
          </span>
        </div>
      )}
    </div>
  );
}

function Progress({ step }: { step: number }) {
  return (
    <ol className="flex gap-2">
      {STEPS.map((name, i) => (
        <li
          key={name}
          aria-current={i === step ? "step" : undefined}
          className={cn(
            "min-w-0 flex-1 border-t-4 pt-2 text-xs leading-tight sm:text-sm",
            i <= step ? "border-sand" : "border-border text-muted-foreground",
            i === step && "font-semibold"
          )}
        >
          Step {i + 1}
          <span className="block">
            {name}
            {i < step && <span className="sr-only">, done</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Sets up the browser extension one step at a time, and checks that it's there. */
export function ConnectGuide({
  extension,
  signInUrl,
  problem,
  wasChecked,
  onCheck,
  onConnect,
}: {
  extension: ExtensionStatus;
  /** Where people sign in to Resource Management. */
  signInUrl: string | null;
  problem: string | undefined;
  /** They said the extension was added, and the page was loaded again to look for it. */
  wasChecked: boolean;
  onCheck: () => void;
  onConnect: () => void;
}) {
  const hasExtension = extension !== "missing";
  const [isDownloaded, setIsDownloaded] = useState(false);
  const [setupStep, setSetupStep] = useState(wasChecked ? 1 : 0);
  const [isCopied, setIsCopied] = useState(false);
  const step = hasExtension ? 2 : setupStep;

  // Websites aren't allowed to open this page, so people paste its address themselves
  const copyAddress = async () => {
    await navigator.clipboard.writeText(EXTENSIONS_PAGE).catch(() => {});
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };

  return (
    <section aria-label="Connect your attendance" className="space-y-6 text-sm">
      <Progress step={step} />

      {step === 0 && (
        <>
          <p>
            TimeWise needs a small extension in your browser. It connects you by itself, so you
            never have to copy anything.
          </p>
          <ol className="space-y-6">
            <Task number={1}>
              <p className="text-base font-medium">Download the extension.</p>
              <Button asChild size="lg" className="w-full">
                <a href="/api/extension" download onClick={() => setIsDownloaded(true)}>
                  Download the extension
                </a>
              </Button>
            </Task>
            <Task number={2}>
              <p className="text-base font-medium">Unzip it.</p>
              <p>
                Find <code>timewise-extension.zip</code> in your Downloads folder, then{" "}
                {howToUnzip()}. You get a folder called <code>timewise-extension</code>. Keep it,
                because the extension runs from it.
              </p>
            </Task>
          </ol>
          <Button
            type="button"
            size="lg"
            variant={isDownloaded ? "default" : "outline"}
            className="w-full"
            onClick={() => setSetupStep(1)}
          >
            Next: add it to your browser
          </Button>
        </>
      )}

      {step === 1 && (
        <>
          {wasChecked && (
            <div role="alert" className="space-y-1 rounded-xl border border-destructive p-4">
              <p className="font-semibold">TimeWise can&apos;t see the extension yet.</p>
              <p>
                On the extensions page, look for a card called{" "}
                <strong>TimeWise Attendance Sync</strong>. If it&apos;s there, turn its switch on.
                If it isn&apos;t, do the steps below again and choose the unzipped folder, not the
                zip file.
              </p>
            </div>
          )}
          <ol className="space-y-6">
            <Task number={1}>
              <p className="text-base font-medium">Open your browser&apos;s extensions page.</p>
              <p>Copy this address, paste it into a new tab and press Enter.</p>
              <div className="flex flex-wrap items-center gap-2">
                <code className="rounded-lg border px-3 py-2">{EXTENSIONS_PAGE}</code>
                <Button type="button" variant="outline" size="sm" onClick={copyAddress}>
                  {isCopied ? "Copied" : "Copy the address"}
                </Button>
              </div>
            </Task>
            <Task number={2}>
              <p className="text-base font-medium">Turn on Developer mode.</p>
              <p>In Chrome it&apos;s at the top right. In Edge it&apos;s on the left.</p>
              <ExtensionsPicture shows="developer-mode" />
            </Task>
            <Task number={3}>
              <p className="text-base font-medium">Click Load unpacked.</p>
              <p>
                Then choose the <code>timewise-extension</code> folder you unzipped.
              </p>
              <ExtensionsPicture shows="load-unpacked" />
            </Task>
            <Task number={4}>
              <p className="text-base font-medium">Come back to this tab.</p>
              <Button type="button" size="lg" className="w-full" onClick={onCheck}>
                I&apos;ve added it
              </Button>
            </Task>
          </ol>
          <Button type="button" variant="ghost" onClick={() => setSetupStep(0)}>
            Back to the download
          </Button>
        </>
      )}

      {step === 2 && (
        <>
          <p className="flex items-center gap-2 text-base font-medium">
            <Icons.CheckCircle className="h-5 w-5 flex-none text-green-600 dark:text-green-500" />
            The extension is on.
          </p>
          {problem && (
            <p role="alert" className="rounded-xl border border-destructive p-4">
              {problem}
            </p>
          )}
          <ol className="space-y-6">
            <Task number={1}>
              <p className="text-base font-medium">Sign in to Resource Management.</p>
              <p>Use this browser and your company account.</p>
              {signInUrl && (
                <Button asChild variant="outline" size="lg" className="w-full">
                  <a href={signInUrl} target="_blank" rel="noopener noreferrer">
                    Open Resource Management
                  </a>
                </Button>
              )}
            </Task>
            <Task number={2}>
              <p className="text-base font-medium">Come back to this tab.</p>
              <p>It connects by itself. If nothing happens, press this button.</p>
              <Button
                type="button"
                size="lg"
                className="w-full"
                onClick={onConnect}
                disabled={extension === "connecting"}
              >
                {extension === "connecting" ? "Connecting..." : "Connect now"}
              </Button>
            </Task>
          </ol>
        </>
      )}

      <p className="text-xs text-muted-foreground">
        The extension passes your Resource Management sign-in to TimeWise, which uses it only to
        read today&apos;s punches.
      </p>
    </section>
  );
}
