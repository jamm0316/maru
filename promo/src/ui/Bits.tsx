import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { C, FONT, MONO, easeOut, prog } from "../theme";

export const Fade: React.FC<{ at: number; dur?: number; y?: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ at, dur = 18, y = 12, children, style }) => {
  const f = useCurrentFrame();
  const p = prog(f, at, at + dur);
  return <div style={{ opacity: p, transform: `translateY(${(1 - p) * y}px)`, ...style }}>{children}</div>;
};

export const Btn: React.FC<{ children: React.ReactNode; primary?: boolean; pressed?: boolean; style?: React.CSSProperties }> = ({ children, primary, pressed, style }) => (
  <div style={{ padding: "9px 22px", borderRadius: 10, fontSize: 16, fontWeight: 600, background: primary ? C.pu : "transparent", color: primary ? "#fff" : C.ink, border: primary ? `1px solid ${C.pu}` : `1px solid ${C.line2}`, transform: pressed ? "scale(0.96)" : "none", ...style }}>{children}</div>
);

export const Chipx: React.FC<{ children: React.ReactNode; on?: boolean; dot?: boolean }> = ({ children, on, dot }) => (
  <div style={{ position: "relative", padding: "7px 15px", borderRadius: 999, background: C.panel2, border: `1px solid ${on ? C.pu2 : "transparent"}`, color: on ? C.pu2 : C.ink, fontSize: 14.5, whiteSpace: "nowrap" }}>
    {children}
    {dot && <span style={{ position: "absolute", top: -2, right: -1, width: 8, height: 8, borderRadius: 8, background: C.or }} />}
  </div>
);

export const Spinner: React.FC<{ size?: number }> = ({ size = 14 }) => {
  const f = useCurrentFrame();
  return <div style={{ width: size, height: size, borderRadius: size, border: `2px solid ${C.line2}`, borderTopColor: C.pu2, transform: `rotate(${f * 12}deg)`, flex: "none" }} />;
};

type Pt = { f: number; x: number; y: number };
export const Cursor: React.FC<{ path: Pt[]; clicks?: number[] }> = ({ path, clicks = [] }) => {
  const f = useCurrentFrame();
  const fs = path.map((p) => p.f);
  const o = { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: easeOut } as const;
  const x = interpolate(f, fs, path.map((p) => p.x), o);
  const y = interpolate(f, fs, path.map((p) => p.y), o);
  const vis = interpolate(f, [fs[0], fs[0] + 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const ring = clicks.map((c) => ({ c, p: prog(f, c, c + 16, (t) => t) })).filter((r) => r.p > 0 && r.p < 1);
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, opacity: vis, zIndex: 50, pointerEvents: "none" }}>
      {ring.map((r) => <div key={r.c} style={{ position: "absolute", left: x - 18, top: y - 18, width: 36, height: 36, borderRadius: 36, border: `2px solid ${C.pu2}`, opacity: 1 - r.p, transform: `scale(${0.4 + r.p})` }} />)}
      <svg style={{ position: "absolute", left: x, top: y, filter: "drop-shadow(0 2px 4px rgba(0,0,0,.6))" }} width={26} height={26} viewBox="0 0 24 24"><path d="M4 2l15 9-6.5 1.6L16 20l-3 1.2-3.5-7.6L4 18z" fill="#fff" stroke="#000" strokeWidth={1.2} strokeLinejoin="round" /></svg>
    </div>
  );
};

/** Caption under the window; `mark` gets a purple underline. */
export const Caption: React.FC<{ text: string; mark?: string; from: number; to: number }> = ({ text, mark, from, to }) => {
  const f = useCurrentFrame();
  const a = interpolate(f, [from, from + 16, to - 14, to], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const i = mark ? text.indexOf(mark) : -1;
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 38, display: "flex", justifyContent: "center", opacity: a, transform: `translateY(${(1 - a) * 10}px)` }}>
      <div style={{ fontFamily: FONT, fontSize: 42, fontWeight: 600, color: C.ink, letterSpacing: -0.5 }}>
        {i >= 0 && mark ? <>{text.slice(0, i)}<span style={{ color: C.pu2, borderBottom: `3px solid ${C.pu}` }}>{mark}</span>{text.slice(i + mark.length)}</> : text}
      </div>
    </div>
  );
};
export { MONO };
