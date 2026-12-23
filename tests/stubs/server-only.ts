/**
 * Vitest stub for the `server-only` package (whose real index throws outside
 * react-server conditions). Unit tests import server modules (sculta/script)
 * directly, so the guard is neutralized here — alias wired in vitest.config.ts.
 */
export default {};
