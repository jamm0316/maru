// Scene durations (frames @30fps). TRANSITION frames overlap neighbours.
export const FPS = 30;
export const TRANSITION = 15;
export const SCENES = { start: 240, delegate: 270, live: 330, file: 210, memory: 180, close: 180 };
const total = (ds: number[]) => ds.reduce((a, b) => a + b, 0) - TRANSITION * (ds.length - 1);
export const TOTAL_FRAMES = total(Object.values(SCENES));
