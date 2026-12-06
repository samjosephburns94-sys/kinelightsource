/**
 * Gobos from Kinelight's own gobo library (the same images its gobo wheels show), in /public/gobos.
 * Black is the metal, the gaps are where the light comes through. Used by the gallery and the 3D stage.
 */
export type Gobo = { file: string; name: string; lobes: number; spin: number };

export const GOBOS: Gobo[] = [
  { file: "3-fold-swirl.svg", name: "3-fold swirl", lobes: 3, spin: 0.7 },
  { file: "5-pointed-star.svg", name: "5-pointed star", lobes: 5, spin: 0.25 },
  { file: "bubbles.svg", name: "Bubbles", lobes: 8, spin: 0.2 },
  { file: "circular-beams.svg", name: "Circular beams", lobes: 10, spin: 0.15 },
  { file: "8-radial-dot-rows.svg", name: "Radial dot rows", lobes: 8, spin: 0.3 },
  { file: "hypnotic-swirl.svg", name: "Hypnotic swirl", lobes: 8, spin: 0.9 },
  { file: "caro-flower.svg", name: "Caro flower", lobes: 6, spin: 0.3 },
  { file: "striped-iris.svg", name: "Striped iris", lobes: 9, spin: 0.5 },
  { file: "organic-fractures.svg", name: "Organic fractures", lobes: 5, spin: 0.1 },
  { file: "daisy-flower.svg", name: "Daisy flower", lobes: 10, spin: 0.25 },
  { file: "triangle-hexagon-pattern.svg", name: "Triangle hexagon", lobes: 6, spin: 0.1 },
  { file: "dot-spiral.svg", name: "Dot spiral", lobes: 7, spin: 0.6 },
];

/** The first six ride on the 3D stage's movers. */
export const STAGE_GOBOS = GOBOS.slice(0, 6);
