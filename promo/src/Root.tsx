import React from "react";
import { Composition } from "remotion";
import { Promo, PromoProps } from "./Promo";
import { FPS, TOTAL_FRAMES } from "./timing";
import { ALL_KO } from "./copy";
import { loadFonts } from "./fonts";

loadFonts(ALL_KO);
const common = { width: 1920, height: 1080, fps: FPS };

export const Root: React.FC = () => {

  return (
    <>
      <Composition id="MaruPromo" component={Promo} durationInFrames={TOTAL_FRAMES} {...common} defaultProps={{ lang: "en" } as PromoProps} />
      <Composition id="MaruPromoKo" component={Promo} durationInFrames={TOTAL_FRAMES} {...common} defaultProps={{ lang: "ko" } as PromoProps} />
    </>
  );
};
