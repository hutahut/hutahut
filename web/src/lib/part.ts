/** The part of the page that the end of an address names, for example `#security`. A broken one names nothing. */
export const partOf = (hash: string): HTMLElement | null => { try { return hash.length > 1 ? document.getElementById(decodeURIComponent(hash.slice(1))) : null } catch { return null } }
