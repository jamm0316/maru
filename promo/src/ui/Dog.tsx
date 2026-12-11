import React from "react";

export type Coat = { coat: string; ear: string };
export const COATS: Record<string, Coat> = {
  main: { coat: "#DDA96B", ear: "#8A5A32" },
  research: { coat: "#9DB4D0", ear: "#566E8F" },
  gray: { coat: "#8C8C94", ear: "#5A5A62" },
};
const G = ["dd........dd", "ddd......ddd", "d##########d", "##e######e##", "############", ".###wwww###.", ".##wwnnww##.", "..##wwww##..", "...######..."];

/** Pixel dog face. `px` = size of one pixel. */
export const Dog: React.FC<{ kind?: keyof typeof COATS; px?: number; sleepy?: boolean }> = ({ kind = "gray", px = 6, sleepy }) => {
  const c = COATS[kind];
  const col: Record<string, string> = { "#": c.coat, d: c.ear, e: sleepy ? c.coat : "#111", n: "#111", w: "#F1E4D2" };
  return (
    <svg width={12 * px} height={9 * px} viewBox="0 0 12 9" shapeRendering="crispEdges" style={{ display: "block" }}>
      {G.flatMap((r, y) => r.split("").map((ch, x) => (ch === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={col[ch]} />)))}
      {sleepy && <rect x={2} y={3} width={2} height={0.6} fill="#111" />}
      {sleepy && <rect x={8} y={3} width={2} height={0.6} fill="#111" />}
    </svg>
  );
};

export const Avatar: React.FC<{ kind: keyof typeof COATS; size?: number }> = ({ kind, size = 32 }) => (
  <div style={{ width: size, height: size, borderRadius: 9, background: "#26262B", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>
    <Dog kind={kind} px={size / 15} />
  </div>
);
