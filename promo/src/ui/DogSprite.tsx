import React from "react";
import { DOG_H, DOG_PATHS, DOG_W } from "./dogFrames";
import { P } from "./theme";

// 발 닿는 줄: 도트 그림에서 발바닥은 위에서 38번째 칸 아래다.
const GROUND = 38;

export type DogPose = keyof typeof DOG_PATHS;

/** 앱의 도트 강아지(한 색 실루엣, 오른쪽을 본다). left 는 그림 왼쪽 끝, baseline 은 발바닥 y(px). scale 은 정수만 쓴다. */
export const DogSprite: React.FC<{ pose: DogPose; left: number; baseline: number; scale?: number; opacity?: number; color?: string }> = ({
  pose, left, baseline, scale = 3, opacity = 1, color = P.ink,
}) => (
  <svg
    width={DOG_W * scale}
    height={DOG_H * scale}
    viewBox={`0 0 ${DOG_W} ${DOG_H}`}
    shapeRendering="crispEdges"
    style={{ position: "absolute", left, top: baseline - GROUND * scale, opacity, display: "block" }}
  >
    <path d={DOG_PATHS[pose]} fill={color} />
  </svg>
);
