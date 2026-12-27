export interface Prng {
  next(): number;
}

/** SplitMix32 avalanche, with explicit unsigned wrapping. */
function splitMix32(value: number): number {
  let z = (value + 0x9e3779b9) >>> 0;
  z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
  z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
  return (z ^ (z >>> 15)) >>> 0;
}

export function deriveRunSeed(baseSeed: number, runIndex: number): number {
  const lo = baseSeed >>> 0;
  const hi = Math.floor(baseSeed / 0x100000000) >>> 0;
  return splitMix32(splitMix32(splitMix32(lo) ^ hi) ^ (runIndex >>> 0));
}

export function createPrng(seed: number): Prng {
  let state = seed >>> 0;
  return {
    next(): number {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), state | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
    },
  };
}
