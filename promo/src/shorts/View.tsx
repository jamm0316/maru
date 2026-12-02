import React from "react";
import { useCurrentFrame } from "remotion";
import { Copy } from "../copy";
import { Cursor } from "../ui/Cursor";
import { C, WIN_SHADOW, SERIF, P, prog } from "../ui/theme";
import { RealApp } from "./RealApp";
import { ShortCaption } from "./common";
import { CAMS, TL, VP, WIN, camAt, toScreen } from "./timeline";

// Window-space targets for the cursor (checked against stills)
const TODO_CARD = { x: 950, y: 581 };
const OPEN_BTN = { x: 743, y: 548 };

const Key: React.FC = () => {
  const f = useCurrentFrame();
  const a = prog(f, TL.enterHint, TL.enterHint + 8) * (1 - prog(f, TL.enter + 14, TL.enter + 22));
  if (a <= 0) return null;
  const down = f >= TL.enter && f < TL.enter + 6;
  return (
    <div style={{ position: "absolute", left: 640, top: 590, opacity: a, transform: `translateY(${down ? 5 : 0}px)` }}>
      <div style={{ fontFamily: SERIF, fontSize: 44, color: P.ink, background: P.card, border: `2px solid ${P.line}`, borderBottom: `${down ? 3 : 8}px solid #CDBFA8`, borderRadius: 16, padding: "10px 30px", boxShadow: "0 10px 30px rgba(0,0,0,.35)" }}>Enter ↵</div>
    </div>
  );
};

/** Screen-recording view: the Maru app inside a rounded viewport, moved by a camera, plus captions and cursor. */
export const AppView: React.FC<{ t: Copy }> = ({ t }) => {
  const f = useCurrentFrame();
  const cam = camAt(f);
  const vis = prog(f, TL.winIn, TL.winIn + 18) * (1 - prog(f, TL.viewOut, TL.viewOut + 10));
  if (vis <= 0) return null;
  const c1 = toScreen(CAMS.todo, TODO_CARD.x, TODO_CARD.y);
  const c2 = toScreen(CAMS.dlg, OPEN_BTN.x, OPEN_BTN.y);
  const tip = (p: { x: number; y: number }) => ({ x: p.x - 3, y: p.y - 2 });
  return (
    <div style={{ position: "absolute", inset: 0, opacity: vis }}>
      <ShortCaption text={t.shorts.capMorning} mark={t.shorts.markMorning} from={TL.cap1[0]} to={TL.cap1[1]} />
      <ShortCaption text={t.shorts.capFill} mark={t.shorts.markFill} from={TL.cap2[0]} to={TL.cap2[1]} />
      <ShortCaption text={t.shorts.capDelegate} mark={t.shorts.markDelegate} from={TL.cap3[0]} to={TL.cap3[1]} />
      <ShortCaption text={t.captions.consent} mark={t.marks.consent} from={TL.capConsent[0]} to={TL.capConsent[1]} />
      <ShortCaption text={t.captions.talk} mark={t.marks.talk} from={TL.capTalk[0]} to={TL.capTalk[1]} />
      <ShortCaption text={t.shorts.capReport} mark={t.shorts.markReport} from={TL.cap5[0]} to={TL.cap5[1]} />
      <div style={{ position: "absolute", left: VP.x, top: VP.y, width: VP.w, height: VP.h, borderRadius: 28, overflow: "hidden", background: C.bg, boxShadow: WIN_SHADOW, border: `1px solid ${C.line}` }}>
        <div style={{ position: "absolute", left: 0, top: 0, width: WIN.w, height: WIN.h, transformOrigin: "0 0", transform: `translate(${VP.w / 2 - cam.cx * cam.s}px, ${VP.h / 2 - cam.cy * cam.s}px) scale(${cam.s})` }}>
          <RealApp t={t} />
        </div>
        <div style={{ position: "absolute", left: 0, top: 0, width: VP.w, height: 90, background: "linear-gradient(#0E0B08, rgba(14,11,8,0))", opacity: Math.max(0, 1 - Math.abs(Math.log(cam.s / CAMS.term.s)) * 8), pointerEvents: "none" }} />
        <div style={{ position: "absolute", left: -VP.x, top: -VP.y, width: 1080, height: 1920, pointerEvents: "none" }}>
          <Key />
        </div>
      </div>
      <Cursor keys={[{ f: TL.cursorIn, x: tip(c1).x + 150, y: tip(c1).y + 330 }, { f: TL.click - 10, ...tip(c1) }]} clicks={[TL.click]} show={[TL.cursorIn, TL.click + 14]} />
      <Cursor keys={[{ f: TL.cursor2In, x: tip(c2).x - 200, y: tip(c2).y + 120 }, { f: TL.click2 - 10, ...tip(c2) }]} clicks={[TL.click2]} show={[TL.cursor2In, TL.click2 + 14]} />
    </div>
  );
};
