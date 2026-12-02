import React from "react";
import { useCurrentFrame } from "remotion";
import { Copy } from "../copy";
import { Logo } from "../ui/Logo";
import { TwoLineMark } from "./common";
import { C, FONT, MONO, P, SERIF, WIN_SHADOW, prog } from "../ui/theme";
import { SHORTS } from "../timing";

export const URL_TEXT = "github.com/jamm0316/maru";

export const CloseScene: React.FC<{ t: Copy }> = ({ t }) => {
  const f = useCurrentFrame() - SHORTS.close;
  const inA = prog(f, -8, 6);
  const name = prog(f, 18, 34);
  const line = prog(f, 8, 30);
  const sub = prog(f, 30, 44);
  const url = prog(f, 36, 50);
  if (f < -8) return null;
  return (
    <div style={{ position: "absolute", inset: 0, opacity: inA }}>
      <div style={{ position: "absolute", left: 0, right: 0, top: 455, display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
        <Logo size={220} start={0 + SHORTS.close} />
        <span style={{ fontFamily: SERIF, fontSize: 72, color: P.ink, letterSpacing: -1.4, opacity: name }}>{t.title.name}</span>
      </div>
      <div style={{ position: "absolute", left: 60, width: 960, top: 825, opacity: line, transform: `translateY(${(1 - line) * 14}px)` }}>
        <TwoLineMark text={t.close.line} mark={t.close.mark} size={96} />
      </div>
      <div style={{ position: "absolute", left: 60, width: 960, top: 1109, textAlign: "center", fontFamily: FONT, fontSize: 32, lineHeight: 1.4, color: P.mute, wordBreak: "keep-all", opacity: sub }}>{t.close.sub}</div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 1204, display: "flex", justifyContent: "center", opacity: url, transform: `translateY(${(1 - url) * 10}px)` }}>
        <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 18, boxShadow: WIN_SHADOW, padding: "26px 40px", fontFamily: MONO, fontSize: 40, color: C.ink, whiteSpace: "nowrap" }}>
          <span style={{ color: C.or, marginRight: 18 }}>❯</span>{URL_TEXT}
        </div>
      </div>
    </div>
  );
};
