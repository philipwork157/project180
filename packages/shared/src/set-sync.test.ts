import { describe, expect, it } from 'vitest'
import { type Board, reviveBoard, type SetState } from './board'
import { createSetSync } from './set-sync'

const set = (over: Partial<SetState> = {}): SetState => ({
  clientUuid: 'a',
  setNumber: 1,
  weight: '50',
  reps: '8',
  seconds: '',
  done: true,
  sync: 'idle',
  ...over,
})

/** A phone and a server whose answers the test decides. */
function phone(first: SetState = set()) {
  let board: Board = { 1: [first] }
  const calls: Array<{ kind: 'save' | 'remove'; uuid: string; ok: () => void; fail: () => void }> =
    []
  const call = (kind: 'save' | 'remove', uuid: string) =>
    new Promise<void>((resolve, reject) => {
      calls.push({ kind, uuid, ok: resolve, fail: () => reject(new Error('offline')) })
    })
  const patch = (exerciseId: number, uuid: string, change: Partial<SetState>) => {
    board = {
      ...board,
      [exerciseId]: (board[exerciseId] ?? []).map((s) =>
        s.clientUuid === uuid ? { ...s, ...change } : s,
      ),
    }
  }
  const sync = createSetSync({
    board: () => board,
    patch,
    save: (_id, s) => call('save', s.clientUuid),
    remove: (uuid) => call('remove', uuid),
  })
  return { sync, calls, patch, first: () => board[1]?.[0] as SetState, board: () => board }
}
const tick = () => new Promise((r) => setTimeout(r, 0))

describe('createSetSync', () => {
  it('finishes after a set is unticked while its save fails', async () => {
    const p = phone()
    void p.sync.push(1, p.first())
    void p.sync.untick(1, 'a')
    p.calls[0]?.fail()
    await tick()
    // The removal goes after the save, never before it.
    expect(p.calls.map((c) => c.kind)).toEqual(['save', 'remove'])
    p.calls[1]?.ok()
    expect(await p.sync.flush()).toBe(0)
    expect(p.first()).toMatchObject({ done: false, removing: false })
  })

  it('keeps an unticked set owed until the server has dropped it', async () => {
    const p = phone()
    void p.sync.untick(1, 'a')
    p.calls[0]?.fail()
    await tick()
    expect(p.first().removing).toBe(true)
    const blocked = p.sync.flush()
    p.calls[1]?.fail()
    expect(await blocked).toBe(1)
    const through = p.sync.flush()
    p.calls[2]?.ok()
    expect(await through).toBe(0)
  })

  it('ticking again after an untick ends as saved', async () => {
    const p = phone()
    void p.sync.untick(1, 'a')
    p.patch(1, 'a', { done: true })
    void p.sync.push(1, p.first())
    p.calls[0]?.ok()
    await tick()
    expect(p.calls.map((c) => c.kind)).toEqual(['remove', 'save'])
    p.calls[1]?.ok()
    expect(await p.sync.flush()).toBe(0)
    expect(p.first()).toMatchObject({ done: true, removing: false, sync: 'idle' })
  })

  it('still refuses while a ticked set has not saved', async () => {
    const p = phone()
    void p.sync.push(1, p.first())
    p.calls[0]?.fail()
    await tick()
    const flushed = p.sync.flush()
    p.calls[1]?.fail()
    expect(await flushed).toBe(1)
  })

  it('forgets everything on its way when the workout starts over', async () => {
    const p = phone()
    void p.sync.push(1, p.first())
    p.sync.reset()
    p.calls[0]?.fail()
    await tick()
    p.patch(1, 'a', { done: false, sync: 'idle' })
    expect(await p.sync.flush()).toBe(0)
  })

  it('takes an unticked set off after the app was closed', async () => {
    const p = phone(reviveBoard({ 1: [set({ done: false, removing: true })] })[1]?.[0])
    p.sync.retry()
    expect(p.calls).toMatchObject([{ kind: 'remove', uuid: 'a' }])
    p.calls[0]?.ok()
    await tick()
    expect(p.first().removing).toBe(false)
  })
})
