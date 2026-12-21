/**
 * Recognition rules for two- and three-finger double taps, kept free of any
 * gesture library so they can be tested directly. Every function is a worklet
 * over plain data and runs on the UI thread.
 *
 * The rules are deliberately strict: a tap that is missed costs a second try,
 * while one recognized by mistake during a pinch, a scroll or with a resting
 * palm would silently undo someone's writing.
 */

/** Longest time from the first finger landing to the last one lifting. */
export const TAP_MAX_DURATION_MS = 250;
/** Longest pause between the two taps. */
export const TAP_MAX_GAP_MS = 300;
/** Farthest any finger may travel; a pinch or scroll passes this at once. */
export const TAP_MAX_TRAVEL = 12;
/** Farthest the second tap may land from the first. */
export const TAP_MAX_DRIFT = 80;
/** After stylus contact, touches are more likely a palm than a command. */
export const STYLUS_QUIET_MS = 500;

export interface TapTouch {
  id: number;
  x: number;
  y: number;
}

export interface MultiFingerTapState {
  /** Where each finger of the current tap landed. */
  landed: TapTouch[];
  startedAt: number;
  lifting: boolean;
  rejected: boolean;
  /** The first of the two taps, once it completed. */
  firstTap: { fingers: number; endedAt: number; x: number; y: number } | null;
  lastStylusAt: number;
}

export const initialMultiFingerTapState = (): MultiFingerTapState => {
  'worklet';
  return { landed: [], startedAt: 0, lifting: false, rejected: false, firstTap: null, lastStylusAt: -Infinity };
};

export interface TapContact {
  /** Fingers that just landed. */
  changed: TapTouch[];
  /** Fingers on the surface, including the ones that just landed. */
  count: number;
  stylus: boolean;
  /** The surface is busy or the touch belongs to something else. */
  blocked: boolean;
}

const reject = (state: MultiFingerTapState): MultiFingerTapState => {
  'worklet';
  return { ...state, rejected: true, firstTap: null };
};

export const fingersDown = (state: MultiFingerTapState, contact: TapContact, now: number): MultiFingerTapState => {
  'worklet';
  // The first finger of a new sequence starts afresh even if a cancelled
  // sequence never reported its last finger lifting.
  const begins = contact.count === contact.changed.length;
  const next: MultiFingerTapState = begins
    ? { ...state, landed: contact.changed, startedAt: now, lifting: false, rejected: false }
    : { ...state, landed: state.landed.concat(contact.changed) };
  if (contact.stylus) return { ...reject(next), lastStylusAt: now };
  if (contact.blocked || next.lifting || next.landed.length > 3 || next.landed.length !== contact.count ||
      now - next.lastStylusAt < STYLUS_QUIET_MS || now - next.startedAt > TAP_MAX_DURATION_MS) return reject(next);
  if (begins && next.firstTap && now - next.firstTap.endedAt > TAP_MAX_GAP_MS) return { ...next, firstTap: null };
  return next;
};

export const fingersMoved = (state: MultiFingerTapState, touches: TapTouch[], stylus: boolean, now: number): MultiFingerTapState => {
  'worklet';
  if (stylus) return { ...reject(state), lastStylusAt: now };
  if (state.rejected) return state;
  for (const touch of touches) {
    const landed = state.landed.find(candidate => candidate.id === touch.id);
    if (!landed || Math.hypot(touch.x - landed.x, touch.y - landed.y) > TAP_MAX_TRAVEL) return reject(state);
  }
  return state;
};

/**
 * Applies lifted fingers. `fingers` is 2 or 3 when this completes a double tap
 * with that many fingers, and 0 otherwise.
 */
export const fingersUp = (
  state: MultiFingerTapState, remaining: number, now: number,
): { state: MultiFingerTapState; fingers: 0 | 2 | 3 } => {
  'worklet';
  if (remaining > 0) return { state: { ...state, lifting: true }, fingers: 0 };
  const fingers = state.landed.length;
  const ended: MultiFingerTapState = { ...state, landed: [], lifting: false, rejected: false };
  if (state.rejected || (fingers !== 2 && fingers !== 3) || now - state.startedAt > TAP_MAX_DURATION_MS) {
    return { state: { ...ended, firstTap: null }, fingers: 0 };
  }
  let x = 0;
  let y = 0;
  for (const touch of state.landed) {
    x += touch.x / fingers;
    y += touch.y / fingers;
  }
  const first = state.firstTap;
  if (first && first.fingers === fingers && Math.hypot(x - first.x, y - first.y) <= TAP_MAX_DRIFT) {
    return { state: { ...ended, firstTap: null }, fingers };
  }
  return { state: { ...ended, firstTap: { fingers, endedAt: now, x, y } }, fingers: 0 };
};
