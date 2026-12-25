import { ButtonHTMLAttributes, forwardRef } from "react";

import { cn } from "@/lib/utils";

/** A plain text button for the header. */
export const NavButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(
  ({ className, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      className={cn(
        "inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded font-mono text-[0.8rem] underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
      {...props}
    />
  )
);
NavButton.displayName = "NavButton";
