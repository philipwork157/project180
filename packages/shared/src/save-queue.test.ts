import { describe, expect, it } from 'vitest'
import { createSaveQueue } from './save-queue'

/** A send whose calls finish only when the test says so. */
function manualSend() {
  const calls: Array<{ key: string; value: number; finish: (ok: boolean) => void }> = []
  const send = (key: string, value: number) =>
    new Promise<void>((resolve, reject) => {
      calls.push({ key, value, finish: (ok) => (ok ? resolve() : reject(new Error('offline'))) })
    })
  return { calls, send }
}

const tick = () => new Promise((r) => setTimeout(r, 0))

describe('createSaveQueue', () => {
  it('sends one save per key at a time and only the newest waiting value', async () => {
    const { calls, send } = manualSend()
    const q = createSaveQueue(send)
    void q.save('a', 1)
    void q.save('a', 2)
    void q.save('a', 3)
    expect(calls.map((c) => c.value)).toEqual([1])
    calls[0]?.finish(true)
    await tick()
    // 2 was replaced by 3 while 1 was on its way: the older value never goes after the newer.
    expect(calls.map((c) => c.value)).toEqual([1, 3])
    calls[1]?.finish(true)
    await q.idle()
    expect(q.busy).toBe(0)
  })

  it('keeps going after a failed save and runs other keys side by side', async () => {
    const { calls, send } = manualSend()
    const q = createSaveQueue(send)
    void q.save('a', 1)
    void q.save('b', 10)
    void q.save('a', 2)
    expect(calls.map((c) => `${c.key}${c.value}`)).toEqual(['a1', 'b10'])
    calls[0]?.finish(false)
    await tick()
    expect(calls.map((c) => `${c.key}${c.value}`)).toEqual(['a1', 'b10', 'a2'])
    calls[1]?.finish(true)
    calls[2]?.finish(true)
    await q.idle()
    expect(q.busy).toBe(0)
  })

  it('idle waits for saves started while waiting', async () => {
    const { calls, send } = manualSend()
    const q = createSaveQueue(send)
    void q.save('a', 1)
    let done = false
    const idle = q.idle().then(() => {
      done = true
    })
    void q.save('b', 2)
    calls[0]?.finish(true)
    await tick()
    expect(done).toBe(false)
    calls[1]?.finish(true)
    await idle
    expect(done).toBe(true)
  })

  it('settled resolves at once for a key with nothing on its way', async () => {
    const q = createSaveQueue(async () => undefined)
    await expect(q.settled('nothing')).resolves.toBeUndefined()
  })
})
