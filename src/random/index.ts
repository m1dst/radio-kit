/**
 * `@sdarc/radio-kit/random`: a deterministic, platform-independent seeded PRNG for products that
 * need reproducible draws from an injected seed (Worked All's Bingo cards; War Machines' fleets).
 */
export { cyrb128, Prng } from './prng.js';
