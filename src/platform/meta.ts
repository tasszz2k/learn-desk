// Replaces chrome.runtime.getManifest. Values come from package.json through
// the `define` block in vite.config.ts.

export const APP_NAME: string = __APP_NAME__;
export const APP_VERSION: string = __APP_VERSION__;
