import { Easing, interpolate } from "remotion";

// 1.6 palette (black base, one purple, orange only for waiting / unread).
export const C = {
  bg: "#0A0A0B",
  panel: "#141416",
  panel2: "#1B1B1F",
  line: "#232326",
  line2: "#34343A",
  ink: "#F2F2F3",
  mute: "#9A9AA2",
  dim: "#5F5F68",
  pu: "#7F4CF0",
  pu2: "#C4B5FD",
  puBg: "#1E1735",
  or: "#FF8A2A",
  ok: "#7BD8A0",
};
export const FONT = `"Inter Variable", "Noto Sans KR Variable", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;
export const MONO = `"SF Mono", Menlo, "DejaVu Sans Mono", monospace`;

export const easeOut = Easing.bezier(0.16, 1, 0.3, 1);
export const prog = (f: number, a: number, b: number, ease = easeOut) =>
  interpolate(f, [a, b], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
/** Visible portion of a string typed between frames a..b. */
export const typed = (s: string, f: number, a: number, b: number) => s.slice(0, Math.round(prog(f, a, b, (x) => x) * s.length));
