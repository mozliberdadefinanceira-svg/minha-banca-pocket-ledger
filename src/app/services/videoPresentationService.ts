import { User, VideoPresentationState } from "../types";
import { db, setDoc, auth } from "../firebase";
import { doc } from "@/app/shims/firestore";

export const PRESENTATION_VIDEO_ID = "PV6FmxNDB7g";
export const PRESENTATION_VIDEO_URL = "https://youtu.be/PV6FmxNDB7g?si=OPsFEeHsXCS7U8Ml";

export function formatVideoTime(seconds: number): string {
  const safeSec = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(safeSec / 60);
  const secs = safeSec % 60;
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${pad(mins)}:${pad(secs)}`;
}

export async function updateUserVideoState(
  user: User | null | undefined,
  updates: Partial<VideoPresentationState>,
  onUserUpdate?: (u: User) => void,
): Promise<User | null> {
  if (!user) return null;

  const currentState: VideoPresentationState = user.videoPresentationState || {
    videoId: PRESENTATION_VIDEO_ID,
    started: false,
    progressSeconds: 0,
    durationSeconds: 600,
    completed: false,
    watched: false,
    watchedAt: undefined,
    lastViewedAt: Date.now(),
  };

  const nextState: VideoPresentationState = {
    ...currentState,
    ...updates,
    videoId: PRESENTATION_VIDEO_ID,
    lastViewedAt: Date.now(),
  };

  // If watched is being set to true and watchedAt isn't set yet, record current timestamp
  if (nextState.watched && !nextState.watchedAt) {
    nextState.watchedAt = new Date().toISOString();
  }

  const updatedUser: User = {
    ...user,
    videoPresentationState: nextState,
    updatedAt: Date.now(),
  };

  // 1. Notify local App state / Dexie / localStorage via onUserUpdate
  if (onUserUpdate) {
    onUserUpdate(updatedUser);
  }

  // 2. Persist to Firestore cloud database directly
  const targetUid = user.firebaseUid || auth.currentUser?.uid || user.phone;
  if (targetUid && !targetUid.startsWith("demo-uid-")) {
    try {
      const userRef = doc(db, "users", targetUid);
      await setDoc(
        userRef,
        {
          videoPresentationState: nextState,
          updatedAt: Date.now(),
        },
        { merge: true },
      );
    } catch (err) {
      console.warn("[VideoPresentationService] Cloud state save error:", err);
    }
  }

  return updatedUser;
}
