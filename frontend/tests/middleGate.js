// A gate in the middle of a square map, for trying the line through it, and what stands round it.

export const GATE = 1.5;
export const AT = [0.5, 0.5];
export const around = (degrees, far = 0.25) => [AT[0] + Math.cos((degrees * Math.PI) / 180) * far, AT[1] + Math.sin((degrees * Math.PI) / 180) * far];
export const upright = (id, at, over = {}) => ({ id, kind: "gate", name: "", at, orientation: 0, high: 1, raised: 0, ...over });
