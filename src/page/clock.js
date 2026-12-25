// Song time. The player is the clock: between its reports this counts forward, and every report pulls it back in line.
export function makeClock(now = () => performance.now()) {
  let on = false, base = 0, at = now(), last = -1, lastAt = 0, odd = null, slip = 0, slipAt = 0
  const raw = n => (on ? base + (n - at) / 1000 : base), set = (p, n) => { base = p; at = n; slip = 0; odd = null }
  const time = (n = now()) => raw(n) + slip * Math.exp(-(n - slipAt) / 140)
  return {
    time, get on() { return on }, error: 0, jumps: 0,
    reset() { on = false; set(0, now()); last = -1 },
    // s = {state, pos, at}: at is when pos was read, on this clock
    hear(s) {
      const n = s.at
      if (s.state !== 'playing') { if (on || Math.abs(s.pos - base) > 0.04) { on = false; set(s.pos, n) } last = s.pos; lastAt = n; return }
      // it says playing but the song isn't moving yet: hold still until it does
      if (s.pos === last && n - lastAt > 90) { if (on) { on = false; set(s.pos, n) } return }
      const first = !on || last < 0; last = s.pos; lastAt = n
      if (first) { set(s.pos, n); on = true; return }
      const e = s.pos - raw(n); this.error = e
      if (Math.abs(e) > 0.25) { if (odd != null && Math.abs(e - odd) < 0.15) { this.jumps++; set(s.pos, n) } else odd = e; return }
      odd = null
      const m = now(), shown = time(m), by = e * (Math.abs(e) > 0.02 ? 0.7 : 0.2); base += by; slip = 0; slip = shown - raw(m); slipAt = m
    },
    jump(p) { set(Math.max(0, p), now()); last = -1 },
  }
}
