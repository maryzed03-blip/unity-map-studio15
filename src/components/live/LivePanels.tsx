// LivePanels — all live-session UI pieces.
// TeacherSessionPanel: full control (rooms, students, present, end).
// StudentSessionPanel: navigation + limited collab.
// CollapsibleLivePanel: wrapper with open/close toggle.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { subscribePresence, type PresenceMap } from "@/lib/presence";
import { Link, useNavigate } from "@tanstack/react-router";
import { subscribeRooms, moveStudentToRoom as moveStudentToWorkspaceRoom, type WorkspaceRoom } from "@/lib/workspaces-rooms";
import {
  subscribeMySessions,
  type LiveSession,
  createLiveSession,
  sendInvitation,
  endLiveSession,
  subscribeGroupRooms,
  createGroupRoom,
  assignToGroup,
  removeFromGroup,
  returnAllToMain,
  reactivateGroupRooms,
  teacherEnterRoom,
  setPresentingBoard,
  endSessionAndSave,
  sendDesignToUser,
  subscribeReceivedDesigns,
  markDesignSaved,
  type GroupRoom,
  type ReceivedDesign,
} from "@/lib/live-sessions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Radio,
  Send,
  Users,
  Plus,
  DoorOpen,
  ChevronRight,
  ChevronLeft,
  Loader2,
  Crown,
  GraduationCap,
  Shuffle,
  LogOut,
  UserPlus,
  Save,
  MoreHorizontal,
  UserCheck,
  UserX,
  MonitorPlay,
  MonitorOff,
  ArrowLeftToLine,
  ArrowRightToLine,
  Check,
  AlertTriangle,
  Pencil,
  Eye,
} from "lucide-react";
import { toast } from "sonner";
import type { WorkspaceType } from "@/lib/projects";
import { WORKSPACES } from "@/lib/workspaces";

// ---------- Hooks ----------

export function usePresence(): PresenceMap {
  const [map, setMap] = useState<PresenceMap>({});
  useEffect(() => subscribePresence(setMap), []);
  return map;
}

export function useMySessions(): { sessions: LiveSession[]; loading: boolean } {
  const { user } = useAuth();
  const [sessions, setSessions] = useState<LiveSession[] | null>(null);
  useEffect(() => {
    if (!user) return;
    return subscribeMySessions(user.uid, setSessions);
  }, [user]);
  return { sessions: sessions ?? [], loading: sessions === null };
}

// ---------- StartLiveSessionButton (alias for NewSessionButton) ----------

export function StartLiveSessionButton() {
  return <NewSessionButton />;
}

// ---------- NewSessionButton ----------

export function NewSessionButton() {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [workspaceType, setWorkspaceType] = useState<WorkspaceType>("free-drawing");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!user || !profile || !title.trim()) return;
    setBusy(true);
    try {
      const s = await createLiveSession({
        teacherId: user.uid,
        teacherName: profile.displayName,
        title: title.trim(),
        workspaceType,
      });
      setOpen(false);
      setTitle("");
      navigate({ to: "/live/$sessionId", params: { sessionId: s.id } });
    } catch (e) {
      toast.error("Αποτυχία δημιουργίας συνεδρίας");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button onClick={() => setOpen(true)}>
        <Radio className="h-4 w-4 mr-1.5" />
        Νέο ζωντανό μάθημα
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Νέο ζωντανό μάθημα</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <Input
            placeholder="Τίτλος μαθήματος"
            value={title}
            autoFocus
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
          />
          <Select value={workspaceType} onValueChange={(v) => setWorkspaceType(v as WorkspaceType)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(WORKSPACES).map(([k, v]) => (
                <SelectItem key={k} value={k}>{v.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Άκυρο</Button>
          <Button onClick={submit} disabled={busy || !title.trim()}>
            {busy && <Loader2 className="h-4 w-4 animate-spin mr-2" />}Έναρξη
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------- OnlineUsersPanel ----------

export function OnlineUsersPanel({
  forSessionId,
  onInvite,
}: {
  forSessionId?: string;
  onInvite?: (uid: string, displayName: string) => void;
}) {
  const { user, profile } = useAuth();
  const presence = usePresence();
  const isTeacher = profile?.role === "teacher" || profile?.role === "therapist";

  const others = useMemo(() =>
    Object.entries(presence)
      .filter(([uid, p]) => uid !== user?.uid && p.state === "online")
      .sort(([, a], [, b]) => (a.displayName || "").localeCompare(b.displayName || "")),
    [presence, user?.uid],
  );

  return (
    <Card className="panel-soft p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-medium flex items-center gap-2">
          <Users className="h-4 w-4" /> Συνδεδεμένοι
        </h3>
        <Badge variant="secondary">{others.length}</Badge>
      </div>
      {others.length === 0 ? (
        <p className="text-xs text-muted-foreground">Κανείς άλλος δεν είναι online.</p>
      ) : (
        <ul className="space-y-1.5">
          {others.map(([uid, p]) => (
            <li key={uid} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-muted/60">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-2 w-2 rounded-full bg-[color:var(--success)] shrink-0" />
                <span className="text-sm truncate">{p.displayName || uid.slice(0, 6)}</span>
              </div>
              {onInvite && forSessionId && (
                <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs shrink-0"
                  onClick={() => onInvite(uid, p.displayName || uid.slice(0, 6))}>
                  <Send className="h-3 w-3" /> Πρόσκληση
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ---------- MySessionsList ----------

export function MySessionsList() {
  const { sessions, loading } = useMySessions();
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const [savingId, setSavingId] = useState<string | null>(null);
  const [activatingId, setActivatingId] = useState<string | null>(null);

  const isTeacher = profile?.role === "teacher" || profile?.role === "therapist";

  const saveAsDraft = async (s: LiveSession) => {
    if (!user) return;
    setSavingId(s.id);
    try {
      const { duplicateProject } = await import("@/lib/projects");
      const newId = await duplicateProject(user.uid, s.mainBoardId, `${s.title} (αντίγραφο)`);
      toast.success("Αποθηκεύτηκε στη βιβλιοθήκη σας");
      navigate({ to: "/project/$projectId", params: { projectId: newId } });
    } catch { toast.error("Αποτυχία αποθήκευσης"); }
    finally { setSavingId(null); }
  };

  const activate = async (s: LiveSession) => {
    if (!user || !profile) return;
    setActivatingId(s.id);
    try {
      const { activateAndNotifyAll, resumeSession } = await import("@/lib/live-sessions");
      // Resume paused or ended sessions
      if (s.status === "paused" || s.status === "ended") await resumeSession(s.id);
      await activateAndNotifyAll(s, profile.displayName);
      const msg = s.status === "ended"
        ? `Το μάθημα "${s.title}" συνεχίζεται — ειδοποιήθηκαν όλοι`
        : s.status === "paused"
          ? `Το μάθημα "${s.title}" επανεκκινήθηκε — ειδοποιήθηκαν όλοι`
          : `Ειδοποίηση εστάλη — το μάθημα "${s.title}" ξεκίνησε`;
      toast.success(msg);
    } catch { toast.error("Αποτυχία αποστολής ειδοποίησης"); }
    finally { setActivatingId(null); }
  };

  if (loading) return <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Φόρτωση…</div>;
  if (sessions.length === 0) return <p className="text-sm text-muted-foreground">Δεν συμμετέχετε σε κανένα ζωντανό μάθημα.</p>;

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {sessions.map((s) => (
        <Card key={s.id} className="panel-soft p-4 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-medium truncate">{s.title}</span>
                <Badge variant={s.status === "active" ? "default" : s.status === "paused" ? "outline" : "secondary"}>
                  {s.status === "active" ? "Σε εξέλιξη"
                    : s.status === "paused"
                      ? ((s as { autoExpiredAt?: unknown }).autoExpiredAt ? "⏸ Αυτόματη λήξη 24ω" : "⏸ Διακοπή")
                      : "Έληξε"}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Από {s.teacherName} · {s.participantIds.length} συμμετέχοντες
                {s.createdAt ? (() => {
                  try {
                    const ts = s.createdAt as { toDate?: () => Date } | number | string;
                    const d = typeof ts === "object" && ts.toDate ? ts.toDate() : new Date(ts as string | number);
                    return ` · ${d.toLocaleDateString("el-GR", { day: "numeric", month: "short", year: "numeric" })}`;
                  } catch { return null; }
                })() : null}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {/* Activate / Re-activate button — teacher only */}
            {isTeacher && user?.uid === s.teacherId && (s.status === "active" || s.status === "paused" || s.status === "ended") && (
              <Button
                size="sm"
                variant={s.status === "ended" ? "outline" : s.status === "paused" ? "default" : "outline"}
                className="gap-1.5 w-full"
                disabled={activatingId === s.id}
                onClick={() => activate(s)}
              >
                {activatingId === s.id
                  ? <Loader2 className="h-4 w-4 animate-spin" />
                  : <Radio className="h-4 w-4" />}
                {s.status === "paused"
                  ? "Επανεκκίνηση Μαθήματος"
                  : s.status === "ended"
                    ? "Συνέχιση Μαθήματος"
                    : "Ενεργοποίηση Μαθήματος"}
              </Button>
            )}
            <Button asChild size="sm" variant="outline" className="gap-1.5 flex-1">
              <Link to="/live/$sessionId" params={{ sessionId: s.id }}>
                <DoorOpen className="h-4 w-4" />
                {s.status === "active" ? "Είσοδος" : "Προβολή"}
              </Link>
            </Button>
            {s.status === "ended" && (
              <Button size="sm" variant="secondary" className="gap-1.5 flex-1"
                disabled={savingId === s.id} onClick={() => saveAsDraft(s)}>
                {savingId === s.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Αποθήκευση
              </Button>
            )}
          </div>
        </Card>
      ))}
    </div>
  );
}

// ---------- CollapsibleLivePanel ----------

export function CollapsibleLivePanel({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="relative flex shrink-0">
      <button
        onClick={() => setOpen((v) => !v)}
        className="absolute -left-5 top-1/2 -translate-y-1/2 z-20 flex h-10 w-5 items-center justify-center rounded-l-md border border-border bg-surface shadow-sm hover:bg-muted transition-colors"
        title={open ? "Κλείσιμο πάνελ" : "Άνοιγμα πάνελ"}
      >
        {open ? <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronLeft className="h-3.5 w-3.5 text-muted-foreground" />}
      </button>
      {open && (
        <div className="w-72 border-l border-border bg-surface overflow-y-auto p-3 flex flex-col gap-3">
          {children}
        </div>
      )}
    </div>
  );
}

// ---------- WorkspaceRoomMoveSelect — move student to workspace room ----------

function WorkspaceRoomMoveSelect({ uid }: { uid: string }) {
  const [wsRooms, setWsRooms] = useState<WorkspaceRoom[]>([]);
  useEffect(() => subscribeRooms(setWsRooms), []);

  const handleMove = async (targetRoomId: string) => {
    const targetRoom = wsRooms.find((r) => r.id === targetRoomId);
    if (!targetRoom) return;
    // Find student's display name from any room
    const name = wsRooms.flatMap((r) => Object.entries(r.occupantNames))
      .find(([id]) => id === uid)?.[1] ?? uid.slice(0, 6);
    try {
      await moveStudentToWorkspaceRoom(uid, name, targetRoomId, wsRooms);
      toast.success(`Μεταφέρθηκε στον ${targetRoom.name}`);
    } catch { toast.error("Αποτυχία μεταφοράς"); }
  };

  const currentRoom = wsRooms.find((r) => r.occupants.includes(uid));

  return (
    <Select value={currentRoom?.id ?? ""} onValueChange={handleMove}>
      <SelectTrigger className="h-6 text-xs w-28 shrink-0">
        <SelectValue placeholder="→ Χώρος" />
      </SelectTrigger>
      <SelectContent>
        {wsRooms.map((r) => (
          <SelectItem key={r.id} value={r.id} className="text-xs">
            {r.name} ({r.occupants.length}/5)
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// ---------- TeacherSessionPanel ----------

export function TeacherSessionPanel({
  session,
  onOpenRoom,
}: {
  session: LiveSession;
  onOpenRoom?: (roomId: string, boardId: string, name: string) => void;
}) {
  const { user, profile } = useAuth();
  const presence = usePresence();
  const [busy, setBusy] = useState(false);
  const [endingSession, setEndingSession] = useState(false);

  if (!user || user.uid !== session.teacherId) return null;

  const studentIds = session.participantIds.filter((id) => id !== session.teacherId);

  const invite = async (uid: string, displayName: string) => {
    if (!profile) return;
    try {
      await sendInvitation({ sessionId: session.id, fromUserId: user.uid, fromUserName: profile.displayName, toUserId: uid });
      toast.success(`Πρόσκληση στάλθηκε σε ${displayName}`);
    } catch { toast.error("Αποτυχία πρόσκλησης"); }
  };

  const inviteAll = async () => {
    if (!profile) return;
    const online = Object.entries(presence).filter(([uid, p]) => uid !== user.uid && p.state === "online" && !session.participantIds.includes(uid));
    if (online.length === 0) { toast.info("Κανένας online για πρόσκληση."); return; }
    setBusy(true);
    try {
      await Promise.all(online.map(([uid]) => sendInvitation({ sessionId: session.id, fromUserId: user.uid, fromUserName: profile.displayName, toUserId: uid })));
      toast.success(`Προσκλήσεις σε ${online.length} χρήστες`);
    } catch { toast.error("Αποτυχία μαζικής πρόσκλησης"); }
    finally { setBusy(false); }
  };

  const bringAllBack = async () => {
    await returnAllToMain(session.id);
    toast.success("Όλοι επέστρεψαν στο Ζωντανό Μάθημα");
  };

  const handleEndSession = async () => {
    if (!confirm("Να λήξει το Ζωντανό Μάθημα;")) return;
    setEndingSession(true);
    try {
      const { saved, failed } = await endSessionAndSave(session.id, user.uid);
      if (failed.length > 0) {
        toast.error(`Αποτυχία αποθήκευσης ${failed.length} σχεδίων. Το μάθημα ΔΕΝ έκλεισε.`, {
          description: failed.join(", "),
          duration: 10000,
        });
        return;
      }
      toast.success(`Το μάθημα έληξε. ${saved} σχέδια αποθηκεύτηκαν.`);
    } catch (e) {
      toast.error("Αποτυχία αποθήκευσης. Το μάθημα ΔΕΝ έκλεισε.");
    } finally {
      setEndingSession(false);
    }
  };

  const sendDesign = async (uid: string, displayName: string) => {
    if (!profile) return;
    try {
      await sendDesignToUser({ fromUserId: user.uid, fromUserName: profile.displayName, toUserId: uid, sourceProjectId: session.mainBoardId, sourceTitle: session.title });
      toast.success(`Στάλθηκε στον/στην ${displayName}`);
    } catch { toast.error("Αποτυχία αποστολής"); }
  };

  const toggleStudentEdit = async (uid: string, displayName: string, canEdit: boolean) => {
    const { setEditPermission } = await import("@/lib/live-sessions");
    await setEditPermission(session.id, uid, canEdit);
    const target = session.presentingBoardId ? "στην προβολή χώρου" : "στο Ζωντανό Μάθημα";
    toast.success(canEdit
      ? `Δόθηκε άδεια επεξεργασίας σε ${displayName} ${target}`
      : `Αφαιρέθηκε η άδεια επεξεργασίας από ${displayName}`);
  };

  return (
    <>
      {/* Header */}
      <div className="flex items-center gap-2 pb-1 border-b border-border">
        <Crown className="h-4 w-4 text-primary" />
        <span className="text-sm font-semibold">Πάνελ Καθηγητή</span>
        {session.presentingBoardId && (
          <Badge variant="default" className="text-[10px] h-4 px-1 ml-auto animate-pulse">ΠΡΟΒΟΛΗ ΧΩΡΟΥ</Badge>
        )}
      </div>

      {/* Quick actions */}
      <div className="grid grid-cols-2 gap-1.5">
        <Button size="sm" variant="outline" className="gap-1.5 text-xs" onClick={inviteAll} disabled={busy}>
          <UserPlus className="h-3.5 w-3.5" /> Πρόσκληση Όλων
        </Button>
        <Button size="sm" variant="outline" className="gap-1.5 text-xs" onClick={bringAllBack} disabled={busy}>
          <ArrowLeftToLine className="h-3.5 w-3.5" /> Φέρε Όλους Πίσω
        </Button>
      </div>

      {session.presentingBoardId && (
        <Card className="panel-soft p-2 bg-primary/5 border-primary/20">
          <p className="text-[11px] text-primary font-medium">
            Προβάλλετε χώρο στην τάξη. Όλοι βλέπουν· edit παίρνει μόνο όποιος μαθητής ενεργοποιηθεί με το μολυβάκι.
          </p>
        </Card>
      )}

      {/* Students */}
      <Card className="panel-soft p-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
          Μαθητές ({studentIds.length})
        </h3>
        {studentIds.length === 0 ? (
          <p className="text-xs text-muted-foreground">Κανένας μαθητής δεν έχει μπει ακόμη.</p>
        ) : (
          <ul className="space-y-1.5">
            {studentIds.map((uid) => {
              const name = presence[uid]?.displayName ?? uid.slice(0, 6);
              const online = presence[uid]?.state === "online";
              const hasEdit = (session.editPermissions ?? []).includes(uid);
              return (
                <li key={uid} className="flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full shrink-0 ${online ? "bg-[color:var(--success)]" : "bg-muted-foreground/40"}`} />
                  <span className="text-sm flex-1 truncate">{name}</span>
                  {/* Teacher-controlled view/edit state. During room presentation this controls the presented room board. */}
                  <span className={`text-[10px] px-1.5 py-0.5 rounded shrink-0 ${hasEdit ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"}`}>
                    {hasEdit ? "✏️ Edit" : "👁 Θέαση"}
                  </span>
                  <Button
                    variant={hasEdit ? "default" : "outline"}
                    size="sm"
                    className="h-6 w-6 p-0 shrink-0"
                    title={hasEdit ? "Αφαίρεση άδειας επεξεργασίας" : "Δώσε άδεια επεξεργασίας"}
                    onClick={() => toggleStudentEdit(uid, name, !hasEdit)}
                  >
                    {hasEdit ? <UserX className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                  </Button>
                  {/* Move to workspace room */}
                  <WorkspaceRoomMoveSelect uid={uid} />
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm" className="h-6 w-6 p-0 shrink-0">
                        <MoreHorizontal className="h-3.5 w-3.5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-52">
                      {hasEdit ? (
                        <DropdownMenuItem onClick={() => toggleStudentEdit(uid, name, false)}>
                          <UserX className="h-4 w-4 mr-2" /> Αφαίρεσε άδεια επεξεργασίας
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem onClick={() => toggleStudentEdit(uid, name, true)}>
                          <UserCheck className="h-4 w-4 mr-2" /> Δώσε άδεια επεξεργασίας
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => invite(uid, name)}>
                        <Send className="h-4 w-4 mr-2" /> Αποστολή Πρόσκλησης
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => sendDesign(uid, name)}>
                        <Send className="h-4 w-4 mr-2" /> Στείλε το Σχέδιο
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {/* End session */}
      {session.status === "active" && (
        <Button variant="destructive" className="w-full gap-2" onClick={handleEndSession} disabled={endingSession}>
          {endingSession ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
          {endingSession ? "Αποθήκευση και Λήξη…" : "Λήξη Ζωντανού Μαθήματος"}
        </Button>
      )}
    </>
  );
}

// ---------- StudentSessionPanel ----------

export function StudentSessionPanel({
  session,
  currentTabLabel,
}: {
  session: LiveSession;
  currentBoardId?: string;
  onGoToMain?: () => void;
  onGoToRoom?: (roomId: string, boardId: string, name: string) => void;
  currentTabLabel?: string;
}) {
  const { user, profile } = useAuth();
  const presence = usePresence();

  if (!user) return null;

  const allParticipants = [session.teacherId, ...session.participantIds.filter((id) => id !== session.teacherId)];
  const isBeingPresented = !!session.presentingBoardId || !!session.presentingRoomId;
  const hasEdit = (session.editPermissions ?? []).includes(user.uid);

  const sendDesign = async (uid: string, displayName: string) => {
    if (!profile) return;
    try {
      await sendDesignToUser({
        fromUserId: user.uid,
        fromUserName: profile.displayName,
        toUserId: uid,
        sourceProjectId: session.mainBoardId,
        sourceTitle: session.title,
      });
      toast.success(`Στάλθηκε στον/στην ${displayName}`);
    } catch { toast.error("Αποτυχία αποστολής"); }
  };

  return (
    <>
      {/* Header */}
      <div className="flex items-center gap-2 pb-1 border-b border-border">
        <GraduationCap className="h-4 w-4 text-primary" />
        <span className="text-sm font-semibold truncate">{session.title}</span>
      </div>

      {/* WHERE AM I — clear location indicator */}
      <Card className="panel-soft p-3 space-y-2">
        <h3 className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Βρίσκεστε τώρα</h3>
        <div className="flex items-center gap-2 rounded-md bg-primary/10 px-3 py-2">
          <Radio className="h-3.5 w-3.5 text-primary shrink-0" />
          <span className="text-sm font-medium text-primary truncate">
            {currentTabLabel ?? "Ζωντανό Μάθημα"}
          </span>
        </div>
        {/* Edit permission badge */}
        <div className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium ${hasEdit ? "bg-green-50 text-green-700 dark:bg-green-950/30 dark:text-green-400" : "bg-muted text-muted-foreground"}`}>
          {hasEdit
            ? <><Pencil className="h-3.5 w-3.5" /> Έχετε άδεια επεξεργασίας</>
            : <><Eye className="h-3.5 w-3.5" /> Προβολή μόνο</>}
        </div>
        {!hasEdit && (
          <p className="text-[10px] text-muted-foreground">
            Μόνο ο καθηγητής μπορεί να σας δώσει άδεια επεξεργασίας.
          </p>
        )}
      </Card>

      {/* Presentation notification */}
      {isBeingPresented && (
        <div className="flex items-center gap-2 rounded-lg bg-primary/10 border border-primary/20 px-3 py-2">
          <MonitorPlay className="h-4 w-4 text-primary shrink-0" />
          <span className="text-xs text-primary font-medium">Ο καθηγητής παρουσιάζει</span>
        </div>
      )}

      {/* Session participants */}
      <Card className="panel-soft p-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
          Συμμετέχοντες ({allParticipants.length})
        </h3>
        <ul className="space-y-1.5">
          {allParticipants.map((uid) => {
            const name = presence[uid]?.displayName ?? uid.slice(0, 6);
            const online = presence[uid]?.state === "online";
            const isTeacherUid = uid === session.teacherId;
            const isMe = uid === user.uid;
            const theirEdit = (session.editPermissions ?? []).includes(uid);
            return (
              <li key={uid} className="flex items-center gap-2">
                <span className={`h-2 w-2 rounded-full shrink-0 ${online ? "bg-[color:var(--success)]" : "bg-muted-foreground/40"}`} />
                <span className={`text-sm flex-1 truncate ${isMe ? "font-medium" : ""}`}>
                  {name}{isMe && <span className="text-[10px] text-muted-foreground ml-1">(εσείς)</span>}
                </span>
                {isTeacherUid && <Crown className="h-3 w-3 text-muted-foreground shrink-0" />}
                {!isTeacherUid && theirEdit && <Pencil className="h-3 w-3 text-primary shrink-0" />}
                {!isMe && !isTeacherUid && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm" className="h-6 w-6 p-0 shrink-0">
                        <MoreHorizontal className="h-3.5 w-3.5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                      <DropdownMenuItem onClick={() => sendDesign(uid, name)}>
                        <Send className="h-4 w-4 mr-2" /> Στείλε Σχέδιο
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    </>
  );
}

// ---------- CreatorSessionPanel (student who created collab) ----------

export function CreatorSessionPanel({ session }: { session: LiveSession }) {
  const { user, profile } = useAuth();
  const presence = usePresence();
  const [rooms, setRooms] = useState<GroupRoom[]>([]);
  useEffect(() => subscribeGroupRooms(session.id, setRooms), [session.id]);
  if (!user) return null;

  const participantIds = session.participantIds.filter((id) => id !== user.uid);

  const invite = async (uid: string, displayName: string) => {
    if (!profile) return;
    try {
      await sendInvitation({ sessionId: session.id, fromUserId: user.uid, fromUserName: profile.displayName, toUserId: uid });
      toast.success(`Πρόσκληση στάλθηκε σε ${displayName}`);
    } catch { toast.error("Αποτυχία πρόσκλησης"); }
  };

  const endIt = async () => {
    if (!confirm("Να ολοκληρωθεί η συνεργασία;")) return;
    try {
      await endLiveSession(session.id, user.uid);
      toast.success("Η συνεργασία ολοκληρώθηκε");
    } catch { toast.error("Αποτυχία ολοκλήρωσης"); }
  };

  return (
    <>
      <div className="flex items-center gap-2 pb-1 border-b border-border">
        <Users className="h-4 w-4 text-primary" />
        <span className="text-sm font-semibold">Συνεργασία</span>
      </div>
      <OnlineUsersPanel forSessionId={session.id} onInvite={invite} />
      <Card className="panel-soft p-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
          Συμμετέχοντες ({participantIds.length})
        </h3>
        {participantIds.length === 0 ? (
          <p className="text-xs text-muted-foreground">Κανένας δεν έχει μπει ακόμη.</p>
        ) : (
          <ul className="space-y-1.5">
            {participantIds.map((uid) => {
              const name = presence[uid]?.displayName ?? uid.slice(0, 6);
              const online = presence[uid]?.state === "online";
              return (
                <li key={uid} className="flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full shrink-0 ${online ? "bg-[color:var(--success)]" : "bg-muted-foreground/40"}`} />
                  <span className="text-sm truncate">{name}</span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      {session.status === "active" && (
        <Button variant="destructive" className="w-full gap-2" onClick={endIt}>
          <LogOut className="h-4 w-4" /> Λήξη Συνεργασίας
        </Button>
      )}
    </>
  );
}
