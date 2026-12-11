import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { C, FONT, prog } from "../theme";
import { Avatar, Dog } from "./Dog";
import { Chipx, Spinner } from "./Bits";
import { Copy } from "../copy";

export const WIN = { w: 1760, h: 880 };

type Props = {
  t: Copy["ui"];
  child?: { at: number; working?: boolean }; // second workspace row (session dog)
  active?: "files" | "inbox" | null;
  inboxDot?: boolean;
  filesCount?: number;
  layout?: "full" | "preview";
  composer?: React.ReactNode | false;
  statusBusy?: boolean;
  center?: React.ReactNode;
  preview?: React.ReactNode;
  overlay?: React.ReactNode;
  headerExtra?: React.ReactNode;
};

const Widget: React.FC<{ x: number; y: number; w: number; h: number; title: string; children?: React.ReactNode }> = ({ x, y, w, h, title, children }) => (
  <div style={{ position: "absolute", left: x, top: y, width: w, height: h, background: C.panel, border: `1px solid ${C.line}`, borderRadius: 14, padding: 14, overflow: "hidden" }}>
    <div style={{ fontSize: 15, fontWeight: 700, color: C.ink, marginBottom: 10 }}>{title}</div>
    {children}
  </div>
);

export const Shell: React.FC<Props> = ({ t, child, active = null, inboxDot, filesCount = 10, layout = "full", composer, statusBusy, center, preview, overlay }) => {
  const f = useCurrentFrame();
  const pv = layout === "preview";
  const cp = child ? prog(f, child.at, child.at + 20) : 0;
  const cx = pv ? 206 : 416;
  const cw = pv ? 534 : 1034;
  return (
    <AbsoluteFill style={{ background: C.bg, fontFamily: FONT, color: C.ink }}>
      <div style={{ position: "absolute", left: 80, top: 40, width: WIN.w, height: WIN.h, borderRadius: 18, background: C.bg, border: `1px solid ${C.line}`, overflow: "hidden", boxShadow: "0 40px 120px rgba(0,0,0,.7), 0 0 0 1px #000", fontSize: 17 }}>
        {/* sidebar */}
        <div style={{ position: "absolute", left: 0, top: 0, width: 190, height: WIN.h, background: "#0E0E10", borderRight: `1px solid ${C.line}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "16px 14px" }}>
            <div style={{ width: 34, height: 34, borderRadius: 9, background: C.pu, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 19 }}>m</div>
            <div style={{ fontWeight: 700, fontSize: 19 }}>maru</div>
          </div>
          <div style={{ margin: "6px 10px", padding: 8, borderRadius: 10, background: "#26262C", display: "flex", gap: 10, alignItems: "center" }}>
            <Avatar kind="main" size={30} />
            <span style={{ fontSize: 16 }}>{t.wsMain}</span>
          </div>
          {child && (
            <div style={{ margin: "6px 10px", padding: 8, borderRadius: 10, background: cp > 0.5 ? "#17171B" : "transparent", display: "flex", gap: 10, alignItems: "center", opacity: cp, transform: `translateX(${(1 - cp) * -16}px)`, height: 46 * cp + 0, overflow: "hidden" }}>
              <Avatar kind="research" size={30} />
              <span style={{ fontSize: 14, flex: 1, whiteSpace: "nowrap" }}>{t.wsChild}</span>
              {child.working ? <Spinner size={13} /> : <span style={{ width: 8, height: 8, borderRadius: 8, background: C.or }} />}
            </div>
          )}
          <div style={{ padding: "16px 22px", color: C.mute, fontSize: 14, whiteSpace: "nowrap" }}>+&nbsp;&nbsp;{t.newWs}</div>
          <div style={{ padding: "6px 22px", color: C.mute, fontSize: 14, whiteSpace: "nowrap" }}>◷&nbsp;&nbsp;{t.past}</div>
          <div style={{ position: "absolute", left: 14, right: 14, bottom: 22 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: C.mute }}>
              <span style={{ background: C.pu, color: "#fff", borderRadius: 5, padding: "1px 6px", fontWeight: 700 }}>{t.lv}</span>{t.mem}
            </div>
            <div style={{ height: 4, borderRadius: 4, background: C.line2, marginTop: 8 }}><div style={{ width: "84%", height: 4, borderRadius: 4, background: C.pu }} /></div>
          </div>
        </div>
        {/* top shelf */}
        <div style={{ position: "absolute", left: 190, top: 0, right: 0, height: 54, borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center", gap: 8, padding: "0 16px" }}>
          <span style={{ fontWeight: 700, fontSize: 18, marginRight: 12 }}>{t.wsMain}</span>
          <div style={{ flex: 1 }} />
          <Chipx>{t.chips.status}</Chipx>
          <Chipx on={active === "inbox"} dot={inboxDot}>{t.chips.inbox} <span style={{ color: C.mute }}>1</span></Chipx>
          <Chipx>{t.chips.tasks} <span style={{ color: C.mute }}>6</span></Chipx>
          <Chipx on={active === "files"}>{t.chips.files} <span style={{ color: active === "files" ? C.pu2 : C.mute }}>{filesCount}</span></Chipx>
          <Chipx>{t.chips.projects} <span style={{ color: C.mute }}>1</span></Chipx>
          <Chipx>{t.chips.calendar}</Chipx>
          <Chipx>{t.chips.squads}</Chipx>
        </div>
        {/* widgets */}
        {!pv && (
          <>
            <Widget x={206} y={68} w={194} h={250} title={t.tasksW}>
              <div style={{ fontSize: 12, color: C.mute, background: C.panel2, display: "inline-block", padding: "2px 10px", borderRadius: 99, marginBottom: 8 }}>{t.tag}</div>
              {[t.task1, t.task2].map((s) => (
                <div key={s} style={{ background: C.panel2, borderRadius: 10, padding: "10px 12px", fontSize: 14.5, lineHeight: 1.35, marginBottom: 8 }}>{s}</div>
              ))}
            </Widget>
            <Widget x={1466} y={68} w={278} h={140} title={t.statusW}>
              <div style={{ display: "flex", justifyContent: "center", paddingTop: 6, opacity: statusBusy ? 1 : 0.8, transform: `translateY(${statusBusy ? Math.sin(f / 4) * 2 : 0}px)` }}><Dog kind="gray" px={6} sleepy={!statusBusy} /></div>
            </Widget>
            <Widget x={1466} y={224} w={278} h={170} title={t.projectsW}>
              {[t.proj1, t.proj2].map((s) => (
                <div key={s} style={{ background: C.panel2, borderRadius: 10, padding: "10px 12px", fontSize: 14.5, marginBottom: 8 }}>{s}</div>
              ))}
            </Widget>
          </>
        )}
        {/* center column */}
        <div style={{ position: "absolute", left: cx, top: 68, width: cw, height: 800, background: C.panel, border: `1px solid ${C.line}`, borderRadius: 16, overflow: "hidden" }}>
          <div style={{ height: 52, borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center", padding: "0 24px", fontSize: 14, color: C.mute, letterSpacing: 3 }}>
            <span style={{ flex: 1 }}>{t.readView}</span>
            {!pv && <span style={{ letterSpacing: 0, display: "flex", alignItems: "center", gap: 8, marginRight: 14 }}><span style={{ width: 30, height: 16, borderRadius: 16, background: C.line2, display: "inline-block" }} />{t.remote}</span>}
            <span style={{ letterSpacing: 1, border: `1px solid ${C.line2}`, borderRadius: 8, padding: "1px 12px" }}>···</span>
          </div>
          {center}
          {composer !== false && (
            <div style={{ position: "absolute", left: 20, right: 20, bottom: 18 }}>
              {composer ?? (
                <div style={{ border: `1px solid ${C.line2}`, borderRadius: 14, padding: "16px 18px", color: C.dim, fontSize: 16, background: C.panel }}>{t.placeholder}</div>
              )}
            </div>
          )}
        </div>
        {pv && preview}
        {overlay}
      </div>
    </AbsoluteFill>
  );
};
