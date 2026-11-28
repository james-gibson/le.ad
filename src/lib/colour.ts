/**
 * The colour of a claim.
 *
 * A claim is four declared facts and a clock. Three of those quantities turn:
 *
 *   red     the rung it stands on      one sixth of a turn per rung
 *   green   the distance it declares   a fraction of that rung's ceiling
 *   blue    where it is in its lease   resets on heartbeat, absent when swept
 *
 * Each turn is reduced to one byte, and three bytes are RGB. That is the whole
 * mapping: not a hash, not an identity — a *reading* of the claim's position on
 * the lattice, which a reader can check by eye.
 *
 * Two properties make it a test rather than decoration:
 *
 *   1. the surface a claim is declared from (`base`, `desk`, `relay`) is not in
 *      it, and neither is the desk id. The same claim is the same colour
 *      whichever address it arrived by — which is what "addressing works"
 *      means for a claim that is stored nowhere but the browser.
 *   2. the blue channel is read from `expires`, so a heartbeat snaps it back to
 *      zero and a swept desk has no colour at all. Silence is not a state, and
 *      the colour is the cheapest place to see that.
 *
 * The colour is a reading, never an ink: it is painted as a single swatch,
 * `aria-hidden`, and the hex is printed beside it. It never carries text.
 */
import { LEASE_MS, RUNGS, sweep, type Claim, type Desk, type Rung } from './desk'

/** A full turn, as one byte per channel. */
const TURN = 255

export type Rotation = {
  /** rung / 6, the standing the claim declares */
  readonly red: number
  /** distance / the rung's ceiling, the drift it declares */
  readonly green: number
  /** position in the lease, the clock that can be reset */
  readonly blue: number
}

export type ClaimColour = Rotation & {
  readonly hex: string
  readonly css: string
}

export type Reading = {
  readonly rung: Rung
  readonly distance: number
  readonly at: number
  /** epoch ms at which the lease ends — the claim's own, or the desk's */
  readonly expires: number
  /** epoch ms of the reading itself */
  readonly now: number
}

/** A fraction of a turn, as a byte. Out-of-range input is pinned, not wrapped. */
function turn(fraction: number): number {
  if (!Number.isFinite(fraction)) return 0
  const clamped = Math.min(1, Math.max(0, fraction))
  return Math.round(clamped * TURN)
}

function hexByte(byte: number): string {
  return byte.toString(16).padStart(2, '0').toUpperCase()
}

export function rotations(reading: Reading): Rotation {
  const ceiling = RUNGS[reading.rung].max
  const start = reading.expires - LEASE_MS
  return {
    red: turn(reading.rung / (RUNGS.length - 1)),
    green: ceiling === 0 ? 0 : turn(reading.distance / ceiling),
    blue: turn((reading.now - start) / LEASE_MS),
  }
}

export function toColour(rotation: Rotation): ClaimColour {
  const hex = `#${hexByte(rotation.red)}${hexByte(rotation.green)}${hexByte(rotation.blue)}`
  return {
    ...rotation,
    hex,
    css: `rgb(${rotation.red}, ${rotation.green}, ${rotation.blue})`,
  }
}

/** The colour a claim would be if it were read now. */
export function claimColour(claim: Claim, now: number): ClaimColour {
  return toColour(
    rotations({
      rung: claim.rung,
      distance: claim.distance,
      at: claim.at,
      expires: claim.at + LEASE_MS,
      now,
    }),
  )
}

/**
 * The colour a desk is showing now, or null when it is empty.
 *
 * A swept desk is empty by the same rule the protocol uses, so an expired lease
 * returns no colour — never a stale one. A heartbeat moves `expires`, which
 * puts the blue channel back at zero without changing the claim.
 */
export function deskColour(desk: Desk, now: number): ClaimColour | null {
  const current = sweep(desk, now)
  if (!current.holder || current.expires === null) return null
  return toColour(
    rotations({
      rung: current.holder.rung,
      distance: current.holder.distance,
      at: current.holder.at,
      expires: current.expires,
      now,
    }),
  )
}
