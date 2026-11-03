/** Firebase App-compatible no-op: Lovable Cloud is configured automatically. */
const app = {
  name: "[DEFAULT]",
  options: {} as Record<string, unknown>,
  automaticDataCollectionEnabled: false,
};
export function initializeApp(options?: Record<string, unknown>, _name?: string) {
  if (options) app.options = options;
  return app;
}
export function getApp() {
  return app;
}
export function getApps() {
  return [app];
}
export type FirebaseApp = typeof app;
