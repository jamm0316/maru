import React from "react";
import { useCurrentFrame } from "remotion";
import { Copy } from "../copy";
import { C, SERIF, prog } from "../ui/theme";
import { TL } from "./timeline";

/** First question on a lost terminal-tab card, centred. */
export const HookScene: React.FC<{ t: Copy }> = ({ t }) => {
  const f = useCurrentFrame();
  const a = prog(f, 0, 10) * (1 - prog(f, TL.hookOut, TL.hookOut + 10));
  if (a <= 0) return null;
  return (
    <div style={{ position: "absolute", left: 120, top: 745, width: 840, height: 270, borderRadius: 22, background: C.bg, border: `1px solid ${C.line}`, overflow: "hidden", opacity: a, transform: `translateY(${(1 - prog(f, 0, 14)) * 18}px) rotate(-1.4deg)`, boxShadow: "0 30px 70px rgba(60,40,15,0.28)" }}>
      <div style={{ height: 52, background: C.topbar, borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center", gap: 10, padding: "0 20px" }}>
        {["#FF5F57", "#FEBC2E", "#28C840"].map((k) => (<span key={k} style={{ width: 14, height: 14, borderRadius: 7, background: k, opacity: 0.7 }} />))}
        <span style={{ marginLeft: 18, width: 150, height: 12, borderRadius: 6, background: C.btnLine }} />
      </div>
      <div style={{ height: 218, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 36px", boxSizing: "border-box" }}>
        <div style={{ fontFamily: SERIF, fontSize: 66, lineHeight: 1.2, color: C.ink, letterSpacing: -1.3, wordBreak: "keep-all", textAlign: "center" }}>{t.intro.q1}</div>
      </div>
    </div>
  );
};
