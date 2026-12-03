import React from "react";
import { useCurrentFrame } from "remotion";
import { C } from "./theme";

// 그림 원본: app/renderer/index.html 의 SVG symbol (dog-golden, dog-poodle). 경로를 그대로 옮겼다.
// 색 원본: app/renderer/style.css 의 --dog-* 변수와 .ws .dog 배경.
const DOG_VARS = {
  "--dog-gold": "#D9A85E",
  "--dog-silver": "#B3AFAA",
  "--dog-white": "#EAE5DC",
  "--shade": "#000000",
  "--bg": C.bg,
} as React.CSSProperties;
const INK = "#22180F";
const BG = { golden: "#C3CCE2", poodle: "#DBD3BE" } as const;

export type Breed = keyof typeof BG;
export type BadgeState = "busy" | "turnEnded" | "idle";

const Golden: React.FC = () => (
  <>
    <g fill="var(--dog-gold)">
      <path d="M-1 25V13.2C2.4 12.2 6.4 13 9.4 15.6C12 17.8 13.6 21 14.2 25Z" />
      <ellipse cx="10" cy="11.4" rx="6.6" ry="6.2" />
      <path d="M12.4 10.2C15.8 9.2 20.4 9.8 21.8 12.2C22.6 14 21 16.2 17.4 16.4C15 16.5 13.2 15.6 12.4 14.2Z" />
      <path d="M5 6.6C2.2 7.4 1.6 12.6 3.2 16.2C5.2 16.6 7.4 13.8 8 9.8C7.6 7.8 6.4 6.6 5 6.6Z" />
    </g>
    <path fill="var(--shade)" opacity=".22" d="M5 6.6C2.2 7.4 1.6 12.6 3.2 16.2C5.2 16.6 7.4 13.8 8 9.8C7.6 7.8 6.4 6.6 5 6.6Z" />
    <path fill="var(--dog-white)" opacity=".4" d="M14.6 13.2C16.8 12.8 19.8 13 21.6 13.6C21.2 15.2 19.6 16.3 17.4 16.4C15.6 16.5 14.4 15.4 14.6 13.2Z" />
    <circle cx="11.4" cy="10" r="1.05" fill="var(--bg)" />
    <circle cx="15.4" cy="9.4" r=".75" fill="var(--bg)" />
    <ellipse cx="21.1" cy="12" rx="1.3" ry="1.05" fill="var(--bg)" />
    <path d="M20.8 13.4C20.4 14.6 19.2 15 18.2 14.7" fill="none" stroke="var(--bg)" strokeWidth=".6" strokeLinecap="round" />
  </>
);

const Poodle: React.FC = () => (
  <>
    <g fill="var(--dog-silver)">
      <path d="M-1 25V13.2C2.4 12.2 6.4 13 9.4 15.6C12 17.8 13.6 21 14.2 25Z" />
      <ellipse cx="10" cy="11.6" rx="6.2" ry="5.8" />
      <circle cx="7.4" cy="5.6" r="2.8" />
      <circle cx="10.6" cy="4.4" r="2.9" />
      <circle cx="13.8" cy="5.8" r="2.4" />
      <path d="M12.6 10.6C16 9.8 20.2 10.2 21.6 12.2C22.2 13.6 21 15 18 15.2C15.6 15.3 13.6 14.8 12.6 13.8Z" />
      <circle cx="4.4" cy="10.4" r="2.6" />
      <circle cx="3.8" cy="14.2" r="2.6" />
      <circle cx="4.8" cy="17.6" r="2.3" />
    </g>
    <g fill="var(--shade)" opacity=".2">
      <circle cx="4.4" cy="10.4" r="2.6" />
      <circle cx="3.8" cy="14.2" r="2.6" />
      <circle cx="4.8" cy="17.6" r="2.3" />
    </g>
    <circle cx="11.6" cy="10.4" r="1.05" fill="var(--bg)" />
    <circle cx="15.6" cy="10" r=".75" fill="var(--bg)" />
    <ellipse cx="21" cy="12.2" rx="1.2" ry="1" fill="var(--bg)" />
  </>
);

/** 작업 공간 목록의 강아지 얼굴(종류별 파스텔 바탕, 오른쪽 아래 상태 표지). 모양은 style.css 의 .ws .dog / .ws .sb 와 같다. */
export const DogFace: React.FC<{ breed: Breed; badge: BadgeState; size: number; rowBg: string }> = ({ breed, badge, size, rowBg }) => {
  const f = useCurrentFrame();
  const k = size / 28;
  const bs = 10 * k;
  const off = -4 * k;
  const ring = 2 * k;
  const common: React.CSSProperties = {
    position: "absolute", right: off, bottom: off, boxSizing: "border-box", width: bs, height: bs, borderRadius: "50%",
    background: rowBg, boxShadow: `0 0 0 ${ring}px ${rowBg}`,
  };
  let sb: React.CSSProperties = common;
  if (badge === "busy") sb = { ...common, border: `${2 * k}px solid ${C.or}`, borderRightColor: "transparent", transform: `rotate(${(f / 36) * 360}deg)` };
  else if (badge === "idle") sb = { ...common, background: C.ok };
  else sb = { ...common, background: `radial-gradient(circle, ${C.ok} 0 ${2 * k}px, ${rowBg} ${2 * k}px ${3 * k}px, ${C.ok} ${3 * k}px)` };
  const o = 0.75 * k;
  const outline = `drop-shadow(${o}px 0 0 ${INK}) drop-shadow(${-o}px 0 0 ${INK}) drop-shadow(0 ${o}px 0 ${INK}) drop-shadow(0 ${-o}px 0 ${INK})`;
  return (
    <span style={{ position: "relative", flex: "none", display: "block", width: size, height: size, borderRadius: 8 * k, background: BG[breed], overflow: "visible" }}>
      <span style={{ position: "absolute", inset: 0, borderRadius: 8 * k, overflow: "hidden" }}>
        <svg viewBox="0 0 24 24" width={size} height={size} style={{ display: "block", filter: outline, ...DOG_VARS }}>
          {breed === "golden" ? <Golden /> : <Poodle />}
        </svg>
      </span>
      <span style={sb} />
    </span>
  );
};
