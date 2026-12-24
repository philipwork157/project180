/**
 * Sends saves one at a time per key (a set's clientUuid). While one is on its way, only the
 * newest value waits behind it, so an older save can never land after a newer one and win.
 * `send` reports its own success or failure; the queue only keeps the order.
 */
export function createSaveQueue<T>(send: (key: string, value: T) => Promise<unknown>) {
  const running = new Map<string, Promise<void>>()
  const waiting = new Map<string, T>()

  async function drain(key: string, first: T) {
    let value: T | undefined = first
    while (value !== undefined) {
      waiting.delete(key)
      try {
        await send(key, value)
      } catch {
        // send marks the failure itself; the next waiting value still goes.
      }
      value = waiting.get(key)
    }
    running.delete(key)
  }

  return {
    /** Save this value; resolves once this key has nothing left to send. */
    save(key: string, value: T): Promise<void> {
      const current = running.get(key)
      if (current) {
        waiting.set(key, value)
        return current
      }
      const p = drain(key, value)
      running.set(key, p)
      return p
    },
    /** Resolves once this key has nothing on its way. */
    settled(key: string): Promise<void> {
      return running.get(key) ?? Promise.resolve()
    },
    /** Resolves once nothing is on its way for any key (including saves started meanwhile). */
    async idle(): Promise<void> {
      while (running.size) await Promise.all([...running.values()])
    },
    /** Whether this key has a save on its way. */
    has: (key: string) => running.has(key),
    /** Keys with a save on its way. */
    get busy(): number {
      return running.size
    },
  }
}
