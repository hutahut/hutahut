/** The clock of this process, in whole seconds. The tests move it together with the clock of their chain. */
export const time = { offset: 0, now: () => Math.floor(Date.now() / 1000) + time.offset, ms: () => Date.now() + time.offset * 1000 }
