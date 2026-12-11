import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { Copy } from "../copy";
import { C, typed } from "../theme";
import { Shell } from "../ui/Shell";
import { Caption, Fade } from "../ui/Bits";
import { Col, MaruMsg, UserMsg } from "../ui/Chat";

export const MemoryScene: React.FC<{ t: Copy }> = ({ t }) => {
  const f = useCurrentFrame();
  const m = t.memory;
  const center = (
    <Col top={84}>
      <Fade at={2} style={{ alignSelf: "center", fontSize: 14, color: C.mute, border: `1px solid ${C.line2}`, borderRadius: 99, padding: "4px 16px" }}>☀ {m.day}</Fade>
      <UserMsg at={24}>{typed(m.user, f, 26, 52)}</UserMsg>
      <MaruMsg at={66}>{typed(m.reply, f, 68, 104)}</MaruMsg>
      <Fade at={108} style={{ marginLeft: 36 }}>
        <div style={{ display: "inline-block", border: `1px solid ${C.pu2}`, color: C.pu2, borderRadius: 99, padding: "5px 16px", fontSize: 14 }}>{m.chip}</div>
      </Fade>
    </Col>
  );
  return (
    <AbsoluteFill>
      <Shell t={t.ui} child={{ at: 0 }} center={center} />
      <Caption text={m.cap} mark={m.mark} from={80} to={168} />
    </AbsoluteFill>
  );
};
