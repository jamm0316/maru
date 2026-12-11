import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { Copy } from "../copy";
import { C, FONT, prog } from "../theme";
import { Shell } from "../ui/Shell";
import { Btn, Caption, Spinner } from "../ui/Bits";

/** A reply part: dashed outline appears at `at`, the content fills in at `fill`. */
const Part: React.FC<{ at: number; fill: number; label: string; w?: number | string; h: number; children: React.ReactNode }> = ({ at, fill, label, w = "100%", h, children }) => {
  const f = useCurrentFrame();
  const o = prog(f, at, at + 14);
  const c = prog(f, fill, fill + 18);
  return (
    <div style={{ position: "relative", width: w, height: h, opacity: o, flex: "none" }}>
      <div style={{ position: "absolute", inset: 0, borderRadius: 8, border: `1.5px dashed ${c > 0.5 ? C.line2 : C.pu2}`, opacity: 1 - c * 0.6, background: c < 0.2 ? "rgba(196,181,253,0.05)" : "transparent" }} />
      <div style={{ position: "absolute", left: 6, top: 3, fontSize: 10, color: C.pu2, opacity: 0.7 * (1 - c), fontFamily: FONT }}>{label}</div>
      <div style={{ position: "absolute", inset: 0, opacity: c, transform: `translateY(${(1 - c) * 6}px)`, padding: "8px 14px" }}>{children}</div>
    </div>
  );
};

export const LiveScene: React.FC<{ t: Copy }> = ({ t }) => {
  const f = useCurrentFrame();
  const l = t.live;
  const checkDone = (i: number) => f >= 175 + i * 32;
  const center = (
    <div style={{ position: "absolute", left: 0, right: 0, top: 52, bottom: 110, backgroundImage: `radial-gradient(${C.line2} 1.2px, transparent 1.4px)`, backgroundSize: "24px 24px", backgroundPosition: "12px 12px" }}>
      <div style={{ position: "absolute", left: 28, right: 28, top: 24, display: "flex", flexDirection: "column", gap: 16 }}>
        <Part at={8} fill={52} label="720 × 52" h={52}><div style={{ fontSize: 31, fontWeight: 700, letterSpacing: -0.5 }}>{l.h1}</div></Part>
        <div style={{ display: "flex", gap: 14 }}>
          {l.m.map(([k, v], i) => (
            <Part key={k} at={22 + i * 8} fill={74 + i * 12} label="240 × 92" w={300} h={92}>
              <div style={{ fontSize: 14, color: C.mute }}>{k}</div>
              <div style={{ fontSize: 38, fontWeight: 700, marginTop: 4 }}>{v}</div>
            </Part>
          ))}
        </div>
        <Part at={56} fill={118} label="720 × 168" h={168}>
          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", fontSize: 16 }}>
            {l.th.map((h) => <div key={h} style={{ color: C.mute, padding: "6px 4px", borderBottom: `1px solid ${C.line2}`, fontWeight: 600 }}>{h}</div>)}
            {l.rows.flat().map((c, i) => <div key={i} style={{ padding: "9px 4px", borderBottom: `1px solid ${C.line}` }}>{c}</div>)}
          </div>
        </Part>
        <Part at={92} fill={150} label="720 × 190" h={190}>
          <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>{l.checkTitle}</div>
          {l.checks.map((c, i) => {
            const d = checkDone(i);
            const act = !d && (i === 0 || checkDone(i - 1));
            return (
              <div key={c} style={{ display: "flex", alignItems: "center", gap: 12, padding: "5px 0", fontSize: 17, color: d ? C.ink : C.mute }}>
                <div style={{ width: 20, height: 20, borderRadius: 20, border: `1.5px solid ${d ? C.ok : act ? C.pu2 : C.line2}`, color: C.ok, fontSize: 13, display: "flex", alignItems: "center", justifyContent: "center", borderStyle: act ? "dashed" : "solid" }}>{d ? "✓" : ""}</div>{c}
              </div>
            );
          })}
        </Part>
      </div>
    </div>
  );
  const sec = 42 + Math.floor(f / 30);
  const comp = (
    <div>
      <div style={{ border: `1px solid ${C.line2}`, borderRadius: 14, padding: "14px 16px", display: "flex", alignItems: "center", gap: 12, background: C.panel }}>
        <span style={{ flex: 1, color: C.dim, fontSize: 16 }}>{t.ui.placeholder}</span><Btn style={{ padding: "6px 16px" }}>{t.ui.stop}</Btn>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, fontSize: 14, color: C.mute }}><Spinner size={13} />{t.ui.working}<span style={{ color: C.dim }}>· {t.ui.workingTime(sec)}</span></div>
    </div>
  );
  return (
    <AbsoluteFill>
      <Shell t={t.ui} child={{ at: 0, working: true }} statusBusy center={center} composer={comp} />
      <Caption text={l.cap} mark={l.mark} from={30} to={310} />
    </AbsoluteFill>
  );
};
