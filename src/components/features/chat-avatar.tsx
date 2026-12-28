import { format } from "date-fns";

import { Icons } from "@/components/ui/icons";
import { BoardMember, BoardState, describeUpdate } from "@/lib/team-board";
import { cn } from "@/lib/utils";

const DOTS: Record<BoardState, { className: string; label: string }> = {
  working: { className: "bg-green-500", label: "Working" },
  break: { className: "bg-amber-400", label: "On a break" },
  done: { className: "bg-muted-foreground", label: "Done for today" },
  none: { className: "bg-muted-foreground", label: "No time shared today" },
};

/** For example "Working, done by 6:30 PM". */
export function describePerson({ update }: BoardMember) {
  const { state, doneBy } = describeUpdate(update, new Date());
  const { label } = DOTS[state];
  return state === "working" && doneBy ? `${label}, done by ${format(doneBy, "h:mm a")}` : label;
}

/** Black or white, whichever is easier to read on a colour like "#3f74c8". */
function getTextColor(color: string) {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(color.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000" : "#fff";
}

const getInitials = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0].toUpperCase())
    .join("");

/** Someone's initials in the colour of their sand, with a dot for what they're doing. */
export function Avatar({
  name,
  member,
  isSmall = false,
}: {
  name: string;
  /** Missing for someone who has left the team. */
  member: BoardMember | undefined;
  /** For beside a message, without the dot. */
  isSmall?: boolean;
}) {
  const dot = member && !isSmall && DOTS[describeUpdate(member.update, new Date()).state];
  const color = member?.look.color ?? "#5b6b80";
  return (
    <span aria-hidden className={cn("relative block flex-none", isSmall ? "h-8 w-8" : "h-10 w-10")}>
      <span
        className={cn(
          "flex h-full w-full items-center justify-center rounded-full font-semibold leading-none",
          isSmall ? "text-xs" : "text-sm"
        )}
        style={{ background: color, color: getTextColor(color) }}
      >
        {getInitials(name)}
      </span>
      {dot && (
        <span
          title={dot.label}
          className={cn(
            "absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-background",
            dot.className
          )}
        />
      )}
    </span>
  );
}

export function TeamAvatar() {
  return (
    <span
      aria-hidden
      className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-primary text-primary-foreground"
    >
      <Icons.Users className="h-5 w-5" />
    </span>
  );
}
