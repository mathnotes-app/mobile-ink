import { fingersDown, fingersMoved, fingersUp, initialMultiFingerTapState, STYLUS_QUIET_MS, TAP_MAX_DURATION_MS,
  TAP_MAX_GAP_MS, TAP_MAX_TRAVEL, type MultiFingerTapState, type TapTouch } from '../multiFingerTap';

const finger = (id: number, x = 200 + id * 60, y = 300): TapTouch => ({ id, x, y });

/** Plays touches through the recognizer and records what it reports. */
function player() {
  let state: MultiFingerTapState = initialMultiFingerTapState();
  let down: TapTouch[] = [];
  const recognized: number[] = [];
  const api = {
    recognized,
    land(now: number, touches: TapTouch[], options: { stylus?: boolean; blocked?: boolean } = {}) {
      down = down.concat(touches);
      state = fingersDown(state, { changed: touches, count: down.length, stylus: !!options.stylus, blocked: !!options.blocked }, now);
    },
    move(now: number, touches: TapTouch[], stylus = false) { state = fingersMoved(state, touches, stylus, now); },
    lift(now: number, ids: number[]) {
      down = down.filter(touch => !ids.includes(touch.id));
      const result = fingersUp(state, down.length, now);
      state = result.state;
      if (result.fingers) recognized.push(result.fingers);
    },
    /** The system took the touches over; nothing reports them lifting. */
    cancel() { down = []; },
    tap(now: number, count: number, options: { duration?: number; dx?: number; stagger?: number } = {}) {
      const ids = Array.from({ length: count }, (_, id) => id);
      const at = (id: number) => finger(id, 200 + id * 60 + (options.dx ?? 0));
      if (options.stagger) ids.forEach((id, index) => api.land(now + index * options.stagger!, [at(id)]));
      else api.land(now, ids.map(at));
      const end = now + (options.duration ?? 80);
      if (options.stagger) ids.forEach((id, index) => api.lift(end + index * 5, [id]));
      else api.lift(end, ids);
    },
  };
  return api;
}

it.each([2, 3])('recognizes a double tap with %i fingers', count => {
  const play = player();
  play.tap(0, count);
  expect(play.recognized).toEqual([]);
  play.tap(200, count);
  expect(play.recognized).toEqual([count]);
});

it('accepts fingers that land and lift slightly apart', () => {
  const play = player();
  play.tap(0, 2, { stagger: 30 });
  play.tap(220, 2, { stagger: 25 });
  expect(play.recognized).toEqual([2]);
});

it('needs a fresh pair of taps for each recognition', () => {
  const play = player();
  for (const now of [0, 200, 400]) play.tap(now, 2);
  expect(play.recognized).toEqual([2]);
  play.tap(600, 2);
  expect(play.recognized).toEqual([2, 2]);
});

it.each([1, 4, 5])('ignores %i fingers', count => {
  const play = player();
  play.tap(0, count);
  play.tap(200, count);
  expect(play.recognized).toEqual([]);
});

it('ignores two taps with different finger counts', () => {
  const play = player();
  play.tap(0, 2);
  play.tap(200, 3);
  expect(play.recognized).toEqual([]);
  play.tap(400, 3);
  expect(play.recognized).toEqual([3]);
});

it('ignores a single tap, a slow pair and distant taps', () => {
  const single = player();
  single.tap(0, 2);
  const slow = player();
  slow.tap(0, 2);
  slow.tap(80 + TAP_MAX_GAP_MS + 1, 2);
  const apart = player();
  apart.tap(0, 2);
  apart.tap(200, 2, { dx: 200 });
  for (const play of [single, slow, apart]) expect(play.recognized).toEqual([]);
});

it('ignores resting fingers', () => {
  const play = player();
  play.tap(0, 2, { duration: TAP_MAX_DURATION_MS + 1 });
  play.tap(400, 2, { duration: TAP_MAX_DURATION_MS + 1 });
  expect(play.recognized).toEqual([]);
});

it('never fires for a pinch or a two-finger scroll, however short', () => {
  for (const delta of [[-1, 1], [1, 1]]) {
    const play = player();
    for (const now of [0, 200]) {
      play.land(now, [finger(0), finger(1)]);
      play.move(now + 30, [finger(0, 200 + delta[0] * (TAP_MAX_TRAVEL + 1)), finger(1, 260 + delta[1] * (TAP_MAX_TRAVEL + 1))]);
      play.lift(now + 80, [0, 1]);
    }
    expect(play.recognized).toEqual([]);
  }
});

it('tolerates the small wobble of a real tap', () => {
  const play = player();
  for (const now of [0, 200]) {
    play.land(now, [finger(0), finger(1)]);
    play.move(now + 20, [finger(0, 204, 303)]);
    play.lift(now + 80, [0, 1]);
  }
  expect(play.recognized).toEqual([2]);
});

it('a scroll after one tap cancels the pair', () => {
  const play = player();
  play.tap(0, 2);
  play.land(150, [finger(0)]);
  play.move(180, [finger(0, 200, 360)]);
  play.lift(200, [0]);
  play.tap(230, 2);
  expect(play.recognized).toEqual([]);
});

it('ignores a palm while and just after a stylus writes', () => {
  const play = player();
  play.land(0, [finger(5)], { stylus: true });
  play.land(20, [finger(0), finger(1)]);
  play.lift(90, [0, 1]);
  play.lift(100, [5]);
  play.tap(150, 2);
  play.tap(300, 2);
  expect(play.recognized).toEqual([]);
  play.tap(STYLUS_QUIET_MS + 50, 2);
  play.tap(STYLUS_QUIET_MS + 250, 2);
  expect(play.recognized).toEqual([2]);
});

it('ignores touches while the canvas is busy or on a selected object', () => {
  const play = player();
  for (const now of [0, 200]) {
    play.land(now, [finger(0), finger(1)], { blocked: true });
    play.lift(now + 80, [0, 1]);
  }
  expect(play.recognized).toEqual([]);
});

it('never fires for finger drawing: one finger at a time, or a stroke joined by a second finger', () => {
  const dots = player();
  for (const now of [0, 150, 300, 450]) dots.tap(now, 1);
  const joined = player();
  for (const now of [0, 500]) {
    joined.land(now, [finger(0)]);
    joined.move(now + 60, [finger(0, 260)]);
    joined.land(now + 90, [finger(1)]);
    joined.lift(now + 140, [0, 1]);
  }
  expect(dots.recognized.concat(joined.recognized)).toEqual([]);
});

it('ignores a finger that lands again before the others lift', () => {
  const play = player();
  for (const now of [0, 200]) {
    play.land(now, [finger(0), finger(1)]);
    play.lift(now + 40, [1]);
    play.land(now + 60, [finger(2)]);
    play.lift(now + 90, [0, 2]);
  }
  expect(play.recognized).toEqual([]);
});

it('recovers after the system cancels a gesture', () => {
  const play = player();
  play.land(0, [finger(0), finger(1)]);
  play.cancel();
  play.tap(1000, 2);
  play.tap(1200, 2);
  expect(play.recognized).toEqual([2]);
});
