import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { Copy } from "../copy";
import { C, prog } from "../theme";
import { Shell } from "../ui/Shell";
import { Btn, Caption, Cursor, Fade } from "../ui/Bits";
import { Col, MaruMsg, UserMsg } from "../ui/Chat";
import { Avatar } from "../ui/Dog";

export const DelegateScene: React.FC<{ t: Copy }> = ({ t }) => {
  const f = useCurrentFrame();
  const d = t.delegate;
  const opened = f >= 150;
  const center = (
    <Col>
      <UserMsg at={4}>{d.user}</UserMsg>
      <MaruMsg at={26}>{d.ack}</MaruMsg>
      <Fade at={62} style={{ marginLeft: 36 }}>
        <div style={{ width: 640, background: C.bg, border: `1px solid ${opened ? C.line2 : C.pu2}`, borderRadius: 16, padding: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
            <Avatar kind="research" size={36} />
            <div>
              <div style={{ fontSize: 19, fontWeight: 700 }}>{opened ? d.opened : d.cardTitle}</div>
              <div style={{ fontSize: 14, color: C.mute }}>{d.cardWs}</div>
            </div>
          </div>
          <div style={{ fontSize: 13, color: C.pu2, letterSpacing: 2, marginBottom: 6 }}>{d.brief}</div>
          {[d.brief1, d.brief2, d.brief3].map((b, i) => (
            <Fade key={b} at={76 + i * 8} y={6} style={{ fontSize: 16.5, color: C.ink, padding: "3px 0", display: "flex", gap: 10 }}><span style={{ color: C.dim }}>{i + 1}.</span>{b}</Fade>
          ))}
          <div style={{ display: "flex", gap: 12, justifyContent: "flex-end", marginTop: 16, height: 42 }}>
            {opened ? <span style={{ color: C.ok, fontSize: 16, alignSelf: "center" }}>✓</span> : (<><Btn>{d.cancel}</Btn><Btn primary pressed={f >= 142 && f < 150}>{d.open}</Btn></>)}
          </div>
        </div>
      </Fade>
      {opened && <MaruMsg at={170}>{d.after}</MaruMsg>}
    </Col>
  );
  return (
    <AbsoluteFill>
      <Shell t={t.ui} inboxDot={f >= 62 && f < 150} child={{ at: 156, working: true }} statusBusy={f >= 156} center={center}
        overlay={<Cursor path={[{ f: 100, x: 1020, y: 700 }, { f: 138, x: 1062, y: 480 }, { f: 190, x: 1062, y: 480 }]} clicks={[144]} />} />
      <Caption text={d.cap} mark={d.mark} from={90} to={250} />
    </AbsoluteFill>
  );
};
