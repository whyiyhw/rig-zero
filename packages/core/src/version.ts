/**
 * RIG-0 release list: the one place the running build reads its version from.
 *
 * Pure data, like the dictionary. The HUD prints `VERSION` as a single quiet line at the bottom of
 * its menu; the release-notes sheet walks `RELEASES` newest first and takes the wording of each
 * entry from the dictionary (`changelog.releases`, keyed by version).
 *
 * Shipping a version: put the new release on top of `RELEASES` (that alone moves `VERSION`), write
 * its `changelog.releases` entry in every language, and open its heading in CHANGELOG.md. A unit
 * test pins `VERSION` to the newest version heading of CHANGELOG.md, so the two cannot drift apart.
 */

export interface Release {
  /** Version as the player reads it, without the leading "v": `0.4.1`. */
  readonly version: string;
  /** Release day, `YYYY-MM-DD`. */
  readonly date: string;
}

/**
 * Newest first. The sheet shows the running version and the few releases before it, so keep the
 * list short: when a sixth release arrives, let the oldest one go (it stays in CHANGELOG.md).
 */
export const RELEASES = [
  { version: '0.6.0', date: '2026-12-14' },
  { version: '0.5.0', date: '2026-12-14' },
  { version: '0.4.3', date: '2026-12-09' },
  { version: '0.4.2', date: '2026-12-09' },
  { version: '0.4.1', date: '2026-12-07' },
  { version: '0.3.1', date: '2026-12-07' },
] as const satisfies readonly Release[];

/** Every version on the list; the dictionary keys its release notes by it. */
export type ReleaseId = (typeof RELEASES)[number]['version'];

/** The version being played: always the newest release on the list. */
export const VERSION: ReleaseId = RELEASES[0].version;
/** Its release day. */
export const VERSION_DATE = RELEASES[0].date;
