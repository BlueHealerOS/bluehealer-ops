/**
 * The Company workspace is off unless the build sets VITE_COMPANY_VIEW=1. The condition is replaced at build time,
 * so a normal build shows no Company menu item and the route renders nothing special.
 */
export const companyEnabled = import.meta.env.VITE_COMPANY_VIEW === '1';
