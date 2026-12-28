/** Types for log.mjs, for the tests that compare core/log.ts with it. */
export function root(leaves: Uint8Array[]): Uint8Array
export function inclusionProof(index: number, leaves: Uint8Array[]): Uint8Array[]
export function consistencyProof(oldSize: number, leaves: Uint8Array[]): Uint8Array[]
