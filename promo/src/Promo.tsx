import React from "react";
import { Easing, AbsoluteFill } from "remotion";
import { linearTiming, TransitionSeries } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { COPY, Lang } from "./copy";
import { SCENES, TRANSITION } from "./timing";
import { StartScene } from "./scenes/Start";
import { DelegateScene } from "./scenes/Delegate";
import { LiveScene } from "./scenes/Live";
import { FileScene } from "./scenes/File";
import { MemoryScene } from "./scenes/Memory";
import { CloseScene } from "./scenes/Close";
import { C } from "./theme";

export type PromoProps = { lang: Lang };
const els = { start: StartScene, delegate: DelegateScene, live: LiveScene, file: FileScene, memory: MemoryScene, close: CloseScene };

export const Promo: React.FC<PromoProps> = ({ lang }) => {
  const t = COPY[lang];
  const parts: React.ReactNode[] = [];
  (Object.keys(SCENES) as (keyof typeof SCENES)[]).forEach((k, i) => {
    const E = els[k];
    if (i > 0) parts.push(<TransitionSeries.Transition key={`t${k}`} presentation={fade()} timing={linearTiming({ durationInFrames: TRANSITION, easing: Easing.inOut(Easing.ease) })} />);
    parts.push(<TransitionSeries.Sequence key={k} durationInFrames={SCENES[k]}><E t={t} /></TransitionSeries.Sequence>);
  });
  return <AbsoluteFill style={{ background: C.bg }}><TransitionSeries>{parts}</TransitionSeries></AbsoluteFill>;
};
