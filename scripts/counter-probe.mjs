/**
 * Live probe of POST /api/counter, the "targeted" difficulty of v0.4.
 *
 * The deployed endpoint must hand back Jev's pick (source=jev) out of the client's own shortlist,
 * labelled with an intent that describes the player's last settled build. No key is needed here:
 * JEV_API_KEY stays on the server (JEV_MODE must be `on` or `matchmaker_only` there).
 *
 * Usage: node scripts/counter-probe.mjs [baseUrl]     (default https://rig-zero.pages.dev)
 *                                              [--dry-run]  (print the requests, send nothing)
 *
 * One call per scenario. The endpoint takes one call per network every 10s, so they run 11s apart.
 * Exit code 0 only when every scenario passes.
 *
 * The codes below are real launches (V2 challenge codes of legal builds of their round):
 *   r1        round 1 starter: one rocket at 1.00x
 *   r2        rocket + spring
 *   r3hot     rocket, anvil, magnet at 1.60x (heavy, hot knob)
 *   r3trick   rocket, wedge, oil sprayer (tricky)
 *   r3thermo  rocket, gas canister, bomb (blast)
 * `allowed` per scenario is the label set the server derives from that last build
 * (`counterIntentOptions`): the closed intents that describe it, plus the fair rival.
 * `history` is one entry per settled round (the build of the round's last launch) and `defeats`
 * the rounds lost so far, exactly as the client folds its run log (`settledLaunches`).
 */
import { performance } from 'node:perf_hooks';

const args = process.argv.slice(2);
const BASE = (args.find((a) => !a.startsWith('--')) || 'https://rig-zero.pages.dev').replace(/\/$/, '');
const DRY = args.includes('--dry-run');

const r1 = 'V2AAAAAAAAABAAAACR';
const r2 = 'V2AAAJAAAAABAAAAD9';
const r3hot = 'V2AAAHAQAAABAAANPK';
const r3trick = 'V2AAAKALAAABAAAAGX';
const r3thermo = 'V2AAAFAPAAABAAAAGX';
const cand = (name, vsCode, winRate) => ({ name, vsCode, winRate, hullLeft: 1 - winRate * 0.6 });

const SCENARIOS = [
  {
    what: 'poison round 6 is refused before anything is asked',
    want: 'bad_round',
    body: { v: 1, round: 6, defeats: 0, history: [{ round: 1, won: true, vsCode: r1 }], candidates: [cand('@DUCK_LORD', 'V2AAAAAVAAABAAAAHH', 0)] },
  },
  {
    what: 'round 2 after the starter rocket',
    body: {
      v: 1,
      round: 2,
      defeats: 0,
      history: [{ round: 1, won: true, vsCode: r1 }],
      candidates: [cand('@SPRINGY_BOI', 'V2AAAJAAAAACAAAAEM', 0), cand('@NOODLE_ARM', 'V2AAAAAVAAABAAABHZ', 0), cand('@DUCK_LORD', 'V2AAAAAVAAABAAAAHH', 0), cand('@RUST_ROCKET', 'V2AAAAAAAPACAAAFKP', 1)],
    },
    allowed: ['anti_thermo', 'balanced_rival'],
  },
  {
    what: 'round 4 after a heavy build on a hot knob (round 3 cost a cell, taken on the retry)',
    body: {
      v: 1,
      round: 4,
      defeats: 1,
      history: [
        { round: 1, won: true, vsCode: r1 },
        { round: 2, won: true, vsCode: r2 },
        { round: 3, won: true, vsCode: r3hot },
      ],
      candidates: [cand('@TURBO_GRANDMA', 'V2CAAJAVAAABAAAAJ7', 0.5), cand('@SCREAM_BEAN', 'V2AAAJAWAUABAAAAQV', 0.5), cand('@MAG_BARON', 'V2AAAJAAAQABAAAAJM', 1), cand('@PICKLE_MECH', 'V2AAAMAVAAAFAAADNK', 1)],
    },
    allowed: ['anti_heavy', 'anti_overclock', 'balanced_rival'],
  },
  {
    what: 'round 4 after a tricky build (wedge, oil)',
    body: {
      v: 1,
      round: 4,
      defeats: 0,
      history: [
        { round: 1, won: true, vsCode: r1 },
        { round: 2, won: true, vsCode: r2 },
        { round: 3, won: true, vsCode: r3trick },
      ],
      candidates: [cand('@MAG_BARON', 'V2AAAJAAAQABAAAAJM', 0), cand('@WEDGE_WEDNESDAY', 'V2AAAKAVAAACAAAAKK', 0.5), cand('@PICKLE_MECH', 'V2AAAMAVAAAFAAADNK', 0.5), cand('@SCREAM_BEAN', 'V2AAAJAWAUABAAAAQV', 1)],
    },
    allowed: ['anti_trickster', 'balanced_rival'],
  },
  {
    what: 'round 5 after a blast build (rockets, gas, bomb)',
    body: {
      v: 1,
      round: 5,
      defeats: 0,
      history: [
        { round: 1, won: true, vsCode: r1 },
        { round: 2, won: true, vsCode: r2 },
        { round: 3, won: true, vsCode: r3trick },
        { round: 4, won: true, vsCode: r3thermo },
      ],
      candidates: [cand('@BUCKET_O_BOLTS', 'V2CAAHAVAPABAAAAN3', 0), cand('@SIR_CLANKS', 'V2CAAMAZAQADAAACSV', 0.5), cand('@WAVE_DAD', 'V2AAAKAXATABAAALVZ', 1)],
    },
    allowed: ['anti_thermo', 'balanced_rival'],
  },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const report = (ok, line) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${line}`);
  if (!ok) failed++;
};

for (const [i, s] of SCENARIOS.entries()) {
  if (i > 0) await sleep(11000);
  if (DRY) {
    console.log(`DRY   POST ${BASE}/api/counter  ${s.what}\n     ${JSON.stringify(s.body)}`);
    continue;
  }
  const t0 = performance.now();
  let res;
  try {
    res = await fetch(`${BASE}/api/counter`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(s.body), signal: AbortSignal.timeout(20000) });
  } catch (e) {
    report(false, `${s.what}: request failed (${e && e.name === 'TimeoutError' ? 'timeout after 20s' : String(e && e.message)})`);
    continue;
  }
  const ms = Math.round(performance.now() - t0);
  const type = res.headers.get('content-type') || '';
  if (!type.includes('application/json')) {
    report(false, `${s.what}: HTTP ${res.status} with ${type || 'no content type'} (is the endpoint deployed?)`);
    continue;
  }
  const body = await res.json().catch(() => null);
  if (s.want) {
    report(res.status === 400 && body && body.error === s.want, `${s.what}: HTTP ${res.status} ${JSON.stringify(body)}`);
    continue;
  }
  const why = `pick=${body && body.ghost ? body.ghost.name : '-'} intent=${body ? body.intent : '-'} confidence=${body ? body.confidence : '-'} source=${body ? body.source : '-'}${body && body.reason ? ` reason=${body.reason}` : ''} ${ms}ms`;
  if (res.status !== 200 || !body || body.source !== 'jev') {
    report(false, `${s.what}: no Jev pick (HTTP ${res.status}) ${why}`);
    continue;
  }
  const list = s.body.candidates;
  const ok =
    Number.isInteger(body.index) && body.index >= 0 && body.index < list.length && body.ghost && body.ghost.vsCode === list[body.index].vsCode && s.allowed.includes(body.intent) && typeof body.confidence === 'number' && body.confidence >= 0.3 && ms < 3500;
  report(ok, `${s.what}: ${why}  (labels that fit the build: ${s.allowed.join(', ')})`);
}

console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
