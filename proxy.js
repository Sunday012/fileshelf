import {getNeonAuth} from './lib/neon.js';

// Limit the SDK's verifier exchange to the owner sign-in callback. Ordinary
// public browsing and authorization on management endpoints remain unchanged.
export function proxy(request) {
  return getNeonAuth().middleware({loginUrl:'/manage'})(request);
}
export const config={matcher:'/auth/callback'};
