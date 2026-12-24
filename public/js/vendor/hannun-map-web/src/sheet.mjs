export function createSheetState() {
    const states = ['focus', 'map', 'split', 'list'];
    let state = 'split', previous = 'split';
    return {
        state: () => state,
        set(next, remember = true) { if (states.includes(next) && next !== state) { if (remember) previous = state; state = next; } return state; },
        drag(delta) { if (Math.abs(delta) < 45) return state; return this.set(states[Math.max(0, Math.min(states.length - 1, states.indexOf(state) + (delta < 0 ? 1 : -1)))]); },
        toggle() { return this.set(state === 'list' ? 'split' : state === 'focus' ? 'map' : 'list'); },
        back() { const next = previous; previous = state; state = next; return state; }
    };
}
