const query = matchMedia('(prefers-reduced-motion: reduce)')
/** Somebody asked their system for less motion. */
export const calm = () => query.matches
