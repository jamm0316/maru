import React from "react";
import { AbsoluteFill, continueRender, delayRender } from "remotion";
import { COPY, Lang } from "./copy";
import { PAPER_BG } from "./ui/theme";
import { HookScene } from "./shorts/Hook";
import { AppView } from "./shorts/View";
import { CloseScene } from "./shorts/Close";
import { FONT_CSS } from "./shorts/RealApp";

export type ShortsProps = { lang: Lang };

export const Shorts: React.FC<ShortsProps> = ({ lang }) => {
  const t = COPY[lang];
  const [h] = React.useState(() => delayRender("fonts"));
  React.useEffect(() => {
    const done = () => continueRender(h);
    if (document.fonts && document.fonts.load) {
      document.fonts.load("20px MaruHangul", "가").then(done, done);
    } else done();
  }, [h]);
  return (
    <AbsoluteFill style={{ background: PAPER_BG }}>
      <style>{FONT_CSS}</style>
      <HookScene t={t} />
      <AppView t={t} />
      <CloseScene t={t} />
    </AbsoluteFill>
  );
};
