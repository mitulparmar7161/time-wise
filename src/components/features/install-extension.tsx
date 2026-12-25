import { ReactNode, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const EXTENSIONS_PAGE = "chrome://extensions";

const reload = () => window.location.reload();

function Step({ number, children }: { number: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-muted text-xs font-semibold"
      >
        {number}
      </span>
      <div className="min-w-0 flex-1 space-y-2 pt-0.5">{children}</div>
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

/** The browser extension as a download, with the steps to install it. */
export function InstallExtension() {
  const [isCopied, setIsCopied] = useState(false);

  // Websites aren't allowed to open this page, so people paste its address themselves
  const copyAddress = async () => {
    await navigator.clipboard.writeText(EXTENSIONS_PAGE).catch(() => {});
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };

  return (
    <section aria-label="Install the browser extension" className="space-y-4 text-sm">
      <div className="space-y-1">
        <h3 className="font-semibold">Install the browser extension</h3>
        <p className="text-muted-foreground">
          It connects TimeWise for you, so you never copy a token. It works in Chrome, Edge and
          Brave on a computer.
        </p>
        <p className="text-muted-foreground">
          It passes your Resource Management sign-in to TimeWise, which uses it only to read
          today&apos;s punches.
        </p>
      </div>

      <ol className="space-y-4">
        <Step number={1}>
          <p>Download the zip file.</p>
          <Button asChild className="w-full">
            <a href="/api/extension" download>
              Download the extension
            </a>
          </Button>
        </Step>
        <Step number={2}>
          <p>
            Unzip it. On Windows, right-click it and choose <strong>Extract All</strong>. On a Mac,
            double-click it. Keep the folder, because the extension runs from it.
          </p>
        </Step>
        <Step number={3}>
          <p>
            Open <code>{EXTENSIONS_PAGE}</code> in a new tab and turn on{" "}
            <strong>Developer mode</strong>. In Chrome it&apos;s at the top right.
          </p>
          <ExtensionsPicture shows="developer-mode" />
          <Button type="button" variant="outline" size="sm" onClick={copyAddress}>
            {isCopied ? "Copied" : "Copy the address"}
          </Button>
        </Step>
        <Step number={4}>
          <p>
            Click <strong>Load unpacked</strong> and choose the <code>timewise-extension</code>{" "}
            folder.
          </p>
          <ExtensionsPicture shows="load-unpacked" />
        </Step>
        <Step number={5}>
          <p>
            Sign in to Resource Management in this browser, then reload TimeWise. It connects by
            itself.
          </p>
          <Button type="button" variant="outline" size="sm" onClick={reload}>
            Reload this page
          </Button>
        </Step>
      </ol>
    </section>
  );
}
