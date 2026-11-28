/**
 * The colour claim test.
 *
 * The desk is a client-side protocol: a claim is stored in the browser and
 * nothing is sent to a server. That makes "did the address work?" hard to see
 * from outside. The colour closes the gap — a claim has a deterministic colour
 * derived from its three turning quantities, so the same claim arriving by any
 * of the three addresses must produce the same swatch.
 *
 * This file proves two things:
 *
 *   1. addressing — `/ad/ad-03/`, `#desk=ad-03` and the *shipped* manifest's
 *      `web+desk` handler all resolve to the same desk, and a claim link
 *      resolves to the same claim;
 *   2. the colour — the reading is stable, ignores the surface, follows the
 *      lease (blue), resets on heartbeat and disappears when the desk is swept.
 *
 *   npm run check:colour
 *
 * It runs after `vite build` (it reads the pre-rendered `/design` page and the
 * shipped manifest), so `npm run build` has already produced both.
 */
import { readFileSync } from 'node:fs'
import {
  LEASE_MS,
  claim as claimDesk,
  decodeClaim,
  emptyDesk,
  encodeClaim,
  heartbeat,
  type Claim,
} from '../src/lib/desk'
import { claimColour, deskColour } from '../src/lib/colour'
import { deskFromUrl, handoffLink, readAddress, readHandoff } from '../src/lib/desks'

const T0 = 1_700_000_000_000
const SITE = 'https://james-gibson.github.io/le.ad/'

let failures = 0
const results: string[] = []

function check(name: string, condition: boolean, detail = '') {
  if (condition) {
    results.push(`  ok  ${name}`)
  } else {
    failures += 1
    results.push(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

const claimOf = (overrides: Partial<Claim> = {}): Claim => ({
  seed: 'synapse',
  surface: 'desk',
  rung: 2,
  distance: 31,
  at: T0,
  ...overrides,
})

const held = (overrides: Partial<Claim> = {}) => claimDesk(emptyDesk('ad-03'), claimOf(overrides), T0).desk

// --- the reading -----------------------------------------------------------

const claim = claimOf()
const atClaim = claimColour(claim, T0)

check('a claim has a specific colour', atClaim.css === 'rgb(85, 132, 0)', atClaim.css)
check('the colour has a hex form', atClaim.hex === '#558400', atClaim.hex)
check(
  'the same claim read twice is the same colour',
  claimColour(claim, T0).hex === claimColour(claim, T0).hex,
)

// The three rotations are the claim's own quantities, so the surface cannot
// change them. `base`, `desk` and `relay` are the same claim from three routes.
for (const surface of ['base', 'desk', 'relay'] as const) {
  check(
    `surface ${surface} does not change the colour`,
    claimColour(claimOf({ surface }), T0).hex === atClaim.hex,
  )
}

// The desk id is furniture, not the claim: the same claim on another desk is
// the same colour, which is what lets the swatch be compared across addresses.
check(
  'the desk id does not change the colour',
  deskColour(held(), T0)?.hex === atClaim.hex,
)

// --- the lease is the wobble ----------------------------------------------

const midway = claimColour(claim, T0 + LEASE_MS / 2)
check('halfway through the lease the blue channel is half a turn', midway.blue === 128, String(midway.blue))
check('the rung and distance channels hold while the lease runs', midway.red === atClaim.red && midway.green === atClaim.green)

const heldMidway = held()
check('a live desk is painted', deskColour(heldMidway, T0 + 45_000) !== null)
check('a swept desk has no colour', deskColour(heldMidway, T0 + LEASE_MS) === null)
check('one millisecond before the sweep it still has one', deskColour(heldMidway, T0 + LEASE_MS - 1) !== null)

const beat = heartbeat(held(), 'synapse', T0 + 60_000)
check('a heartbeat is accepted', beat.ok)
check(
  'a heartbeat resets the blue channel',
  deskColour(beat.desk, T0 + 60_000)?.blue === 0,
  String(deskColour(beat.desk, T0 + 60_000)?.blue),
)

// A refused claim never gets a colour, because no desk is taken.
const refused = claimDesk(emptyDesk('ad-03'), claimOf({ rung: 0, distance: 0 }), T0)
check(
  'a claim refused at rung zero leaves no colour',
  !refused.ok && deskColour(refused.desk, T0) === null,
)

check(
  'two desks that received the same claim read the same colour',
  deskColour(claimDesk(emptyDesk('ad-01'), claimOf(), T0).desk, T0)?.hex ===
    deskColour(claimDesk(emptyDesk('ad-02'), claimOf(), T0).desk, T0)?.hex,
)

// --- addressing ------------------------------------------------------------
// The three forms in desk/install.md and desk/claiming.md. `web+desk` is not
// parsed by the app; the *manifest* rewrites it to a fragment first, so the
// test reads the manifest that actually ships.

const path = deskFromUrl(new URL(`${SITE}ad/ad-03/`))
const fragment = deskFromUrl(new URL(`${SITE}#desk=ad-03`))
check('the page form resolves the desk', path === 'ad-03', String(path))
check('the fragment form resolves the desk', fragment === 'ad-03', String(fragment))

let handler: string | undefined
try {
  const manifest = JSON.parse(readFileSync('dist/manifest.json', 'utf8')) as {
    protocol_handlers?: { protocol: string; url: string }[]
  }
  handler = manifest.protocol_handlers?.find((entry) => entry.protocol === 'web+desk')?.url
} catch (error) {
  check('the shipped manifest declares web+desk', false, (error as Error).message)
}
check('the shipped manifest declares web+desk', handler === './#desk=%s', String(handler))

if (handler) {
  const scheme = deskFromUrl(new URL(handler.replace('%s', 'ad-03'), SITE))
  check('the scheme form resolves the same desk', scheme === 'ad-03', String(scheme))
  check(
    'all three forms land on the same desk',
    path === fragment && fragment === scheme,
  )
}

check('the page form is an address, not a handoff', readAddress('#desk=ad-03') === 'ad-03')
check('a different desk is a different address', deskFromUrl(new URL(`${SITE}ad/ad-04/`)) === 'ad-04')
check('a desk that does not exist resolves to nothing', deskFromUrl(new URL(`${SITE}ad/ad-99/`)) === null)

// --- the link --------------------------------------------------------------
// A claim link is the only form that *takes* a desk, and it must decode to the
// same claim — and therefore the same colour — on every surface.

const link = handoffLink('ad-03', claim)
const token = link.split('claim=')[1]
const decoded = decodeClaim(token)
check('a claim link decodes', decoded !== null && decoded.seed === claim.seed)
check(
  'the link round-trips the claim',
  decoded !== null &&
    decoded.seed === claim.seed &&
    decoded.rung === claim.rung &&
    decoded.distance === claim.distance &&
    encodeClaim(decoded) === token,
)
check(
  'the link carries the same claim as the encoded claim',
  decoded !== null && claimColour(decoded, T0).hex === atClaim.hex,
)

const handoff = readHandoff(new URL(link).hash)
check('the handoff reads the desk and the claim', handoff?.desk === 'ad-03' && handoff.claim.seed === claim.seed)
check(
  'the handoff resolves the same colour',
  handoff !== null && claimColour(handoff.claim, T0).hex === atClaim.hex,
)
check('an address without a claim is not a handoff', readHandoff('#desk=ad-03') === null)

// --- the page actually paints it -------------------------------------------
// `/design` pre-renders one held desk (`ad-02`, rung 4, distance 118, at 0,
// expires 90s, read at 0). The lib and the component must agree.

const demo = claimColour(
  { seed: 'synapse', surface: 'desk', rung: 4, distance: 118, at: 0 },
  0,
)
let design = ''
try {
  design = readFileSync('dist/design/index.html', 'utf8')
} catch (error) {
  check('the pre-rendered design page is available', false, (error as Error).message)
}
if (design) {
  check(
    'the pre-rendered desk paints the derived colour',
    design.includes(`data-colour="${demo.hex}"`),
    demo.hex,
  )
  check('the swatch uses the derived rgb', design.includes(`background:${demo.css}`) || design.includes(`background: ${demo.css}`))
}

// --- report ----------------------------------------------------------------

console.log(results.join('\n'))
console.log(
  failures
    ? `\ncolour: ${failures} of ${results.length} assertions failed`
    : `\ncolour: ${results.length} assertions pass; a claim at rung 2, distance 31 reads ${atClaim.hex}`,
)
process.exit(failures ? 1 : 0)
