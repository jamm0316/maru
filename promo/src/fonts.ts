import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/noto-sans-kr/index.css";
import { continueRender, delayRender } from "remotion";

/** Korean is split into unicode-range subsets: load the ones the copy actually uses before rendering. */
export const loadFonts = (sample: string) => {
  const h = delayRender("fonts");
  Promise.all([
    document.fonts.load('400 20px "Inter Variable"', "Aa"),
    document.fonts.load('700 20px "Inter Variable"', "Aa"),
    document.fonts.load('400 20px "Noto Sans KR Variable"', sample),
    document.fonts.load('700 20px "Noto Sans KR Variable"', sample),
    document.fonts.load('500 20px "Noto Sans KR Variable"', sample),
  ]).then(() => continueRender(h)).catch(() => continueRender(h));
};
