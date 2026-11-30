declare const __APP_VERSION__: string | undefined;

/** The commit this build was made from, set at build time. `dev` when it is not known. */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
