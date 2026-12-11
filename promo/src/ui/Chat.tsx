import React from "react";
import { C } from "../theme";
import { Fade } from "./Bits";
import { Dog } from "./Dog";

export const UserMsg: React.FC<{ at: number; children: React.ReactNode }> = ({ at, children }) => (
  <Fade at={at} style={{ display: "flex", justifyContent: "flex-end" }}>
    <div style={{ maxWidth: 640, background: C.panel2, border: `1px solid ${C.line2}`, borderRadius: 16, padding: "12px 18px", fontSize: 18 }}>{children}</div>
  </Fade>
);
export const MaruMsg: React.FC<{ at: number; children: React.ReactNode }> = ({ at, children }) => (
  <Fade at={at} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
    <div style={{ marginTop: 4 }}><Dog kind="main" px={3} /></div>
    <div style={{ maxWidth: 760, fontSize: 18, lineHeight: 1.5, color: C.ink }}>{children}</div>
  </Fade>
);
export const Col: React.FC<{ children: React.ReactNode; top?: number; gap?: number }> = ({ children, top = 76, gap = 18 }) => (
  <div style={{ position: "absolute", left: 28, right: 28, top, display: "flex", flexDirection: "column", gap }}>{children}</div>
);
