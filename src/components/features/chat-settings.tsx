"use client";

import { useEffect, useState } from "react";

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Icons } from "@/components/ui/icons";
import type { useNotifications } from "@/hooks/use-notifications";
import { isSoundOn, playSound, setSoundOn } from "@/lib/chat-sound";

/** Whether this browser shows notifications and makes a sound for new messages. */
export function ChatSettings({
  notifications: { status, turnOn, turnOff },
}: {
  notifications: ReturnType<typeof useNotifications>;
}) {
  const [hasSound, setHasSound] = useState(true);
  useEffect(() => void isSoundOn().then(setHasSound), []);

  const changeSound = (isOn: boolean) => {
    setHasSound(isOn);
    void setSoundOn(isOn);
    if (isOn) void playSound(); // So you know what to listen for
  };

  const isOn = status === "on";
  const Icon = isOn || hasSound ? Icons.Bell : Icons.BellOff;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Notifications and sound"
        title="Notifications and sound"
        className="flex h-10 w-10 flex-none items-center justify-center rounded-full border outline-none hover:border-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon className="h-5 w-5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuCheckboxItem checked={hasSound} onCheckedChange={changeSound}>
          Sound for new messages
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={isOn}
          disabled={status === "loading" || status === "unsupported" || status === "blocked"}
          onCheckedChange={() => void (isOn ? turnOff() : turnOn())}
        >
          Notifications in other windows
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
