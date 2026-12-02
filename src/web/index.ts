/** `@sdarc/radio-kit/web`: unstyled React plumbing for product sites (moved from War Machines `apps/web`). */
export * from './router.js';
export * from './api.js';
export * from './remembered-key.js';
export * from './send-import.js';
export { KeyDialog, type KeyDialogProps } from './KeyDialog.js';
export { RememberKeyCheckbox } from './RememberKey.js';
/** Kit error hints, for clients (from the Workers-free part of `http`). */
export { ERROR_HINTS, type ApiErrorBody } from '../http/errors.js';
