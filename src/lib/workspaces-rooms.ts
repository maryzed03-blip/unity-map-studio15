// Χώροι Εργασίας — Global, permanent, 10 rooms always exist.
//
// Firestore structure:
//   /workspaceRooms/{roomId}  (10 docs, IDs: room-1 to room-10)
//     name: "Χώρος 1"
//     boardId: string          ← permanent canvas for this room
//     occupants: string[]      ← current UIDs inside (max 5)
//     occupantNames: Record<uid, displayName>
//     tokenHolder: string|null ← uid who has edit (the "σκυτάλη")
//     tokenRequesterId: string|null  ← uid who requested token
//     tokenRequesterName: string|null
//     tokenRequestedAt: Timestamp|null
//     lastActivityAt: Timestamp
//     sessionParticipants: string[]  ← all who were in THIS session (for draft save on empty)

import {
  collection,
  doc,
  onSnapshot,
  updateDoc,
  arrayUnion,
  arrayRemove,
  serverTimestamp,
  getDoc,
  getDocs,
  setDoc,
} from "firebase/firestore";
import { db } from "./firebase";

export const ROOM_COUNT = 5;
export const ROOM_MAX_OCCUPANTS = 5;
export const TOKEN_AUTO_ACCEPT_MS = 30_000;  // 30s
export const TOKEN_FREE_MS = 60_000;          // 60s free baton

export interface WorkspaceRoom {
  id: string;
  name: string;
  boardId: string;
  occupants: string[];           // regular students (max 5)
  teacherOccupants: string[];    // invisible teacher slots (unlimited)
  occupantNames: Record<string, string>;
  tokenHolder: string | null;
  tokenRequesterId: string | null;
  tokenRequesterName: string | null;
  tokenRequestedAt: unknown;
  lastActivityAt: unknown;
  sessionParticipants: string[];
}

// ── Bootstrap (called once on app init if rooms don't exist) ──────────

export async function bootstrapRooms(creatorUid: string): Promise<void> {
  const { createProject } = await import("./projects");
  for (let i = 1; i <= ROOM_COUNT; i++) {
    const roomId = `room-${i}`;
    const ref = doc(db(), "workspaceRooms", roomId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const boardId = await createProject(
        creatorUid,
        `Χώρος ${i}`,
        "collaborative",
        "free-drawing",
      );
      // Mark this project as a workspace room board so it doesn't appear in "Τα Έργα μου"
      const { doc: firestoreDoc, updateDoc: firestoreUpdate } = await import("firebase/firestore");
      const { db: getDb } = await import("./firebase");
      await firestoreUpdate(firestoreDoc(getDb(), "projects", boardId), { isWorkspaceRoom: true });
      await setDoc(ref, {
        name: `Χώρος ${i}`,
        boardId,
        occupants: [],
        teacherOccupants: [],
        occupantNames: {},
        tokenHolder: null,
        tokenRequesterId: null,
        tokenRequesterName: null,
        tokenRequestedAt: null,
        lastActivityAt: serverTimestamp(),
        sessionParticipants: [],
      });
    }
  }
}

// ── Subscribe ──────────────────────────────────────────────────────────

export function subscribeRooms(cb: (rooms: WorkspaceRoom[]) => void): () => void {
  return onSnapshot(collection(db(), "workspaceRooms"), (snap) => {
    const rooms = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<WorkspaceRoom, "id">) }))
      .sort((a, b) => {
        const ai = parseInt(a.id.split("-")[1]);
        const bi = parseInt(b.id.split("-")[1]);
        return ai - bi;
      })
      .filter((room) => {
        const idx = parseInt(room.id.split("-")[1]);
        return Number.isFinite(idx) && idx >= 1 && idx <= ROOM_COUNT;
      });
    cb(rooms);
  });
}

// ── Enter / Leave ──────────────────────────────────────────────────────

export async function enterRoom(
  roomId: string,
  uid: string,
  displayName: string,
  isTeacher = false,
): Promise<{ ok: boolean; reason?: string }> {
  const ref = doc(db(), "workspaceRooms", roomId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return { ok: false, reason: "Ο χώρος δεν βρέθηκε" };
  const room = snap.data() as Omit<WorkspaceRoom, "id">;

  if (isTeacher) {
    // Teacher occupies invisible slot — always allowed
    if ((room.teacherOccupants ?? []).includes(uid)) return { ok: true };
    await updateDoc(ref, {
      teacherOccupants: arrayUnion(uid),
      [`occupantNames.${uid}`]: displayName,
      lastActivityAt: serverTimestamp(),
    });
    return { ok: true };
  }

  if (room.occupants.includes(uid)) return { ok: true };
  if (room.occupants.length >= ROOM_MAX_OCCUPANTS) return { ok: false, reason: "Ο χώρος είναι πλήρης (5/5)" };

  const isFirst = room.occupants.length === 0;
  await updateDoc(ref, {
    occupants: arrayUnion(uid),
    [`occupantNames.${uid}`]: displayName,
    sessionParticipants: arrayUnion(uid),
    tokenHolder: isFirst ? uid : room.tokenHolder,
    lastActivityAt: serverTimestamp(),
  });
  return { ok: true };
}

export async function leaveRoom(
  roomId: string,
  uid: string,
  isTeacher = false,
): Promise<void> {
  const ref = doc(db(), "workspaceRooms", roomId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const room = snap.data() as Omit<WorkspaceRoom, "id">;

  if (isTeacher) {
    await updateDoc(ref, {
      teacherOccupants: arrayRemove(uid),
      lastActivityAt: serverTimestamp(),
    });
    return;
  }

  const newOccupants = room.occupants.filter((id) => id !== uid);
  const newNames = { ...room.occupantNames };
  delete newNames[uid];

  let newTokenHolder = room.tokenHolder;
  if (room.tokenHolder === uid) {
    if (room.tokenRequesterId && newOccupants.includes(room.tokenRequesterId)) {
      newTokenHolder = room.tokenRequesterId;
    } else if (newOccupants.length > 0) {
      newTokenHolder = newOccupants[0];
    } else {
      newTokenHolder = null;
    }
  }

  const updates: Record<string, unknown> = {
    occupants: arrayRemove(uid),
    [`occupantNames.${uid}`]: null,
    tokenHolder: newTokenHolder,
    tokenRequesterId: newOccupants.includes(room.tokenRequesterId ?? "") ? room.tokenRequesterId : null,
    tokenRequesterName: newOccupants.includes(room.tokenRequesterId ?? "") ? room.tokenRequesterName : null,
    lastActivityAt: serverTimestamp(),
  };

  if (newOccupants.length === 0) {
    updates.sessionParticipants = [];
    updates.tokenHolder = null;
    updates.tokenRequesterId = null;
    updates.tokenRequesterName = null;
    updates.tokenRequestedAt = null;
    await saveDraftsForSession(room.sessionParticipants, room.boardId, room.name);
    await resetRoomBoard(room.boardId);
  }

  await updateDoc(ref, updates);
}

// ── Token (σκυτάλη) management ─────────────────────────────────────────

export async function requestToken(
  roomId: string,
  uid: string,
  displayName: string,
): Promise<void> {
  await updateDoc(doc(db(), "workspaceRooms", roomId), {
    tokenRequesterId: uid,
    tokenRequesterName: displayName,
    tokenRequestedAt: serverTimestamp(),
    lastActivityAt: serverTimestamp(),
  });
}

export async function respondToTokenRequest(
  roomId: string,
  accept: boolean,
): Promise<void> {
  const ref = doc(db(), "workspaceRooms", roomId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const room = snap.data() as Omit<WorkspaceRoom, "id">;
  if (!room.tokenRequesterId) return;

  if (accept) {
    await updateDoc(ref, {
      tokenHolder: room.tokenRequesterId,
      tokenRequesterId: null,
      tokenRequesterName: null,
      tokenRequestedAt: null,
      lastActivityAt: serverTimestamp(),
    });
  } else {
    await updateDoc(ref, {
      tokenRequesterId: null,
      tokenRequesterName: null,
      tokenRequestedAt: null,
    });
  }
}

export async function claimFreeToken(roomId: string, uid: string): Promise<void> {
  await updateDoc(doc(db(), "workspaceRooms", roomId), {
    tokenHolder: uid,
    tokenRequesterId: null,
    tokenRequesterName: null,
    tokenRequestedAt: null,
    lastActivityAt: serverTimestamp(),
  });
}


export async function setRoomTokenHolder(
  roomId: string,
  uid: string | null,
): Promise<void> {
  await updateDoc(doc(db(), "workspaceRooms", roomId), {
    tokenHolder: uid,
    tokenRequesterId: null,
    tokenRequesterName: null,
    tokenRequestedAt: null,
    lastActivityAt: serverTimestamp(),
  });
}

// ── Draft save + board reset on room empty ─────────────────────────────

async function saveDraftsForSession(
  participants: string[],
  boardId: string,
  roomName: string,
): Promise<void> {
  if (participants.length === 0) return;
  try {
    const { mapStore } = await import("./canvas/storage");
    const state = await mapStore.load(boardId);
    if (!state || state.objects.length === 0) return; // empty board — skip

    const { createProject } = await import("./projects");
    await Promise.all(
      participants.map(async (uid) => {
        try {
          const newId = await createProject(uid, `${roomName} (αντίγραφο)`, "personal");
          await mapStore.save(newId, state);
        } catch (e) {
          console.warn(`Failed to save draft for ${uid}`, e);
        }
      }),
    );
  } catch (e) {
    console.warn("saveDraftsForSession failed", e);
  }
}

async function resetRoomBoard(boardId: string): Promise<void> {
  try {
    const { mapStore } = await import("./canvas/storage");
    const { emptyCanvasState } = await import("./canvas/types");
    await mapStore.save(boardId, emptyCanvasState());
  } catch (e) {
    console.warn("resetRoomBoard failed", e);
  }
}

/** Teacher moves a student from wherever they are to a specific room. */
export async function moveStudentToRoom(
  studentUid: string,
  studentName: string,
  targetRoomId: string,
  allRooms: WorkspaceRoom[],
): Promise<void> {
  // Leave current room if any
  const currentRoom = allRooms.find((r) => r.occupants.includes(studentUid));
  if (currentRoom && currentRoom.id !== targetRoomId) {
    await leaveRoom(currentRoom.id, studentUid);
  }
  await enterRoom(targetRoomId, studentUid, studentName, false);
}
