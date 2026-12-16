// Tiny external stores for HUD widgets that change rarely (on events, not per
// frame). The 10 Hz sim state stays in Game's ref; these carry only UI state.

function createStore(initial) {
  let value = initial
  const listeners = new Set()
  return {
    get: () => value,
    set(next) {
      if (Object.is(next, value)) return
      value = next
      for (const listener of listeners) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

// Bottom-centre interaction prompt: { key, label } or null. Empty for now —
// future mechanics call setInteraction({ key: 'F', label: 'FEEL DOOR' }).
export const interactionStore = createStore(null)

export function setInteraction(prompt) {
  interactionStore.set(prompt ?? null)
}

export function clearInteraction() {
  interactionStore.set(null)
}

// Bottom-right coworker roster: [{ id, name, state }] where state is one of
// 'evacuating' | 'help' | 'silent'. Stays empty until NPCs exist.
export const teamStore = createStore([])

export function setTeam(entries) {
  teamStore.set(entries ?? [])
}
