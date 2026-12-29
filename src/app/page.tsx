"use client";

import {
  differenceInHours,
  differenceInMilliseconds,
  differenceInMinutes,
  format,
  isValid,
  set,
  subDays,
} from "date-fns";
import { useCallback, useEffect, useMemo, useState } from "react";

import { AboutSheet } from "@/components/features/about-sheet";
import { AttendanceSync } from "@/components/features/attendance-sync";
import { ChatButton, ChatPanel, ChatTarget } from "@/components/features/chat";
import { ComebackDialog } from "@/components/features/comeback-dialog";
import { DayView } from "@/components/features/day-view";
// import { MewurkLogs } from "@/components/features/mewurk-logs";
import { HelperButton } from "@/components/features/header-buttons";
import { SetupCard } from "@/components/features/setup-card";
import { getTeammates, TeamBoardButton, TeamClocks } from "@/components/features/team-board";
import {
  AddKind,
  isNewInvite,
  TeamBoardDialog,
  useInvite,
} from "@/components/features/team-board-dialog";
import { Tour } from "@/components/features/tour";
import { WelcomeDialog } from "@/components/features/welcome-dialog";
import { ThemeToggle } from "@/components/theme-toggle";
// import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Icons } from "@/components/ui/icons";
import { useAttendanceSync } from "@/hooks/use-attendance-sync";
import { useChatNotices } from "@/hooks/use-chat-notices";
import { useLocalStorage } from "@/hooks/use-local-storage";
import { useTeamBoard } from "@/hooks/use-team-board";
import { useToast } from "@/hooks/use-toast";
import { toSession } from "@/lib/attendance";
import { IS_CHAT_SHOWN } from "@/lib/chat";
import { toBoardUpdate } from "@/lib/team-board";
import { countUse } from "@/lib/usage";
const APP_SETTINGS_KEY = "timewiseSettings";
const APP_SESSION_KEY = "timewiseSession";
const COMEBACK_KEY = "timewise_seen_comeback";
/** How long the popup waits to learn which features are on, so it never turns up late. */
const COMEBACK_WAIT_MS = 1500;
const TOUR_KEY = "timewise_seen_tour";
const TOUR_DELAY_MS = 800;

const DEFAULT_FULL_DAY = { hours: 8, minutes: 15 };
const DEFAULT_HALF_DAY = { hours: 4, minutes: 15 };
// Bump when the defaults above change, so browsers holding the old default get updated once.
const SETTINGS_VERSION = 2;

// The standard half day is 4h 15m, not half of 8h 15m. Custom full days are simply halved.
const getHalfDay = (fullHours: number, fullMinutes: number) => {
  if (fullHours === DEFAULT_FULL_DAY.hours && fullMinutes === DEFAULT_FULL_DAY.minutes) {
    return DEFAULT_HALF_DAY;
  }
  const totalMinutes = Math.round((fullHours * 60 + fullMinutes) / 2);
  return { hours: Math.floor(totalMinutes / 60), minutes: totalMinutes % 60 };
};

import { LogEntry } from "@/hooks/use-time-tracking";

interface AppSettings {
  fullDayHours: string;
  fullDayMinutes: string;
  apiKey: string;
  version?: number; // Missing in settings saved before the 8h 15m default
}

interface SessionState {
  sessionDate: string;
  startTime: string;
  totalBreakMinutes: number; // Kept for backward compatibility/reference if needed, but primary is Ms now
  totalBreakMs: number;
  isOnBreak: boolean;
  breakStartTime: string | null;
  logs: LogEntry[];
}

export default function Home() {
  const { toast } = useToast();
  const [isClient, setIsClient] = useState(false);

  const [settings, setSettings] = useLocalStorage<AppSettings>(APP_SETTINGS_KEY, {
    fullDayHours: String(DEFAULT_FULL_DAY.hours),
    fullDayMinutes: String(DEFAULT_FULL_DAY.minutes),
    apiKey: "",
    version: SETTINGS_VERSION,
  });

  const [sessionState, setSessionState] = useLocalStorage<SessionState>(APP_SESSION_KEY, {
    sessionDate: "",
    startTime: "",
    totalBreakMinutes: 0,
    totalBreakMs: 0,
    isOnBreak: false,
    breakStartTime: null,
    logs: [],
  });

  const [activeDuration, setActiveDuration] = useState({
    ...DEFAULT_FULL_DAY,
    mode: "full" as "full" | "half",
  });

  const [isWelcomeDialogOpen, setIsWelcomeDialogOpen] = useState(false);
  const [isComebackDue, setIsComebackDue] = useState(false);
  const [hasWaited, setHasWaited] = useState(false);
  useEffect(() => {
    const timeout = setTimeout(() => setHasWaited(true), COMEBACK_WAIT_MS);
    return () => clearTimeout(timeout);
  }, []);
  const [currentTime, setCurrentTime] = useState(new Date());

  // With punches from Resource Management the dashboard shows those. Otherwise it shows the manual
  // session, which is left untouched while synced.
  const attendanceSync = useAttendanceSync();
  const { today: syncedToday } = attendanceSync;
  const syncedSession = useMemo(() => syncedToday && toSession(syncedToday), [syncedToday]);
  const isSynced = Boolean(syncedSession);
  const isConnected = attendanceSync.status === "connected";
  useEffect(() => {
    if (isConnected) countUse("synced");
  }, [isConnected]);
  const session = syncedSession ?? sessionState;

  const requiredMinutes = isSynced ? syncedToday?.requiredMinutes : null;
  const fullDay = {
    hours: requiredMinutes
      ? Math.floor(requiredMinutes / 60)
      : parseInt(settings.fullDayHours, 10) || 0,
    minutes: requiredMinutes ? requiredMinutes % 60 : parseInt(settings.fullDayMinutes, 10) || 0,
  };
  const syncedDay =
    activeDuration.mode === "half" ? getHalfDay(fullDay.hours, fullDay.minutes) : fullDay;
  const { hours: workingHours, minutes: workingMinutes } = isSynced ? syncedDay : activeDuration;

  // The manual session starts by itself when the app opens, so while attendance is connected only
  // real punches are shared with the team.
  const isSyncLinked = attendanceSync.status === "connected" || attendanceSync.status === "error";
  const isSharable =
    isSynced || attendanceSync.status === "disconnected" || attendanceSync.status === "disabled";
  const teamBoard = useTeamBoard(
    isSharable
      ? toBoardUpdate(session, workingHours * 60 + workingMinutes, isSynced ? "sync" : "manual")
      : null,
    isConnected
  );
  const [isTeamBoardOpen, setIsTeamBoardOpen] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatTarget, setChatTarget] = useState<ChatTarget | null>(null);
  const forgetChatTarget = useCallback(() => setChatTarget(null), []);
  const openChat = (teamId: string, chat: string | null) => {
    setChatTarget(chat ? { teamId, chat } : null);
    if (teamId !== teamBoard.team?.id) teamBoard.showTeam(teamId);
    setIsChatOpen(true);
  };
  const unread = useChatNotices(teamBoard, isChatOpen, openChat);
  const [isTourOpen, setIsTourOpen] = useState(false);
  const [isSyncOpen, setIsSyncOpen] = useState(false);
  const [addKind, setAddKind] = useState<AddKind>("create");
  const openTeamBoard = (kind: AddKind = "create") => {
    countUse("team-board");
    setAddKind(kind);
    setIsTeamBoardOpen(true);
  };
  /** The teammate whose sand clock is in front, or null for your own. */
  const [viewedKey, setViewedKey] = useState<string | null>(null);
  const view = useCallback((key: string | null) => {
    if (key) countUse("teammate-clock");
    setViewedKey(key);
  }, []);
  const teammates = getTeammates(teamBoard, currentTime);
  const viewed = teammates.find(({ key }) => key === viewedKey) ?? null;
  const invite = useInvite();
  const hasNewInvite =
    (teamBoard.status === "out" || teamBoard.status === "in") &&
    isNewInvite(invite.code, teamBoard);
  useEffect(() => {
    if (hasNewInvite) setIsTeamBoardOpen(true);
  }, [hasNewInvite, invite]);

  const hasTeamBoard = teamBoard.status !== "loading" && teamBoard.status !== "disabled";
  const isComplete =
    isClient && teamBoard.status !== "loading" && attendanceSync.status !== "loading";

  // The tour starts by itself once, when the page is complete and nothing else is open
  const isReadyForTour =
    isComplete && !isComebackDue && !isTeamBoardOpen && !isSyncOpen && !isChatOpen;
  useEffect(() => {
    if (!isReadyForTour || localStorage.getItem(TOUR_KEY)) return;
    const timeout = setTimeout(() => {
      if (!document.querySelector("[role=dialog]")) setIsTourOpen(true);
    }, TOUR_DELAY_MS);
    return () => clearTimeout(timeout);
  }, [isReadyForTour]);

  const handleTourChange = (open: boolean) => {
    setIsTourOpen(open);
    if (!open) localStorage.setItem(TOUR_KEY, "true");
  };

  // Mewurk integration disabled: the company no longer uses Mewurk.
  // const mewurkLogsTab = useMemo(
  //   () => (
  //     <MewurkLogs
  //       targetHours={Number(settings.fullDayHours) || 8}
  //       targetMinutes={Number(settings.fullDayMinutes) || 0}
  //       onSettingsChange={(hours, minutes) => {
  //         setSettings((prev) => ({
  //           ...prev,
  //           fullDayHours: hours,
  //           fullDayMinutes: minutes,
  //         }));
  //         toast({ title: "Updated", description: "Work duration settings updated." });
  //       }}
  //     />
  //   ),
  //   [settings.fullDayHours, settings.fullDayMinutes, setSettings, toast]
  // );

  useEffect(() => {
    setIsClient(true);

    const todayStr = format(new Date(), "yyyy-MM-dd");

    // Migration: the old 8h 0m default was saved on every visit, so move it to the new default once
    if (settings.version !== SETTINGS_VERSION) {
      const hasOldDefault =
        Number(settings.fullDayHours) === 8 && Number(settings.fullDayMinutes) === 0;
      setSettings((prev) => ({
        ...prev,
        ...(hasOldDefault && {
          fullDayHours: String(DEFAULT_FULL_DAY.hours),
          fullDayMinutes: String(DEFAULT_FULL_DAY.minutes),
        }),
        version: SETTINGS_VERSION,
      }));
    }

    // Migration: ensure logs exists
    const newState = { ...sessionState };
    let hasChanges = false;

    if (!newState.logs) {
      newState.logs = [];
      hasChanges = true;
    }

    // Migration: ensure totalBreakMs exists
    if (newState.totalBreakMs === undefined) {
      newState.totalBreakMs = (newState.totalBreakMinutes || 0) * 60 * 1000;
      hasChanges = true;
    }

    if (hasChanges) {
      setSessionState(newState);
    }

    if (sessionState.sessionDate !== todayStr) {
      if (!sessionState.startTime) {
        startNewSession(); // Initialize
      }
    }

    // One-time notice about the new version
    if (!localStorage.getItem(COMEBACK_KEY)) {
      setIsComebackDue(true);
    }
  }, []); // Run once on mount

  const handleComebackChange = (open: boolean) => {
    setIsComebackDue(open);
    if (!open) {
      localStorage.setItem(COMEBACK_KEY, "true");
    }
  };

  useEffect(() => {
    const fullHours = parseInt(settings.fullDayHours, 10) || 0;
    const fullMinutes = parseInt(settings.fullDayMinutes, 10) || 0;
    setActiveDuration({ hours: fullHours, minutes: fullMinutes, mode: "full" });
  }, [settings.fullDayHours, settings.fullDayMinutes]);

  useEffect(() => {
    const interval = setInterval(() => {
      const now = new Date();
      setCurrentTime(now);

      if (
        sessionState.startTime &&
        differenceInHours(now, new Date(sessionState.startTime)) >= 12
      ) {
        startNewSession();
      }
    }, 1000); // Update every second to allow real-time timer
    return () => clearInterval(interval);
  }, [sessionState.startTime]);

  const startNewSession = (startTime = new Date()) => {
    const todayStr = format(startTime, "yyyy-MM-dd");
    const newLog: LogEntry = {
      type: "punch-in",
      timestamp: startTime.toISOString(),
      message: "Punched In",
    };

    setSessionState({
      sessionDate: todayStr,
      startTime: startTime.toISOString(),
      totalBreakMinutes: 0,
      totalBreakMs: 0,
      isOnBreak: false,
      breakStartTime: null,
      logs: [newLog],
    });
  };

  const handleSaveSettings = () => {
    const hours = parseInt(settings.fullDayHours, 10) || 0;
    const minutes = parseInt(settings.fullDayMinutes, 10) || 0;

    setSettings((prev) => ({
      ...prev,
      fullDayHours: String(hours),
      fullDayMinutes: String(minutes),
    }));

    if (activeDuration.mode === "full") {
      setActiveDuration({ hours, minutes, mode: "full" });
    } else {
      setActiveDuration({ ...getHalfDay(hours, minutes), mode: "half" });
    }

    toast({
      title: "Settings Saved",
      description: "Your new settings have been saved.",
    });
    return true;
  };

  const {
    arrivalTime,
    completionTime,
    timeRemaining,
    overtime,
    progress,
    isWorkDayOver,
    isValid: isDurationValid,
    currentTotalBreakMs,
    workDoneMs,
  } = useMemo(() => {
    if (!isClient || !session.startTime)
      return {
        arrivalTime: null,
        completionTime: null,
        timeRemaining: 0,
        overtime: 0,
        progress: 0,
        isWorkDayOver: false,
        isValid: false,
        currentTotalBreakMs: 0,
        workDoneMs: 0,
      };

    if (isNaN(workingHours) || isNaN(workingMinutes)) {
      return {
        arrivalTime: null,
        completionTime: null,
        timeRemaining: 0,
        overtime: 0,
        progress: 0,
        isWorkDayOver: false,
        isValid: false,
        currentTotalBreakMs: 0,
        workDoneMs: 0,
      };
    }

    const arrivalTimeDate = new Date(session.startTime);
    if (!isValid(arrivalTimeDate)) {
      return {
        arrivalTime: null,
        completionTime: null,
        timeRemaining: 0,
        overtime: 0,
        progress: 0,
        isWorkDayOver: false,
        isValid: false,
        currentTotalBreakMs: 0,
        workDoneMs: 0,
      };
    }
    const workingMs = (workingHours * 60 + workingMinutes) * 60 * 1000;

    // Calculate current break duration if active
    let additionalBreakMs = 0;
    if (session.isOnBreak && session.breakStartTime) {
      additionalBreakMs = Math.max(
        0,
        currentTime.getTime() - new Date(session.breakStartTime).getTime()
      );
    }

    const totalBreakTimeMs = (session.totalBreakMs || 0) + additionalBreakMs;

    const completionTimeDate = new Date(arrivalTimeDate.getTime() + workingMs + totalBreakTimeMs);
    const timeRemainingMs = completionTimeDate.getTime() - currentTime.getTime();

    // Work done = Time elapsed since arrival - Total Break Time
    const elapsedMsSinceArrival = Math.max(0, currentTime.getTime() - arrivalTimeDate.getTime());
    const workDoneMs = elapsedMsSinceArrival - totalBreakTimeMs;

    let progressValue =
      workingMs > 0 ? Math.max(0, Math.min(100, (workDoneMs / workingMs) * 100)) : 0;
    if (timeRemainingMs <= 0) progressValue = 100;

    return {
      arrivalTime: arrivalTimeDate,
      completionTime: completionTimeDate,
      timeRemaining: Math.max(0, timeRemainingMs),
      overtime: timeRemainingMs < 0 ? Math.abs(timeRemainingMs) : 0,
      progress: progressValue,
      isWorkDayOver: timeRemainingMs <= 0,
      isValid: workingMs > 0,
      currentTotalBreakMs: totalBreakTimeMs,
      workDoneMs: Math.max(0, workDoneMs),
    };
  }, [
    workingHours,
    workingMinutes,
    currentTime,
    isClient,
    session.startTime,
    session.totalBreakMs,
    session.isOnBreak,
    session.breakStartTime,
  ]);

  const setWorkDuration = (mode: "full" | "half") => {
    const { hours: fullHours, minutes: fullMinutes } = fullDay;

    if (mode === "full") {
      setActiveDuration({
        hours: fullHours,
        minutes: fullMinutes,
        mode: "full",
      });
      toast({
        title: "Work Duration Updated",
        description: `Your workday is set to Full Day (${fullHours}h ${fullMinutes}m).`,
      });
    } else {
      // half
      const { hours: halfHours, minutes: halfMinutes } = getHalfDay(fullHours, fullMinutes);
      setActiveDuration({
        hours: halfHours,
        minutes: halfMinutes,
        mode: "half",
      });
      toast({
        title: "Work Duration Updated",
        description: `Your workday is set to Half Day (${halfHours}h ${halfMinutes}m).`,
      });
    }
  };

  const handleStartTimeChange = (newTime: string) => {
    const [hours, minutes] = newTime.split(":").map(Number);
    const now = new Date();
    let potentialStartTime = set(now, {
      hours,
      minutes,
      seconds: 0,
      milliseconds: 0,
    });

    if (potentialStartTime > now) {
      potentialStartTime = subDays(potentialStartTime, 1);
    }

    setSessionState((prev) => ({
      ...prev,
      startTime: potentialStartTime.toISOString(),
      logs:
        prev.logs && prev.logs.length > 0
          ? prev.logs.map((log, index) =>
              index === 0 && log.type === "punch-in"
                ? { ...log, timestamp: potentialStartTime.toISOString() }
                : log
            )
          : [
              {
                type: "punch-in",
                timestamp: potentialStartTime.toISOString(),
                message: "Punched In",
              },
            ],
    }));
  };

  const handleToggleBreak = () => {
    const now = new Date();
    if (sessionState.isOnBreak) {
      // End Break
      const breakStart = new Date(sessionState.breakStartTime!);
      const durationMs = Math.max(0, differenceInMilliseconds(now, breakStart));
      const durationMinutes = Math.floor(durationMs / 1000 / 60);

      const newLog: LogEntry = {
        type: "break-end",
        timestamp: now.toISOString(),
        message: `Break Ended (${durationMinutes}m)`,
      };

      setSessionState((prev) => ({
        ...prev,
        isOnBreak: false,
        breakStartTime: null,
        totalBreakMinutes: prev.totalBreakMinutes + durationMinutes,
        totalBreakMs: (prev.totalBreakMs || 0) + durationMs,
        logs: [...(prev.logs || []), newLog],
      }));
    } else {
      // Start Break
      countUse("break");
      const newLog: LogEntry = {
        type: "break-start",
        timestamp: now.toISOString(),
        message: "Break Started",
      };

      setSessionState((prev) => ({
        ...prev,
        isOnBreak: true,
        breakStartTime: now.toISOString(),
        logs: [...(prev.logs || []), newLog],
      }));
    }
  };

  const handleAddManualBreak = (minutes: number) => {
    countUse("break-adjust");
    const now = new Date();
    const durationMs = minutes * 60 * 1000;
    const isReduction = minutes < 0;

    const newLog: LogEntry = {
      type: "manual-break",
      timestamp: now.toISOString(),
      message: isReduction ? `Break Adjustment (${minutes}m)` : `Manual Break (+${minutes}m)`,
      durationMs: durationMs,
    };

    setSessionState((prev) => {
      // Prevent total from going below 0
      const currentTotalMs = prev.totalBreakMs || 0;
      const currentTotalMin = prev.totalBreakMinutes || 0;

      if (isReduction && currentTotalMs + durationMs < 0) {
        toast({
          title: "Cannot Reduce Break",
          description: "Break time cannot be negative.",
          variant: "destructive",
        });
        return prev;
      }

      toast({
        title: isReduction ? "Break Reduced" : "Break Added",
        description: `${isReduction ? "Removed" : "Added"} ${Math.abs(minutes)} minutes.`,
      });

      return {
        ...prev,
        totalBreakMinutes: Math.max(0, currentTotalMin + minutes),
        totalBreakMs: Math.max(0, currentTotalMs + durationMs),
        logs: [...(prev.logs || []), newLog],
      };
    });
  };

  if (!isClient) {
    return null;
  }

  return (
    <div className="relative isolate flex min-h-dvh w-full flex-col overflow-x-clip px-4 pb-3 pt-2 sm:px-7 sm:pt-3">
      <WelcomeDialog open={isWelcomeDialogOpen} onOpenChange={setIsWelcomeDialogOpen} />
      <ComebackDialog
        open={isComebackDue && (isComplete || hasWaited)}
        onOpenChange={handleComebackChange}
        hasTeamBoard={hasTeamBoard}
        hasSync={attendanceSync.status !== "disabled"}
      />

      <TeamBoardDialog
        board={teamBoard}
        now={currentTime}
        isSyncLinked={isSyncLinked}
        invite={hasNewInvite ? invite : { ...invite, code: "" }}
        startWith={addKind}
        open={isTeamBoardOpen && !isComebackDue}
        onOpenChange={setIsTeamBoardOpen}
      />

      {IS_CHAT_SHOWN && (
        <ChatPanel
          board={teamBoard}
          open={isChatOpen}
          onOpenChange={setIsChatOpen}
          target={chatTarget}
          onTargetShown={forgetChatTarget}
        />
      )}

      <Tour open={isTourOpen} onOpenChange={handleTourChange} />

      {/* The features come first. On phones they get a row of their own. */}
      <header className="flex w-full flex-none flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="mr-auto font-mono text-[0.8rem] sm:mr-0">TimeWise</h1>
        {(teamBoard.status !== "disabled" || attendanceSync.status !== "disabled") && (
          <nav
            aria-label="Features"
            className="order-last flex min-h-10 w-full gap-2 sm:order-none sm:mr-auto sm:w-auto"
          >
            <TeamBoardButton board={teamBoard} onClick={() => openTeamBoard()} />
            {IS_CHAT_SHOWN && (
              <ChatButton
                board={teamBoard}
                unread={unread}
                onClick={() => (teamBoard.team ? setIsChatOpen(true) : openTeamBoard())}
              />
            )}
            <AttendanceSync
              sync={attendanceSync}
              open={isSyncOpen && !isComebackDue}
              onOpenChange={setIsSyncOpen}
            />
          </nav>
        )}
        <div className="flex items-center sm:ml-auto">
          <HelperButton
            icon={Icons.CircleHelp}
            label="Guide"
            data-tour="guide"
            onClick={() => {
              countUse("guide");
              setIsTourOpen(true);
            }}
          />
          <ThemeToggle />
          <AboutSheet />
        </div>
      </header>

      <main className="flex w-full min-w-0 flex-1 flex-col pt-4 lg:short:pt-2">
        {/* Tab bar hidden: Mewurk is disabled, so the tracker is the only view. Uncomment to restore.
        <Tabs defaultValue="mewurk" className="flex flex-col">
          <TabsList className="mb-3 grid h-12 w-full grid-cols-2 gap-1 p-1 sm:mb-4">
            <TabsTrigger
              value="tracker"
              className="h-full w-full whitespace-normal px-3 text-xs leading-tight sm:text-sm"
            >
              Manual Time Tracker
            </TabsTrigger>
            <TabsTrigger
              value="mewurk"
              className="h-full w-full whitespace-normal px-3 text-xs leading-tight sm:text-sm"
            >
              Mewurk Logs
            </TabsTrigger>
          </TabsList>

          <TabsContent
            value="tracker"
            className="mt-0 flex-1 data-[state=active]:flex data-[state=active]:flex-col"
          > */}
        <DayView
          name={teamBoard.you?.name ?? syncedToday?.employeeName ?? "You"}
          seed={teamBoard.you?.key ?? "you"}
          look={teamBoard.look}
          onLookChange={(look) => {
            countUse("sand-look");
            teamBoard.setLook(look);
          }}
          isLookShared={teamBoard.status === "in"}
          teammates={teammates}
          viewed={viewed}
          onView={view}
          isWorkDayOver={isWorkDayOver}
          isValid={isDurationValid}
          completionTime={completionTime}
          currentTime={currentTime}
          overtime={overtime}
          timeRemaining={timeRemaining}
          progress={progress}
          workdayMinutes={workingHours * 60 + workingMinutes}
          activeDurationMode={activeDuration.mode}
          onSetWorkDuration={setWorkDuration}
          arrivalTime={arrivalTime}
          onStartTimeChange={handleStartTimeChange}
          totalBreakMs={currentTotalBreakMs}
          workDoneMs={workDoneMs}
          isOnBreak={session.isOnBreak}
          onToggleBreak={handleToggleBreak}
          logs={session.logs || []}
          isSynced={isSynced}
          fullDayHours={settings.fullDayHours}
          fullDayMinutes={settings.fullDayMinutes}
          onDurationSettingsChange={(hours, minutes) => {
            setSettings((prev) => ({ ...prev, fullDayHours: hours, fullDayMinutes: minutes }));
            // Logic to update active duration immediately if in Full mode
            // This mimics the effect inside `handleSaveSettings` but for specific values
            const h = parseInt(hours, 10) || 0;
            const m = parseInt(minutes, 10) || 0;
            if (activeDuration.mode === "full") {
              setActiveDuration((prev) => ({ ...prev, hours: h, minutes: m }));
            } else {
              setActiveDuration((prev) => ({ ...prev, ...getHalfDay(h, m) }));
            }
            toast({ title: "Updated", description: "Work duration settings updated." });
          }}
          onAddManualBreak={handleAddManualBreak}
        >
          <SetupCard
            syncStatus={attendanceSync.status}
            board={teamBoard}
            onConnect={() => {
              countUse("attendance-sync");
              setIsSyncOpen(true);
            }}
            onAddTeam={openTeamBoard}
          />
          <TeamClocks
            board={teamBoard}
            teammates={teammates}
            viewedKey={viewed?.key ?? null}
            onView={view}
            onOpen={() => openTeamBoard()}
          />
        </DayView>
        {/* </TabsContent>

          <TabsContent
            value="mewurk"
            className="mt-0 flex-1 data-[state=active]:flex data-[state=active]:flex-col"
          >
            {mewurkLogsTab}
          </TabsContent>
        </Tabs> */}
      </main>

      <footer className="w-full flex-none pt-3 lg:short:pt-2 lg:cramped:pt-1">
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <a
            href="https://www.linkedin.com/in/mitulparmar11/"
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-full bg-sand px-4 py-1.5 text-sm font-semibold leading-none text-black lg:cramped:py-1 underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            Built by Mitul Parmar
          </a>
          <a
            href="https://github.com/mitulparmar7161/time-wise.git"
            target="_blank"
            rel="noopener noreferrer"
            className="underline-offset-4 hover:text-foreground hover:underline"
          >
            Open source on GitHub
          </a>
        </p>
      </footer>
    </div>
  );
}
