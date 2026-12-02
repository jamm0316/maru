// Beats of the vertical short (global frames @30fps). Everything in the "screen recording" is keyed off these.
export const TL = {
  hookOut: 40,
  winIn: 48,
  camTodo: [106, 130] as [number, number],
  cursorIn: 134,
  hover: 160,
  click: 172,
  camTerm: [180, 204] as [number, number],
  enterHint: 248,
  enter: 256,
  reply1: 268,
  typeStart: 322,
  enter2: 364,
  ack: 372,
  camDlg: [420, 444] as [number, number],
  modalIn: 450,
  cursor2In: 472,
  click2: 514,
  modalOut: 520,
  camWs: [528, 552] as [number, number],
  childIn: 560,
  ended: 606,
  badge: 610,
  camTerm2: [656, 680] as [number, number],
  chip: 686,
  r1: 698,
  r2: 710,
  viewOut: 778,
  // captions
  cap1: [56, 180] as [number, number],
  cap2: [184, 318] as [number, number],
  cap3: [320, 442] as [number, number],
  capConsent: [446, 532] as [number, number],
  capTalk: [536, 656] as [number, number],
  cap5: [660, 810] as [number, number],
};

export type Cam = { cx: number; cy: number; s: number };
export const WIN = { w: 1180, h: 860 };
export const VP = { x: 60, y: 540, w: 960, h: 920 };

export const CAMS = {
  full: { cx: WIN.w / 2, cy: WIN.h / 2, s: VP.w / WIN.w },
  todo: { cx: 994, cy: 595, s: 2.75 },
  term: { cx: 540, cy: 577, s: 1.72 },
  dlg: { cx: 590, cy: 430, s: 2.05 },
  ws: { cx: 136, cy: 210, s: 3.2 },
};

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const keys: { range: [number, number]; to: Cam }[] = [
  { range: TL.camTodo, to: CAMS.todo },
  { range: TL.camTerm, to: CAMS.term },
  { range: TL.camDlg, to: CAMS.dlg },
  { range: TL.camWs, to: CAMS.ws },
  { range: TL.camTerm2, to: CAMS.term },
];

export const camAt = (f: number): Cam => {
  let cur: Cam = CAMS.full;
  for (const k of keys) {
    if (f < k.range[0]) return cur;
    if (f < k.range[1]) {
      const t = ease((f - k.range[0]) / (k.range[1] - k.range[0]));
      return {
        cx: cur.cx + (k.to.cx - cur.cx) * t,
        cy: cur.cy + (k.to.cy - cur.cy) * t,
        s: Math.exp(Math.log(cur.s) + (Math.log(k.to.s) - Math.log(cur.s)) * t),
      };
    }
    cur = k.to;
  }
  return cur;
};

/** window coords -> canvas coords for a given camera */
export const toScreen = (c: Cam, wx: number, wy: number) => ({
  x: VP.x + VP.w / 2 + (wx - c.cx) * c.s,
  y: VP.y + VP.h / 2 + (wy - c.cy) * c.s,
});
