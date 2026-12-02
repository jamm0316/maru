import React from "react";
import { useCurrentFrame } from "remotion";
import { Copy } from "../copy";
import { prog } from "../ui/theme";
import { TL, WIN } from "./timeline";

// Replica of the Maru desktop app (app/renderer/index.html + style.css). Values are copied from that stylesheet;
// the few deliberate deviations (terminal font 20 px, text floor 12.4 px, narrower consent dialog) are noted inline.
const V = { bg: "#0B0907", panel: "#14100C", line: "#2B2119", ink: "#F3ECE4", mute: "#A89A8A", soft: "#CFC3B5", or: "#FF8A2A", or2: "#FFB46B", sel: "#2A1A0C" };
const SANS = `-apple-system, BlinkMacSystemFont, system-ui, "SF Pro Text", "Apple SD Gothic Neo", sans-serif`;
const SERIF = `"Noto Serif KR", "Nanum Myeongjo", "New York", "Iowan Old Style", Georgia, AppleMyungjo, serif`;
const TERM_FONT = `MaruHangul, "SF Mono", Menlo, monospace`;
const MIN = 12.4; // text floor (the real app uses 10-11 px for some labels)

export const FONT_CSS = `@font-face{font-family:'MaruHangul';src:local('Noto Serif KR'),local('Nanum Myeongjo'),local('AppleMyungjo');unicode-range:U+1100-11FF,U+3130-318F,U+AC00-D7A3}`;

type AgentSt = "idle" | "busy" | "waiting" | "turnEnded";
const sub = (n: number, w: number) => Math.max(n, w);

const Card: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => (
  <section style={{ background: V.panel, border: `1px solid ${V.line}`, borderRadius: 12, padding: 14, display: "flex", flexDirection: "column", gap: 10, flex: "none", boxSizing: "border-box", ...style }}>{children}</section>
);
const Eyebrow: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h2 style={{ margin: 0, fontFamily: SERIF, fontSize: MIN, letterSpacing: 2, color: V.mute, fontWeight: 600 }}>{children}</h2>
);
const Title: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h2 style={{ margin: 0, fontFamily: SERIF, fontSize: 15, fontWeight: 700 }}>{children}</h2>
);
const AddBtn: React.FC = () => (
  <span style={{ width: 24, height: 24, borderRadius: 6, border: "1px solid #4A3A2C", color: V.or2, fontSize: 16, lineHeight: "22px", textAlign: "center", boxSizing: "border-box" }}>+</span>
);
const TagHead: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ alignSelf: "flex-start", marginTop: 4, fontSize: MIN, fontWeight: 600, color: V.or2, border: "1px solid #4A3A2C", borderRadius: 999, padding: "2px 9px" }}>{children}</div>
);

const dotStyle = (st: AgentSt, f: number): React.CSSProperties => {
  const base: React.CSSProperties = { width: 8, height: 8, borderRadius: 4, flex: "none" };
  if (st === "busy") return { ...base, background: V.or, opacity: 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(f / 4.5)) };
  if (st === "waiting") return { ...base, background: V.or2, boxShadow: "0 0 0 3px rgba(255,180,107,.3)" };
  if (st === "turnEnded") return { ...base, background: "#8FCB8F", boxShadow: "0 0 0 2px rgba(143,203,143,.28)" };
  return { ...base, background: "#8FCB8F" };
};
const stColor = (st: AgentSt) => (st === "busy" || st === "waiting" ? V.or2 : st === "turnEnded" ? "#8FCB8F" : V.soft);

const Orb: React.FC<{ f: number }> = ({ f }) => (
  <svg width="132" height="132" viewBox="0 0 220 220" style={{ flex: "none" }}>
    <circle cx="110" cy="110" r="100" fill="none" stroke="#2B2119" strokeWidth="2" />
    <g transform={`rotate(${f * 0.8} 110 110)`}><circle cx="110" cy="110" r="92" fill="none" stroke="#FF8A2A" strokeWidth="3" strokeDasharray="120 40 30 40" strokeLinecap="round" /></g>
    <g transform={`rotate(${-f * 0.5} 110 110)`}><circle cx="110" cy="110" r="72" fill="none" stroke="#FFB46B" strokeWidth="2" strokeDasharray="8 10" /></g>
    <circle cx="110" cy="110" r="44" fill="#2A1A0C" stroke="#FF8A2A" strokeWidth="2" />
    <circle cx="110" cy="110" r="18" fill="#FF8A2A" />
  </svg>
);

const PartyRow: React.FC<{ name: string; role: string; model: string; lead?: boolean; working?: boolean; f: number }> = ({ name, role, model, lead, working, f }) => (
  <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 13, color: lead || working ? V.ink : V.mute, padding: "2px 0 5px", gap: 8 }}>
    <span><span style={{ display: "inline-block", width: 6, height: 6, marginRight: 7, borderRadius: 3, background: working ? V.or : lead ? "#6A4A2A" : "#4A3A2C", verticalAlign: "middle", opacity: working ? 0.6 + 0.4 * Math.sin(f / 5) : 1 }} /><b style={{ fontWeight: 600, color: working ? V.or : lead ? V.or : V.soft }}>{name}</b> {role}</span>
    <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
      {working && <span style={{ fontSize: MIN, color: V.or2 }}>…</span>}
      <span style={{ fontSize: MIN, color: V.mute }}>{model}</span>
    </span>
  </div>
);

const Ws: React.FC<{ name: string; path: string; st: AgentSt; label: string; active?: boolean; kid?: boolean; hassub?: boolean; badge?: string; subBtn?: string; l3?: React.ReactNode; f: number; style?: React.CSSProperties }> = ({ name, path, st, label, active, kid, hassub, badge, subBtn, l3, f, style }) => (
  <div style={{ position: "relative", display: "flex", alignItems: "stretch", borderRadius: 8, minHeight: 44, border: `1px solid ${active ? V.or : "transparent"}`, background: active ? V.sel : "transparent", marginLeft: kid ? 16 : 0, boxSizing: "border-box", ...style }}>
    {kid && <span style={{ position: "absolute", left: -10, top: -4, height: "calc(50% + 4px)", width: 9, borderLeft: "1px solid #3A2C20", borderBottom: "1px solid #3A2C20", borderBottomLeftRadius: 6 }} />}
    <div style={{ flex: "1 1 auto", minWidth: 0, display: "flex", alignItems: "center", gap: 10, padding: `8px 10px ${hassub ? 28 : 8}px`, color: V.ink }}>
      <span style={dotStyle(st, f)} />
      <span style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0, flex: "1 1 auto" }}>
        <span style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 6 }}>
          <span style={{ fontWeight: 600, fontSize: 14, whiteSpace: "nowrap" }}>{name}</span>
          <span style={{ fontSize: MIN, color: stColor(st), whiteSpace: "nowrap" }}>{label}</span>
        </span>
        <span style={{ fontSize: MIN, color: V.mute, whiteSpace: "nowrap" }}>{path}</span>
        {l3 && <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2px 8px", fontSize: MIN, color: V.mute }}>{l3}</span>}
      </span>
    </div>
    {badge && <span style={{ alignSelf: "center", marginRight: 6, padding: "2px 8px", borderRadius: 10, border: `1px solid ${V.or}`, background: "rgba(255,138,42,.14)", color: V.or2, fontSize: MIN, fontWeight: 600, whiteSpace: "nowrap" }}>{badge}</span>}
    {subBtn && <span style={{ position: "absolute", right: 4, bottom: 4, height: 18, padding: "0 6px", border: "1px solid #4A3A2C", borderRadius: 6, background: V.panel, color: V.or2, fontSize: MIN, lineHeight: "16px", whiteSpace: "nowrap", boxSizing: "border-box" }}>{subBtn}</span>}
  </div>
);

const Chip: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span style={{ fontSize: MIN, lineHeight: "15px", padding: "0 6px", borderRadius: 8, border: "1px solid #4A3A2C", color: V.or2, whiteSpace: "nowrap" }}>{children}</span>
);

const typed = (text: string, start: number, f: number) => {
  const cpf = Math.max(0.9, text.length / 30);
  const el = Math.max(0, f - start);
  const comma = text.indexOf(",") + 1;
  let chars = el * cpf;
  if (comma > 0 && chars > comma) chars = comma + Math.max(0, el - comma / cpf - 9) * cpf;
  return text.slice(0, Math.max(0, Math.min(text.length, Math.floor(chars))));
};

const Caret: React.FC<{ f: number }> = ({ f }) => (
  <span style={{ display: "inline-block", width: "0.55em", height: "1.05em", marginLeft: 2, verticalAlign: "-0.15em", background: V.or, opacity: Math.floor(f / 8) % 2 === 0 ? 1 : 0.15 }} />
);

const TermLine: React.FC<{ user?: boolean; children: React.ReactNode; style?: React.CSSProperties }> = ({ user, children, style }) => (
  <div style={{ display: "flex", gap: 10, fontSize: 20, lineHeight: 1.35, color: V.ink, background: user ? "#1A130D" : "transparent", padding: user ? "4px 8px" : "0 8px", borderRadius: 4, ...style }}>
    <span style={{ flex: "none", width: 16, color: user ? V.mute : V.ink }}>{user ? ">" : "●"}</span>
    <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{children}</span>
  </div>
);

export const RealApp: React.FC<{ t: Copy }> = ({ t }) => {
  const f = useCurrentFrame();
  const a = t.shorts.app;
  const inWin = (x: number, y: number) => ({ x, y });
  void inWin;

  // ---- agent states by beat ----
  const maruSt: AgentSt =
    f >= TL.modalIn && f < TL.click2 + 4 ? "waiting"
    : (f >= TL.enter && f < TL.reply1 + 16) || (f >= TL.enter2 && f < TL.ack + 22) || (f >= TL.chip - 10 && f < TL.r2 + 16) ? "busy" : "idle";
  const childVis = prog(f, TL.childIn, TL.childIn + 16);
  const childSt: AgentSt = f >= TL.ended ? "turnEnded" : "busy";
  const badge = f >= TL.badge;
  const label = (s: AgentSt) => (s === "idle" ? a.idle : s === "busy" ? a.busy : s === "waiting" ? a.waiting : a.turnEnded);
  const statusSub = maruSt === "busy" ? a.busySub : maruSt === "waiting" ? a.waitingSub : a.idleSub;

  // ---- todo hover/click ----
  const todoHover = f >= TL.hover && f < TL.camTerm[1];
  const pressed = f >= TL.click && f < TL.click + 5;

  // ---- terminal ----
  const inputText =
    f >= TL.click && f < TL.enter ? t.shorts.app.todoFill
    : f >= TL.typeStart && f < TL.enter2 ? typed(t.talk.user, TL.typeStart, f) : "";
  const inputActive = f >= TL.click && f < TL.enter || f >= TL.typeStart && f < TL.enter2 || f < TL.click || (f >= TL.enter && f < TL.typeStart) || f >= TL.enter2;
  void inputActive;
  const fade = (s: number) => prog(f, s, s + 10);

  const dlg = prog(f, TL.modalIn, TL.modalIn + 12) * (1 - prog(f, TL.modalOut, TL.modalOut + 10));

  return (
    <div style={{ position: "relative", width: WIN.w, height: WIN.h, background: V.bg, color: V.ink, fontFamily: SANS, fontVariantNumeric: "tabular-nums", display: "flex", flexDirection: "column", overflow: "hidden", borderRadius: 14, border: `1px solid ${V.line}`, boxSizing: "border-box" }}>
      <style>{FONT_CSS}</style>
      {/* top bar */}
      <header style={{ display: "flex", alignItems: "center", gap: 20, padding: "12px 24px", borderBottom: `1px solid ${V.line}`, background: "#0F0C09", flex: "none", height: 62, boxSizing: "border-box" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <svg width="36" height="36" viewBox="0 0 135 135"><rect width="135" height="135" rx="30.1" fill="#17110B" /><circle cx="67.5" cy="67.5" r="40" fill="none" stroke="#FF8A2B" strokeWidth="6" /><circle cx="67.5" cy="67.5" r="24" fill="none" stroke="#FF8A2B" strokeWidth="2" strokeDasharray="4 5" /><circle cx="67.5" cy="67.5" r="10" fill="#FF8A2B" /></svg>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontFamily: SERIF, fontWeight: 700, fontSize: 20, letterSpacing: 4, color: V.or, lineHeight: 1.2 }}>MARU</span>
            <span style={{ fontSize: MIN, color: V.mute }}>{a.brandSub}</span>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 14, flex: "1 1 360px", minWidth: 0 }}>
          <span style={{ fontWeight: 600, fontSize: 15, color: "#1A0F05", background: V.or, borderRadius: 6, padding: "4px 10px", whiteSpace: "nowrap" }}>{a.lv}</span>
          <div style={{ flex: "1 1 auto", display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: MIN, color: V.mute }}><span>{a.growthLeft}</span><span>{a.growthRight}</span></div>
            <div style={{ height: 8, background: "#241B14", borderRadius: 4, overflow: "hidden" }}><div style={{ height: 8, width: "72%", background: V.or, boxShadow: "0 0 12px rgba(255,138,42,.6)" }} /></div>
          </div>
          <span style={{ fontSize: 13, color: V.soft, border: "1px solid #4A3A2C", borderRadius: 8, padding: "7px 14px", whiteSpace: "nowrap" }}>{a.memOpen}</span>
        </div>
        <span style={{ fontSize: 13, color: V.ink }}>09:02</span>
      </header>

      <div style={{ flex: "1 1 auto", minHeight: 0, display: "flex", gap: 16, padding: 16 }}>
        {/* left */}
        <nav style={{ flex: "0 0 240px", display: "flex", flexDirection: "column", gap: 16, minHeight: 0 }}>
          <Card style={{ height: 264 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}><Eyebrow>{a.wsEyebrow}</Eyebrow><AddBtn /></div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <Ws name={a.maru} path="~/maru" st={maruSt} label={label(maruSt)} active hassub f={f} badge={badge ? a.reports : undefined} subBtn={a.subBtn} />
              {childVis > 0 && (
                <div style={{ height: 70 * childVis, opacity: childVis, overflow: "visible", transform: `translateY(${(1 - childVis) * -6}px)` }}>
                  <Ws kid name={a.childName} path={t.shorts.app.folderPath} st={childSt} label={label(childSt)} f={f} l3={<><Chip>shop</Chip>{f >= TL.ended && <span style={{ color: "#8FCB8F" }}>{a.repAt}</span>}</>} />
                </div>
              )}
              <Ws name={a.docsName} path="~/work/docs" st="idle" label={a.idle} f={f} />
            </div>
          </Card>
          <Card>
            <Eyebrow>{a.projEyebrow}</Eyebrow>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <TagHead>shop</TagHead>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, minHeight: 34, padding: "6px 10px", fontSize: 13 }}><span>{a.projShop}</span><span style={{ fontSize: MIN, color: V.mute, whiteSpace: "nowrap" }}>{a.open2}</span></div>
              <TagHead>docs</TagHead>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, minHeight: 34, padding: "6px 10px", fontSize: 13 }}><span>{a.projDocs}</span><span style={{ fontSize: MIN, color: V.mute, whiteSpace: "nowrap" }}>{a.open1}</span></div>
            </div>
          </Card>
        </nav>

        {/* terminal */}
        <main style={{ flex: "1 1 auto", minWidth: 0, display: "flex", flexDirection: "column", background: "#0E0B08", border: "1px solid #3A2A1C", borderRadius: 12, boxShadow: "0 0 0 1px rgba(255,138,42,.08), 0 0 40px rgba(255,138,42,.06)", overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 16px", borderBottom: `1px solid ${V.line}`, fontSize: 12, color: V.mute, flex: "none" }}>
            <span style={{ color: V.or }}>●</span><span>{a.maru}</span><span>~/maru</span><span style={{ marginLeft: "auto" }}>claude</span>
          </div>
          <div style={{ flex: 1, minHeight: 0, position: "relative", padding: "10px 12px", fontFamily: TERM_FONT, display: "flex", flexDirection: "column", justifyContent: "flex-end", gap: 10, overflow: "hidden" }}>
            <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: 40, background: "linear-gradient(#0E0B08, rgba(14,11,8,0))", zIndex: 2 }} />
            <div style={{ display: "flex", flexDirection: "column", gap: 10, opacity: 0.5 }}>
              <TermLine user>{a.prevUser}</TermLine>
              <TermLine>{a.prevReply}</TermLine>
              <TermLine>{a.prevTool}</TermLine>
              <div style={{ paddingLeft: 26, fontSize: 20, lineHeight: 1.35, color: V.mute }}>⎿ {a.prevSum}</div>
            </div>
            {f >= TL.enter && <TermLine user>{t.shorts.app.todoFill}</TermLine>}
            {f >= TL.reply1 && <div style={{ opacity: fade(TL.reply1) }}><TermLine>{t.shorts.replyFill}</TermLine></div>}
            {f >= TL.enter2 && <TermLine user>{t.talk.user}</TermLine>}
            {f >= TL.ack && <div style={{ opacity: fade(TL.ack) }}><TermLine>{t.talk.ack}</TermLine></div>}
            {f >= TL.chip && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, opacity: fade(TL.chip) }}>
                <TermLine><span style={{ fontSize: 17, color: V.or2, border: "1px solid #4A3A2C", background: V.sel, borderRadius: 999, padding: "1px 12px", whiteSpace: "nowrap" }}>{t.talk.reportChip}</span></TermLine>
                <div style={{ opacity: fade(TL.r1), paddingLeft: 26, fontSize: 20, lineHeight: 1.35 }}>{t.talk.reply1}</div>
                <div style={{ opacity: fade(TL.r2), paddingLeft: 26, fontSize: 20, lineHeight: 1.35, color: V.or2 }}>{t.talk.reply2}</div>
              </div>
            )}
            {/* input box */}
            <div style={{ border: "1px solid #5C4D40", borderRadius: 8, padding: "6px 10px", fontSize: 20, lineHeight: 1.35, display: "flex", gap: 10, minHeight: 44, boxSizing: "border-box", background: "#0E0B08" }}>
              <span style={{ color: V.mute, flex: "none" }}>&gt;</span>
              <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{inputText}<Caret f={f} /></span>
            </div>
            <div style={{ fontSize: 15, color: V.mute, padding: "0 8px" }}>{a.shortcuts}</div>
          </div>
        </main>

        {/* right */}
        <aside style={{ flex: "0 0 340px", display: "flex", flexDirection: "column", gap: 16, minHeight: 0 }}>
          <Card style={{ height: 164, flexDirection: "row", alignItems: "center", gap: 16, padding: 16 }}>
            <Orb f={f} />
            <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
              <Eyebrow>STATUS</Eyebrow>
              <span style={{ fontFamily: SERIF, fontWeight: 700, fontSize: 20, color: maruSt === "idle" ? V.mute : V.or }}>{label(maruSt)}</span>
              <span style={{ fontSize: 13, color: V.soft }}>{statusSub}</span>
            </div>
          </Card>
          <Card style={{ height: 196 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}><Eyebrow>{a.squadEyebrow}</Eyebrow><AddBtn /></div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <PartyRow f={f} name={a.maru} role={a.roles[0]} model="sonnet" lead working={maruSt === "busy"} />
              <PartyRow f={f} name="scout" role={a.roles[1]} model="haiku" />
              <PartyRow f={f} name="worker" role={a.roles[2]} model="sonnet" />
              <PartyRow f={f} name="expert" role={a.roles[3]} model="opus" />
            </div>
          </Card>
          <Card style={{ height: 250 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}><Title>{a.todoTitle}</Title><span style={{ fontSize: MIN, color: V.mute }}>{a.todoHint}</span></div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <TagHead>shop</TagHead>
              {[{ ti: a.todo1, p: a.todo1p, star: true }, { ti: a.todo2, p: a.todo2p, star: false }].map((it, i) => {
                const hot = i === 0 && todoHover;
                return (
                  <div key={i} style={{ display: "flex", alignItems: "stretch", gap: 4 }}>
                    <div style={{ flex: "1 1 auto", minWidth: 0, display: "flex", alignItems: "center", gap: 10, minHeight: 40, padding: "8px 12px", borderRadius: 8, border: `1px solid ${hot ? V.or : V.line}`, background: hot ? V.sel : "transparent", fontSize: 13, transform: i === 0 && pressed ? "scale(0.985)" : "none" }}>
                      <span style={{ flex: "none", width: 14, textAlign: "center", color: V.or }}>{it.star ? "★" : ""}</span>
                      <span style={{ flex: "1 1 auto", minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                        <span style={{ wordBreak: "keep-all" }}>{it.ti}</span>
                        <span style={{ fontSize: sub(MIN, 12.6), lineHeight: 1.4, color: V.mute, wordBreak: "keep-all" }}>{it.p}</span>
                      </span>
                    </div>
                    <div style={{ flex: "none", display: "flex", flexDirection: "column", justifyContent: "center", gap: 4 }}>
                      {["✓", "×"].map((c) => <span key={c} style={{ width: 26, height: 24, border: `1px solid ${V.line}`, borderRadius: 6, color: V.mute, fontSize: 13, lineHeight: "22px", textAlign: "center", boxSizing: "border-box", opacity: 0.65 }}>{c}</span>)}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        </aside>
      </div>

      {/* consent dialog (backdrop covers the whole window like the real app). Narrower than the real 760 px dialog so it can be read at camera scale. */}
      {dlg > 0 && (
        <div style={{ position: "absolute", inset: 0, background: "rgba(8,6,4,.78)", display: "flex", alignItems: "center", justifyContent: "center", opacity: dlg }}>
          <div style={{ width: 440, height: 320, boxSizing: "border-box", background: V.panel, border: "1px solid #3A2A1C", borderRadius: 14, boxShadow: "0 0 0 1px rgba(255,138,42,.1), 0 24px 80px rgba(0,0,0,.6)", padding: 22, display: "flex", flexDirection: "column", gap: 10, wordBreak: "keep-all" }}>
            <h2 style={{ margin: 0, fontFamily: SERIF, fontSize: 22, fontWeight: 700 }}>{t.talk.consentTitle}</h2>
            <div style={{ fontSize: 13.5, letterSpacing: 1, color: V.mute, marginTop: 2 }}>{a.folder}</div>
            <div style={{ fontSize: 17, color: V.ink, marginTop: -6 }}>{a.folderPath}</div>
            <div style={{ fontSize: 13.5, letterSpacing: 1, color: V.mute }}>{t.talk.briefLabel}</div>
            <div style={{ margin: "-6px 0 0", padding: "10px 12px", border: `1px solid ${V.line}`, borderRadius: 8, background: "#0E0B08", color: V.soft, fontSize: 17, lineHeight: 1.5 }}>
              {t.talk.brief.map((l) => <div key={l}>{l}</div>)}
            </div>
            <div style={{ marginTop: "auto", display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <span style={{ fontSize: 17, color: V.soft, border: "1px solid #4A3A2C", borderRadius: 8, padding: "0 16px", height: 40, lineHeight: "38px", boxSizing: "border-box" }}>{t.talk.cancel}</span>
              <span style={{ fontSize: 17, fontWeight: 700, color: "#1A0F05", background: V.or, border: `1px solid ${V.or}`, borderRadius: 8, width: 90, height: 40, lineHeight: "38px", textAlign: "center", boxSizing: "border-box", transform: f >= TL.click2 && f < TL.click2 + 5 ? "scale(0.94)" : "none" }}>{t.talk.open}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
