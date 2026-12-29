"use client";

import { useTheme } from "next-themes";
import * as React from "react";

import { HelperButton } from "@/components/features/header-buttons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Icons } from "@/components/ui/icons";
import { countUse } from "@/lib/usage";

export function ThemeToggle() {
  const { setTheme } = useTheme();
  const choose = (theme: string) => {
    countUse("theme");
    setTheme(theme);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <HelperButton icon={Icons.SunMoon} label="Theme" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => choose("light")}>Light</DropdownMenuItem>
        <DropdownMenuItem onClick={() => choose("dark")}>Dark</DropdownMenuItem>
        <DropdownMenuItem onClick={() => choose("system")}>System</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
