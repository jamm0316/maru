import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { Copy } from "../copy";
import { C, prog, typed } from "../theme";
import { Shell } from "../ui/Shell";
import { Dog } from "../ui/Dog";
import { Btn, Caption, Cursor, Fade } from "../ui/Bits";

export const StartScene: React.FC<{ t: Copy }> = ({ t }) => {
  const f = useCurrentFrame();
  const s = t.start;
  const text = s.examples[3];
  const clicked = f >= 105;
  const out = 1 - prog(f, 196, 228);
  const body = typed(text, f, 112, 150);
  const sendPulse = f >= 170 && f < 178;
  const center = (
    <div style={{ position: "absolute", inset: "52px 0 0 0", opacity: out }}>
      <Fade at={4} style={{ position: "absolute", top: 120, left: 0, right: 0, display: "flex", justifyContent: "center" }}><Dog kind="gray" px={8} /></Fade>
      <Fade at={10} style={{ position: "absolute", top: 210, left: 0, right: 0, textAlign: "center", fontSize: 42, fontWeight: 700, letterSpacing: -0.5 }}>{s.title}</Fade>
      <Fade at={20} style={{ position: "absolute", top: 272, left: 0, right: 0, textAlign: "center", fontSize: 17, color: C.mute }}>{s.sub}</Fade>
      <Fade at={30} style={{ position: "absolute", left: 32, right: 32, top: 330 }}>
        <div style={{ height: 112, border: `1px solid ${f >= 112 ? C.pu2 : C.line2}`, borderRadius: 16, padding: "18px 22px", fontSize: 19, position: "relative", background: C.bg }}>
          {body || <span style={{ color: C.dim }}>{t.ui.placeholder}</span>}
          <div style={{ position: "absolute", right: 14, bottom: 14 }}><Btn primary={f >= 150} pressed={sendPulse} style={{ opacity: f >= 150 ? 1 : 0.4, padding: "7px 20px" }}>{t.ui.send}</Btn></div>
        </div>
      </Fade>
      <div style={{ position: "absolute", left: 32, right: 32, top: 482, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        {s.examples.map((e, i) => (
          <Fade key={e} at={44 + i * 6}>
            <div style={{ height: 58, borderRadius: 12, border: `1px solid ${i === 3 && clicked ? C.pu2 : C.line2}`, background: i === 3 && clicked ? C.puBg : C.panel, display: "flex", alignItems: "center", gap: 12, padding: "0 18px", fontSize: 17 }}>
              <span style={{ fontSize: 20 }}>{s.icons[i]}</span>{e}
            </div>
          </Fade>
        ))}
      </div>
      <Fade at={70} style={{ position: "absolute", top: 618, left: 0, right: 0, textAlign: "center", fontSize: 14, color: C.dim }}>{s.hint}</Fade>
    </div>
  );
  return (
    <AbsoluteFill>
      <Shell t={t.ui} inboxDot={false} composer={false} center={center}
        overlay={<Cursor path={[{ f: 40, x: 1250, y: 330 }, { f: 100, x: 1180, y: 704 }, { f: 160, x: 1180, y: 704 }, { f: 172, x: 1362, y: 534 }]} clicks={[105, 172]} />} />
      <Caption text={s.cap} mark={s.mark} from={20} to={225} />
    </AbsoluteFill>
  );
};
