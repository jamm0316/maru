import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { P, SERIF, easeOut } from "../ui/theme";

/** Split at the first comma or period so the line breaks there. */
export const splitLines = (text: string): string[] => {
  const i = text.search(/[,.]/);
  return i < 0 ? [text] : [text.slice(0, i + 1), text.slice(i + 1).trim()];
};

/** Two-line serif statement; the line holding `mark` gets an orange underline on that phrase. */
export const TwoLineMark: React.FC<{ text: string; mark: string; size: number }> = ({ text, mark, size }) => (
  <div style={{ fontFamily: SERIF, fontSize: size, color: P.ink, letterSpacing: -size * 0.02, lineHeight: 1.22, textAlign: "center", wordBreak: "keep-all" }}>
    {splitLines(text).map((l, k) => {
      const i = l.indexOf(mark);
      return (
        <div key={k}>
          {i >= 0 ? (
            <>
              {l.slice(0, i)}
              <span style={{ borderBottom: `${Math.max(4, size / 22)}px solid ${P.or}`, paddingBottom: 3 }}>{mark}</span>
              {l.slice(i + mark.length)}
            </>
          ) : l}
        </div>
      );
    })}
  </div>
);

const est = (t: string) => Array.from(t).reduce((a, c) => a + (c === " " ? 16 : c.charCodeAt(0) > 0x2e80 ? 58 : 28), 0);

/** Lines for a caption: one line if it fits, else the most balanced break at a space that never splits `mark`. */
export const captionLines = (text: string, mark: string): string[] => {
  if (est(text) <= 920) return [text];
  const m0 = text.indexOf(mark), m1 = m0 + mark.length;
  let best: string[] = [text], bestScore = Infinity;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== " ") continue;
    if (m0 >= 0 && i > m0 && i < m1) continue;
    const a = text.slice(0, i), b = text.slice(i + 1);
    const sc = Math.max(est(a), est(b));
    if (sc < bestScore) { bestScore = sc; best = [a, b]; }
  }
  return best;
};

export const CAP = { top: 320, h: 176 };

/** Serif caption inside the safe area (max two lines at 66 px); marked phrase always stays on one line. */
export const ShortCaption: React.FC<{ text: string; mark: string; from: number; to: number }> = ({ text, mark, from, to }) => {
  const f = useCurrentFrame();
  const a = interpolate(f, [from, from + 10, to - 8, to], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const y = interpolate(f, [from, from + 16], [12, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: easeOut });
  if (a <= 0) return null;
  return (
    <div style={{ position: "absolute", left: 60, width: 960, top: CAP.top, height: CAP.h, display: "flex", alignItems: "center", justifyContent: "center", opacity: a, transform: `translateY(${y}px)` }}>
      <div style={{ fontFamily: SERIF, fontSize: 66, color: P.ink, letterSpacing: -1.3, lineHeight: 1.32, textAlign: "center", whiteSpace: "nowrap" }}>
        {captionLines(text, mark).map((l, k) => {
          const i = l.indexOf(mark);
          return (
            <div key={k}>
              {i >= 0 ? (
                <>
                  {l.slice(0, i)}
                  <span style={{ borderBottom: `4px solid ${P.or}` }}>{mark}</span>
                  {l.slice(i + mark.length)}
                </>
              ) : l}
            </div>
          );
        })}
      </div>
    </div>
  );
};
