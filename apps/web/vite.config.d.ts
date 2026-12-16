/**
 * The API is served separately (apps/api). In development the Vite dev server
 * proxies /api to it so the SPA can use same-origin relative URLs and never
 * hard-code a backend host into the bundle.
 */
declare const _default: import("vite").UserConfig;
export default _default;
