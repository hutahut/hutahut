export type YardState = { light: number[]; frozen: number[]; wait: number; lid: number; coin: number | null }
export type Quality = 'high' | 'mid' | 'low'
export interface Yard {
  /** Where each hut stands, and the tip of its gable. */
  huts: { x: number; z: number; ry: number; tip: { x: number; y: number; z: number } }[]
  /** Over whose head a name goes: the five of the story first, then everybody else. New after every picture. */
  folk: { x: number; y: number; z: number }[]
  set(state: Partial<YardState>): void
  /** inn: 0 is behind the shut door, 1 is the whole yard. */
  camera(seconds: number, inn: number, still?: boolean): void
  lean(x: number, y: number): void
  resize(width: number, height: number, scale?: number): void
  render(seconds: number, still?: boolean): void
  warm(): Promise<void>
  /** Where a place in the yard falls on the canvas, in CSS pixels. */
  at(x: number, y: number, z: number): { x: number; y: number; ok: boolean }
  stop(): void
}
export function createYard(canvas: HTMLCanvasElement, options?: { quality?: Quality; keep?: boolean; view?: { p: number[]; l: number[]; fov: number }; only?: number[] }): Promise<Yard>
