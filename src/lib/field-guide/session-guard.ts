/**
 * Tells an async operation whether the session that started it is still the live one. `begin()` captures the current session,
 * `invalidate()` ends it (a dialog closing), and after each await the operation checks `isCurrent(id)` before touching state.
 */
export function createSessionGuard() {
  let session = 0;
  return {
    begin: () => session,
    isCurrent: (id: number) => id === session,
    invalidate: () => {
      session += 1;
    },
  };
}
