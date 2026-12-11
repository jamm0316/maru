import React from "react";
import { AbsoluteFill } from "remotion";
import { Copy } from "../copy";
import { C, FONT, MONO } from "../theme";
import { Fade } from "../ui/Bits";

export const CloseScene: React.FC<{ t: Copy }> = ({ t }) => {
  const c = t.close;
  const i = c.line2.indexOf(c.mark) >= 0;
  return (
    <AbsoluteFill style={{ background: `radial-gradient(ellipse at 50% 40%, #1A1230 0%, ${C.bg} 62%)`, fontFamily: FONT, color: C.ink, alignItems: "center", justifyContent: "center" }}>
      <Fade at={4} style={{ display: "flex", alignItems: "center", gap: 18, marginBottom: 40 }}>
        <div style={{ width: 72, height: 72, borderRadius: 20, background: C.pu, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 42 }}>m</div>
        <div style={{ fontWeight: 700, fontSize: 52 }}>maru</div>
      </Fade>
      <Fade at={14} style={{ fontSize: 100, fontWeight: 800, letterSpacing: -2, lineHeight: 1.08, textAlign: "center" }}>
        <div>{c.line1}</div>
        <div style={{ color: i ? C.pu2 : C.ink }}>{c.line2}</div>
      </Fade>
      <Fade at={40} style={{ fontSize: 34, color: C.mute, marginTop: 30 }}>{c.sub}</Fade>
      <Fade at={60} style={{ marginTop: 44 }}>
        <div style={{ fontFamily: MONO, fontSize: 30, border: `1.5px solid ${C.pu2}`, borderRadius: 16, padding: "20px 34px", background: C.panel, color: C.ink }}>
          <span style={{ color: C.pu2 }}>$ </span>{c.cmd}
        </div>
      </Fade>
      <Fade at={80} style={{ fontSize: 22, color: C.dim, marginTop: 28 }}>{c.note}</Fade>
    </AbsoluteFill>
  );
};
