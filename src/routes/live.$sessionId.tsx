import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { ClientOnly } from "@/lib/client-only";
import { subscribeSession, pauseSession, resumeSession, notifySessionPaused, activateAndNotifyAll, setPresentingRoom as setPresentingWorkspaceRoom, type LiveSession } from "@/lib/live-sessions";
import { setCurrentSession } from "@/lib/presence";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ArrowLeft,
  Loader2,
  Radio,
  Save,
  Download,
  FileImage,
  FileCode2,
  FileJson,
  MonitorPlay,
  Eye,
  Pencil,
} from "lucide-react";
import { CanvasStage } from "@/components/canvas/CanvasStage";
import { CanvasToolbar } from "@/components/canvas/Toolbar";
import { CanvasTabs, type CanvasTab } from "@/components/canvas/CanvasTabs";
import { GlobalTabBar } from "@/components/canvas/GlobalTabBar";
import { WorkspaceRoomsPanel } from "@/components/rooms/WorkspaceRoomsPanel";
import type { WorkspaceRoom } from "@/lib/workspaces-rooms";
import type { ToolId } from "@/lib/workspaces";
import {
  TeacherSessionPanel,
  StudentSessionPanel,
  CreatorSessionPanel,
  CollapsibleLivePanel,
} from "@/components/live/LivePanels";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { exportPNG, exportSVG, exportJSON } from "@/lib/canvas/export";
import { mapStore } from "@/lib/canvas/storage";

// ── Route ──────────────────────────────────────────────────────────────

function LiveErrorFallback({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-3 px-4 text-center">
      <p className="text-base font-medium">Παρουσιάστηκε σφάλμα στη ζωντανή συνεδρία.</p>
      <p className="text-xs text-muted-foreground max-w-md">{error?.message}</p>
      <div className="flex gap-2">
        <Button variant="outline" onClick={reset}>Δοκιμή ξανά</Button>
        <Button asChild><Link to="/lobby">Επιστροφή στο Lobby</Link></Button>
      </div>
    </div>
  );
}

export const Route = createFileRoute("/live/$sessionId")({
  ssr: false,
  head: () => ({ meta: [{ title: "Ζωντανό Μάθημα — Unity Map Studio" }] }),
  component: () => (
    <ClientOnly fallback={<div className="min-h-screen bg-background" />}>
      <LiveGate />
    </ClientOnly>
  ),
  errorComponent: LiveErrorFallback,
});

function LiveGate() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (!loading && !user) navigate({ to: "/auth" });
  }, [loading, user, navigate]);
  if (loading || !user) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  return <LiveRoom />;
}

// ── EndedSessionBar ────────────────────────────────────────────────────

function EndedSessionBar({ session }: { session: LiveSession }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);

  const saveAsDraft = async () => {
    if (!user) return;
    setSaving(true);
    try {
      const { duplicateProject } = await import("@/lib/projects");
      const newId = await duplicateProject(user.uid, session.mainBoardId, `${session.title} (αντίγραφο)`);
      toast.success("Αποθηκεύτηκε στη βιβλιοθήκη σας");
      navigate({ to: "/project/$projectId", params: { projectId: newId } });
    } catch { toast.error("Αποτυχία αποθήκευσης"); }
    finally { setSaving(false); }
  };

  return (
    <div className="shrink-0 border-b border-border bg-amber-50 dark:bg-amber-950/30 px-4 py-2 flex items-center gap-3 flex-wrap">
      <span className="text-xs font-medium text-amber-800 dark:text-amber-200 flex-1">
        📋 Το μάθημα έχει λήξει — προβολή μόνο.
      </span>
      <div className="flex items-center gap-2 shrink-0">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline" className="gap-1.5 h-7 text-xs">
              <Download className="h-3.5 w-3.5" /> Εξαγωγή
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={async () => { try { await exportPNG(`${session.title}.png`); toast.success("PNG εξήχθη"); } catch { toast.error("Αποτυχία"); } }}>
              <FileImage className="h-4 w-4 mr-2" /> PNG εικόνα
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => { try { exportSVG(`${session.title}.svg`); toast.success("SVG εξήχθη"); } catch { toast.error("Αποτυχία"); } }}>
              <FileCode2 className="h-4 w-4 mr-2" /> SVG διάνυσμα
            </DropdownMenuItem>
            <DropdownMenuItem onClick={async () => {
              try {
                const s = await mapStore.load(session.mainBoardId);
                if (s) { exportJSON(s, `${session.title}.json`); toast.success("JSON εξήχθη"); }
              } catch { toast.error("Αποτυχία"); }
            }}>
              <FileJson className="h-4 w-4 mr-2" /> JSON αντίγραφο
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button size="sm" className="gap-1.5 h-7 text-xs" onClick={saveAsDraft} disabled={saving}>
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          Αποθήκευση στη βιβλιοθήκη μου
        </Button>
      </div>
    </div>
  );
}

// ── Main LiveRoom component ────────────────────────────────────────────

function LiveRoom() {
  const { sessionId } = Route.useParams();
  const { user } = useAuth();
  const [session, setSession] = useState<LiveSession | null | undefined>(undefined);
  const [tool, setTool] = useState<ToolId>("select");
  const [showBanner, setShowBanner] = useState(true);

  // Tab system — each tab has its own mapId
  const [tabs, setTabs] = useState<CanvasTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>("");

  useEffect(() => {
    const t = setTimeout(() => setShowBanner(false), 4000);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    try { setCurrentSession(sessionId); } catch { /**/ }
    return () => { try { setCurrentSession(null); } catch { /**/ } };
  }, [sessionId]);

  useEffect(() => {
    return subscribeSession(sessionId, (s) => {
      setSession(s);
      if (s) {
        // Register live tab in global persistent store
        import("@/lib/tab-store").then(({ tabStore }) => {
          tabStore.openTab({
            id: `live-${sessionId}`,
            mapId: s.mainBoardId,
            label: s.title,
            kind: "live",
            closeable: true,
            sessionId,
          });
        });
        // Init local tab state
        if (tabs.length === 0) {
          setTabs([{ id: "main", mapId: s.mainBoardId, label: "Ζωντανό Μάθημα", kind: "live", closeable: false }]);
          setActiveTabId("main");
        }
      }
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // ── Teacher presence monitoring ──────────────────────────────────────
  // Pause session ONLY when browser closes (beforeunload), NOT when navigating to lobby.
  useEffect(() => {
    if (!session || !user || user.uid !== session.teacherId) return;
    if (session.status !== "active") return;

    const handleBeforeUnload = () => {
      // Fire-and-forget — browser is closing
      pauseSession(session.id).catch(() => {});
      notifySessionPaused(session, session.teacherName).catch(() => {});
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [session?.id, session?.status, user?.uid]);

  // Open a collab room as a personal tab in this user's browser-like tab bar.
  const openRoomTab = useCallback((roomId: string, boardId: string, name: string) => {
    const tabId = `room-${roomId}`;
    setTabs((prev) => {
      const existing = prev.find((t) => t.mapId === boardId || t.id === tabId);
      if (existing) {
        setActiveTabId(existing.id);
        import("@/lib/tab-store").then(({ tabStore }) => tabStore.setActive(existing.id));
        return prev;
      }
      const newTab: CanvasTab = {
        id: tabId,
        mapId: boardId,
        label: name,
        kind: "collab",
        closeable: true,
        sessionId,
      };
      setActiveTabId(newTab.id);
      import("@/lib/tab-store").then(({ tabStore }) => tabStore.openTab(newTab));
      return [...prev, newTab];
    });
  }, [sessionId]);

  // Open a personal board as a new tab
  const openPersonalTab = useCallback(async () => {
    if (!user) return;
    try {
      const { createProject } = await import("@/lib/projects");
      const newId = await createProject(user.uid, "Νέο σχέδιο", "personal");
      const newTab: CanvasTab = {
        id: `personal-${newId}`,
        mapId: newId,
        label: "Νέο σχέδιο",
        kind: "personal",
        closeable: true,
      };
      setTabs((prev) => [...prev, newTab]);
      setActiveTabId(newTab.id);
    } catch { toast.error("Αποτυχία δημιουργίας σχεδίου"); }
  }, [user]);

  const closeTab = useCallback((tabId: string) => {
    setTabs((prev) => {
      const tab = prev.find((t) => t.id === tabId);
      const next = prev.filter((t) => t.id !== tabId);
      if (activeTabId === tabId && next.length > 0) {
        setActiveTabId(next[next.length - 1].id);
      }
      // Personal tabs: only keep if they have content (>1 object)
      if (tab && tab.kind === "personal" && user) {
        import("@/lib/canvas/storage").then(({ mapStore }) => {
          mapStore.load(tab.mapId).then((state) => {
            if (!state || state.objects.length <= 1) {
              console.log(`Tab ${tab.label} was empty, not saving as draft.`);
            }
            // Content tabs are already auto-saved
          });
        });
      }
      return next;
    });
  }, [activeTabId, user]);

  const goToMain = useCallback(() => setActiveTabId("main"), []);

  const isTeacher = user?.uid === (session?.teacherId ?? "");
  const isParticipant = !!user && !!(session?.participantIds ?? []).includes(user.uid);

  // Auto-switch students to main tab only when teacher explicitly returns everyone to class.
  // Presentation uses its own tab and must not overwrite the user's other open tabs.
  // MUST be before any early returns (React hooks rule)
  useEffect(() => {
    if (!session || isTeacher) return;
    if (session.groupRoomsActive === false && !session.presentingBoardId) {
      setActiveTabId("main");
    }
  }, [isTeacher, session?.groupRoomsActive, session?.presentingBoardId]);

  // When teacher presents a workspace room, every student gets a personal presentation tab.
  useEffect(() => {
    if (!session || isTeacher) return;
    const tabId = session.presentingRoomId ? `present-${session.presentingRoomId}` : "present-room";
    if (session.presentingBoardId) {
      setTabs((prev) => {
        const existing = prev.find((t) => t.id === tabId || t.mapId === session.presentingBoardId);
        if (existing) {
          setActiveTabId(existing.id);
          import("@/lib/tab-store").then(({ tabStore }) => tabStore.setActive(existing.id));
          return prev;
        }
        const label = session.presentingRoomId
          ? `Προβολή χώρου ${session.presentingRoomId.replace("room-", "")}`
          : "Προβολή χώρου";
        const newTab: CanvasTab = {
          id: tabId,
          mapId: session.presentingBoardId,
          label,
          kind: "collab",
          closeable: true,
          sessionId: session.id,
        };
        setActiveTabId(tabId);
        import("@/lib/tab-store").then(({ tabStore }) => tabStore.openTab(newTab));
        return [...prev, newTab];
      });
      return;
    }

    // Presentation ended — close only presentation tabs. Keep live, room and personal tabs.
    setTabs((prev) => prev.filter((t) => !t.id.startsWith("present-")));
    setActiveTabId((current) => current.startsWith("present-") ? "main" : current);
    import("@/lib/tab-store").then(({ tabStore }) => {
      tabStore.getTabs()
        .filter((t) => t.id.startsWith("present-"))
        .forEach((t) => tabStore.closeTab(t.id));
    });
  }, [isTeacher, session?.id, session?.presentingBoardId, session?.presentingRoomId]);

  // Guard conditions — all hooks must be above these
  if (session === undefined) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  if (!session) return <div className="min-h-screen flex flex-col items-center justify-center gap-3"><p className="text-sm text-muted-foreground">Η συνεδρία δεν βρέθηκε.</p><Button asChild variant="outline"><Link to="/lobby">Επιστροφή</Link></Button></div>;
  if (!session.mainBoardId) return <div className="min-h-screen flex flex-col items-center justify-center gap-3"><p className="text-sm text-muted-foreground">Ο πίνακας δεν είναι διαθέσιμος.</p><Button asChild variant="outline"><Link to="/lobby">Επιστροφή</Link></Button></div>;
  if (!isParticipant && !isTeacher) return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-3">
      <p className="text-sm text-muted-foreground">Δεν είστε μέλος αυτής της συνεδρίας.</p>
      <Button asChild variant="outline"><Link to="/lobby">Επιστροφή</Link></Button>
    </div>
  );

  const activeTab = tabs.find((t) => t.id === activeTabId);

  // Teacher-controlled edit permission. The same permission applies to the live class board
  // and to the board currently presented by the teacher. Presentation = everyone sees;
  // edit = only students explicitly approved by the teacher can write.
  const studentHasTeacherEdit = !isTeacher && (session.editPermissions ?? []).includes(user?.uid ?? "");
  const activeTabIsPresentedBoard = !!session.presentingBoardId && activeTab?.mapId === session.presentingBoardId;
  const activeTabIsTeacherControlled = activeTab?.id === "main" || activeTabIsPresentedBoard;

  // liveOwner = who is allowed to write live snapshots for teacher-controlled boards.
  const isLiveOwner = isTeacher || studentHasTeacherEdit || activeTab?.kind === "personal";

  const isReadOnly =
    session.status === "ended" ||
    session.status === "paused" ||
    (!isTeacher && activeTabIsTeacherControlled && !studentHasTeacherEdit);

  return (
    <div className="h-screen flex flex-col bg-background overflow-hidden">
      {/* Header */}
      <header className="h-14 border-b border-border bg-surface flex items-center justify-between px-4 shrink-0 z-10">
        <div className="flex items-center gap-3 min-w-0">
          <Button asChild variant="ghost" size="sm" className="gap-2 shrink-0">
            <Link to="/lobby"><ArrowLeft className="h-4 w-4" />Lobby</Link>
          </Button>
          <div className="h-5 w-px bg-border shrink-0" />
          <div className="flex items-center gap-2 min-w-0">
            <Radio className="h-4 w-4 text-[color:var(--success)] shrink-0 animate-pulse" />
            <span className="text-sm font-semibold truncate">{session.title}</span>
            <Badge variant={session.status === "active" ? "default" : session.status === "paused" ? "outline" : "secondary"} className="shrink-0">
              {session.status === "active" ? "Σε εξέλιξη" : session.status === "paused" ? "⏸ Διακοπή" : "Έληξε"}
            </Badge>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {session.presentingBoardId && !isTeacher && (
            <span className="flex items-center gap-1.5 text-xs font-bold text-primary border border-primary/30 rounded px-2 py-0.5">
              <MonitorPlay className="h-3.5 w-3.5" /> Παρουσίαση
            </span>
          )}
          <span className="hidden sm:flex items-center gap-1.5 text-xs font-bold tracking-widest uppercase text-[color:var(--success)] border border-[color:var(--success)] rounded px-2 py-0.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--success)] animate-pulse" />
            Ζωντανό Μάθημα
          </span>
        </div>
      </header>

      {/* Entrance banner */}
      {showBanner && (
        <div className="absolute inset-x-0 top-14 z-50 flex justify-center pointer-events-none">
          <div className="mt-4 flex items-center gap-3 bg-primary text-primary-foreground rounded-xl px-6 py-3 shadow-xl animate-in fade-in slide-in-from-top-4 duration-300">
            <Radio className="h-5 w-5 animate-pulse" />
            <div>
              <p className="text-sm font-bold tracking-wide uppercase">Ζωντανό Μάθημα σε Εξέλιξη</p>
              <p className="text-xs opacity-80">{session.title} · Καλωσήρθατε!</p>
            </div>
          </div>
        </div>
      )}

      {/* Ended bar */}
      {session.status === "ended" && <EndedSessionBar session={session} />}
      {session.status === "paused" && !isTeacher && (
        <div className="shrink-0 border-b border-border bg-amber-50 dark:bg-amber-950/20 px-4 py-3 flex items-center gap-3">
          <span className="text-lg">⏸</span>
          <div>
            <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">
              Το μάθημα διακόπηκε προσωρινά
            </p>
            <p className="text-xs text-amber-700 dark:text-amber-300">
              Ο καθηγητής αποσυνδέθηκε. Περιμένετε την επανεκκίνηση.
            </p>
          </div>
        </div>
      )}

      {/* Global persistent tab bar */}
      <GlobalTabBar
        currentMapId={tabs.find((t) => t.id === activeTabId)?.mapId}
        onTabSwitch={(mapId, kind) => {
          // If switching to a local tab (collab room), update activeTabId
          const localTab = tabs.find((t) => t.mapId === mapId);
          if (localTab) setActiveTabId(localTab.id);
        }}
      />

      {/* Main content */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Toolbar — hidden only when ended or in presentation mode */}
        {!isReadOnly && session.status === "active" && (
          <div className="shrink-0">
            <CanvasToolbar tool={tool} setTool={setTool} workspaceType={session.workspaceType} />
          </div>
        )}

        {/* Canvas */}
        <div className="flex-1 relative overflow-hidden flex flex-col" style={{ minWidth: 0 }}>
          {/* Presentation banner — teacher presenting a workspace room */}
          {session.presentingRoomId && !isTeacher && (
            <div className="shrink-0 border-b border-border bg-amber-50 dark:bg-amber-950/20 px-4 py-2 flex items-center gap-3">
              <MonitorPlay className="h-4 w-4 text-amber-600 shrink-0" />
              <span className="text-xs font-medium text-amber-800 dark:text-amber-200 flex-1">
                Ο καθηγητής παρουσιάζει έναν Χώρο Εργασίας
              </span>
              <span className="text-[10px] font-semibold uppercase tracking-wide rounded bg-white/70 dark:bg-black/20 px-2 py-0.5 text-amber-800 dark:text-amber-200">
                {studentHasTeacherEdit ? "Έχετε edit" : "Προβολή μόνο"}
              </span>
            </div>
          )}
          {!isTeacher && activeTabIsPresentedBoard && studentHasTeacherEdit && session.status === "active" && (
            <div className="shrink-0 border-b border-border bg-green-50 dark:bg-green-950/20 px-4 py-1.5 flex items-center gap-2">
              <Pencil className="h-3.5 w-3.5 text-green-600 shrink-0" />
              <span className="text-xs text-green-700 dark:text-green-400 font-medium">
                Ο καθηγητής σας έδωσε άδεια επεξεργασίας στην προβολή χώρου
              </span>
            </div>
          )}
          {/* Teacher controls for the active workspace-room tab */}
          {isTeacher && activeTab?.kind === "collab" && session.status === "active" && (
            <div className="shrink-0 border-b border-border bg-primary/5 px-4 py-2 flex items-center gap-3">
              <MonitorPlay className="h-4 w-4 text-primary shrink-0" />
              <span className="text-xs font-medium text-primary flex-1 truncate">
                Βλέπετε χώρο εργασίας ως καθηγητής. Μπορείτε να τον προβάλετε σε όλη την τάξη.
              </span>
              <Button
                size="sm"
                variant={session.presentingBoardId === activeTab.mapId ? "default" : "outline"}
                className="h-7 text-xs gap-1.5"
                onClick={async () => {
                  const isAlreadyPresenting = session.presentingBoardId === activeTab.mapId;
                  try {
                    await setPresentingWorkspaceRoom(
                      session.id,
                      isAlreadyPresenting ? null : activeTab.id.replace(/^room-/, ""),
                      isAlreadyPresenting ? null : activeTab.mapId,
                    );
                    toast.success(isAlreadyPresenting ? "Σταμάτησε η προβολή χώρου" : "Ο χώρος προβάλλεται στην τάξη");
                  } catch {
                    toast.error("Αποτυχία προβολής χώρου");
                  }
                }}
              >
                <MonitorPlay className="h-3.5 w-3.5" />
                {session.presentingBoardId === activeTab.mapId ? "Τέλος προβολής" : "Προβολή χώρου σε τάξη"}
              </Button>
            </div>
          )}

          {/* Student read-only banner on main board */}
          {!isTeacher && activeTab?.id === "main" && !studentHasTeacherEdit && session.status === "active" && (
            <div className="shrink-0 border-b border-border bg-muted/50 px-4 py-1.5 flex items-center gap-2">
              <Eye className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              <span className="text-xs text-muted-foreground">
                Προβολή μόνο — ο καθηγητής μπορεί να σας δώσει άδεια επεξεργασίας
              </span>
            </div>
          )}
          {/* Student has edit banner */}
          {!isTeacher && activeTab?.id === "main" && studentHasTeacherEdit && session.status === "active" && (
            <div className="shrink-0 border-b border-border bg-green-50 dark:bg-green-950/20 px-4 py-1.5 flex items-center gap-2">
              <Pencil className="h-3.5 w-3.5 text-green-600 shrink-0" />
              <span className="text-xs text-green-700 dark:text-green-400 font-medium">
                Έχετε άδεια επεξεργασίας από τον καθηγητή
              </span>
            </div>
          )}
          
          <div className="flex-1 relative overflow-hidden">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            // Each tab keeps its own board. Presentation is opened as a dedicated tab.
            const mapIdForTab = (!isTeacher && session.groupRoomsActive === false && tab.id === "main")
              ? session.mainBoardId
              : tab.mapId;
            return (
              // Keep ALL tabs mounted — visibility:hidden preserves state without display:none unmount
              <div
                key={tab.id}
                className="absolute inset-0"
                style={{
                  visibility: isActive ? "visible" : "hidden",
                  pointerEvents: isActive ? "auto" : "none",
                  zIndex: isActive ? 1 : 0,
                }}
              >
                <CanvasStage
                  mapId={mapIdForTab}
                  tool={tool}
                  setTool={setTool}
                  isActive={isActive}
                  liveSync={session.status === "active" && tab.kind !== "personal"}
                  liveOwner={isLiveOwner}
                  readOnly={isActive ? isReadOnly : true}
                />
              </div>
            );
          })}
          </div>
        </div>

        {/* Side panel */}
        <CollapsibleLivePanel>
          {isTeacher ? (
            <>
              <TeacherSessionPanel session={session} onOpenRoom={openRoomTab} />
              <div className="border-t border-border pt-3 mt-1">
                <WorkspaceRoomsPanel
                  compact
                  sessionId={session.id}
                  presentingRoomId={session.presentingRoomId}
                  onEnterRoom={(room) => openRoomTab(room.id, room.boardId, `🏠 ${room.name}`)}
                  onPresentingRoomChange={(room) => {
                    if (room) openRoomTab(room.id, room.boardId, `📺 ${room.name}`);
                  }}
                />
              </div>
            </>
          ) : (
            <>
              <StudentSessionPanel
                session={session}
                currentBoardId={activeTab?.mapId}
                onGoToMain={goToMain}
                onGoToRoom={openRoomTab}
                currentTabLabel={activeTab?.label}
              />
              <div className="border-t border-border pt-3 mt-1">
                <WorkspaceRoomsPanel
                  compact
                  sessionId={session.id}
                  presentingRoomId={session.presentingRoomId}
                  onEnterRoom={(room) => openRoomTab(room.id, room.boardId, `🏠 ${room.name}`)}
                />
              </div>
            </>
          )}
        </CollapsibleLivePanel>
      </div>
    </div>
  );
}
