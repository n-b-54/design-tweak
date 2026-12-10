import type {DesignToolsConfig} from './config'

export {DEFAULT_BREAKPOINTS, type Breakpoint, type DesignToolsConfig} from './config'

/** Typed helper for design-tools.config.ts (safe to import from server code). */
export const defineConfig = (c: DesignToolsConfig) => c
