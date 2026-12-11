import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { Copy } from "../copy";
import { C, MONO, prog } from "../theme";
import { Shell } from "../ui/Shell";
import { Caption, Fade } from "../ui/Bits";
import { Col, MaruMsg } from "../ui/Chat";

export const FileScene: React.FC<{ t: Copy }> = ({ t }) => {
  const f = useCurrentFrame();
  const d = t.file;
  const p = prog(f, 22, 50);
  const center = (
    <Col top={76}>
      <MaruMsg at={6}>{d.reply}</MaruMsg>
      <Fade at={24} style={{ marginLeft: 36 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, border: `1px solid ${C.pu2}`, background: C.puBg, borderRadius: 12, padding: "12px 16px" }}>
          <span style={{ fontSize: 22 }}>📄</span>
          <div><div style={{ fontSize: 16, fontWeight: 600 }}>{d.file}</div><div style={{ fontSize: 13, color: C.mute }}>{d.size}</div></div>
        </div>
      </Fade>
    </Col>
  );
  const preview = (
    <div style={{ position: "absolute", left: 756, top: 68, width: 988, height: 800, background: C.panel, border: `1px solid ${C.line}`, borderRadius: 16, overflow: "hidden", opacity: p, transform: `translateX(${(1 - p) * 60}px)` }}>
      <div style={{ padding: "16px 22px", borderBottom: `1px solid ${C.line}` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ flex: 1 }}><div style={{ fontSize: 18, fontWeight: 700 }}>{d.file}</div><div style={{ fontSize: 13, color: C.mute }}>~ · {d.size}</div></div>
          {d.btns.map((b) => <div key={b} style={{ border: `1px solid ${C.line2}`, borderRadius: 9, padding: "6px 14px", fontSize: 14 }}>{b}</div>)}
        </div>
        <div style={{ display: "inline-block", marginTop: 10, border: `1px solid ${C.line2}`, borderRadius: 9, padding: "5px 14px", fontSize: 14 }}>{d.close}</div>
      </div>
      <div style={{ padding: "28px 34px" }}>
        <Fade at={50} style={{ fontSize: 36, fontWeight: 700, letterSpacing: -0.5 }}>{d.h1}</Fade>
        <Fade at={64} style={{ fontSize: 20, color: C.ink, marginTop: 16 }}>{d.p}</Fade>
        <Fade at={80} style={{ fontSize: 26, fontWeight: 700, marginTop: 28 }}>{d.h2}</Fade>
        <div style={{ marginTop: 10 }}>
          {d.li.map((x, i) => <Fade key={x} at={94 + i * 12} y={6} style={{ fontSize: 19, padding: "6px 0", display: "flex", gap: 12 }}><span style={{ color: C.pu2 }}>•</span>{x}</Fade>)}
        </div>
        <Fade at={140} style={{ marginTop: 22, borderLeft: `3px solid ${C.pu}`, paddingLeft: 16, fontSize: 19, color: C.mute }}>{d.q}</Fade>
        <Fade at={152} style={{ marginTop: 22, background: C.bg, borderRadius: 10, padding: "14px 18px", fontFamily: MONO, fontSize: 15, color: C.mute }}>{d.file}</Fade>
      </div>
    </div>
  );
  return (
    <AbsoluteFill>
      <Shell t={t.ui} layout="preview" active="files" filesCount={f >= 20 ? 11 : 10} child={{ at: 0 }} center={center} preview={preview} />
      <Caption text={d.cap} mark={d.mark} from={40} to={195} />
    </AbsoluteFill>
  );
};
