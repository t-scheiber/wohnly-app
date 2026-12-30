/**
 * A receipt can change while a status request is in flight. A newer read,
 * a purchase/restore result, or sign-out must invalidate that old request.
 */
export function createStoreMonitor<T>(
  read: () => Promise<T>,
  publish: (result: T | undefined) => void,
  isPaid: (result: T) => boolean,
) {
  let revision = 0;
  let disposed = false;
  let paid = false;

  function receive(result: T) {
    if (disposed) return;
    revision++;
    paid = isPaid(result);
    publish(result);
  }

  async function refresh() {
    if (disposed) return;
    const current = ++revision;
    try {
      const result = await read();
      if (current === revision) receive(result);
    } catch {
      // A failed refresh neither revokes a paid receipt nor confirms free.
      if (current === revision && !paid) publish(undefined);
    }
  }

  return {
    refresh,
    receive,
    dispose() {
      disposed = true;
      revision++;
    },
  };
}
