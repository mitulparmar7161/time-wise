import type { LucideIcon } from "lucide-react";
import { ButtonHTMLAttributes, forwardRef, ReactNode } from "react";

import { cn } from "@/lib/utils";

const TONES = {
  plain: "border bg-background hover:border-foreground",
  /** For what's worth doing first. */
  strong: "bg-primary text-primary-foreground hover:bg-primary/85",
  /** For what TimeWise can't do its work without. */
  orange: "bg-sand text-black hover:bg-sand/85",
};

const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement>;

/** One of the main features in the header. On phones they share a row of their own. */
export function FeatureButton({
  icon: Icon,
  label,
  shortLabel = label,
  tone = "plain",
  children,
  className,
  ...props
}: ButtonProps & {
  icon: LucideIcon;
  label: string;
  /** For screens where the full one doesn't fit. */
  shortLabel?: string;
  tone?: keyof typeof TONES;
  /** After the label. */
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      className={cn(
        "inline-flex h-10 min-w-0 flex-auto items-center justify-center gap-2 whitespace-nowrap rounded-full px-2.5 text-sm font-semibold min-[412px]:px-3 sm:flex-none sm:px-4",
        TONES[tone],
        FOCUS,
        className
      )}
      {...props}
    >
      <Icon aria-hidden className="h-[1.125rem] w-[1.125rem] flex-none max-[389px]:hidden" />
      <span className="truncate lg:hidden">{shortLabel}</span>
      <span className="hidden lg:inline">{label}</span>
      {children}
    </button>
  );
}

/** For what's not used every day. Only an icon, until there's room for the label. */
export const HelperButton = forwardRef<
  HTMLButtonElement,
  ButtonProps & { icon: LucideIcon; label: string }
>(({ icon: Icon, label, className, ...props }, ref) => (
  <button
    ref={ref}
    type="button"
    aria-label={label}
    title={label}
    className={cn(
      "inline-flex h-10 min-w-10 flex-none items-center justify-center gap-1.5 rounded-full text-sm font-medium hover:bg-muted xl:px-3",
      FOCUS,
      className
    )}
    {...props}
  >
    <Icon aria-hidden className="h-5 w-5 flex-none" />
    <span className="hidden xl:inline">{label}</span>
  </button>
));
HelperButton.displayName = "HelperButton";
