# RaidForge — WoW Forever guild roster and raid balancer

RaidForge is a client-side React/TypeScript dashboard for guild officers. No API keys, servers, authentication, analytics or databases are used. All data stays in the browser's localStorage, scoped to the browser and website origin.

## Get started

1. Install Node.js 22 (see `.nvmrc`).
2. Run `npm ci` and `npm run dev`.
3. Open the local URL printed by Vite.
4. Add players, bulk-paste name/class/role rows, load the optional demo, or import a RaidForge JSON backup.
5. Edit each player's primary role, optional secondary role, primary spec, optional secondary spec, and scores. Spec names are editable; the suggested spec names are conventional WoW labels, not a verified list of all WoW Forever custom specs. A second spec can share the primary role. A spec name alone never grants another role.
6. Select availability and choose Raid Builder. Optimize or Balanced Shuffle, then lock, swap, rename or move players as needed.
7. Copy teams for Discord or export CSV/text. Scores are hidden in these reports by default. Save JSON backups regularly.

The real Body Count roster is a separately distributed JSON backup, not bundled into public source/build assets. Import it using **Import / export → Import backup → Replace** for a fresh workspace. It contains only records explicitly listed at level 60, existing addon raid roles, no inferred specs, and null scores. Availability is initialized to true; unset players who cannot attend. A guild officer can edit and export the updated file.

On a fresh installation, choose **Import Body Count JSON** on Overview, select the separate level-60 backup, check the preview and confirm **Replace**. The original addon text export is not a workspace backup. The supplied 24-character roster has four tanks, two healers and eighteen DPS. Without secondary roles this fills one standard 10-player raid. Two standard 10-player raids need two more healers. Only assign off-specs confirmed by the officer.

## Development and checks

```sh
npm ci
npm test
npm run build
npm run dev
```

The build runs strict TypeScript checks and produces the static site in `dist/`. To serve that build locally use `npm run preview`. No environment secrets are needed.

The GitHub PR workflow runs the install, tests and build with read-only repository permissions. Tests use synthetic data by default. To check the original private backup locally in place of the synthetic 24-character case, keep it **outside the checkout** and run the following command with its absolute path.

```sh
RAIDFORGE_ROSTER=/absolute/path/to/private.json npm test
```

## Deployment

### Cloudflare Pages (direct upload)

To package a clean release from the repository root with the zip utility, use a new archive name each time or remove the old archive first. Updating an existing ZIP can leave stale assets in it.

```sh
npm ci
npm run build
(cd dist && zip -r ../RaidForge-Cloudflare-Pages.zip index.html assets)
```

The Pages ZIP contains `index.html` and `assets/` at the root. In your Cloudflare account, go to Workers & Pages, create a Pages project with Direct Upload, name it (e.g. raid-forge), and upload the ZIP or extracted directory as prompted. Deploy, then open the provided pages.dev URL. Do **not** upload the private roster JSON to your public website; import it in the app instead.

To build yourself, run `npm ci` / `npm run build`, then upload the contents of `dist/`. For Git integration, use build command `npm run build`, output directory `dist`, and Node.js 22. No environment secrets are required.

### GitHub Pages

When ready to publish, choose Settings → Pages → Source → GitHub Actions. Deployment runs on pushes to `main` (including merges) or a manual run on `main`. Feature branch pushes and PR validation do not publish. The included `.github/workflows/deploy.yml` installs dependencies, tests, builds and publishes `dist`. Relative Vite asset paths support repo subpaths. Don't commit private exports, or place them in the public directory.

## Balancing methodology

- Each available, active player may occupy at most one slot, and only a declared primary or secondary role. A locked assignment is fixed to a team **and role** during generation.
- An augmenting-path bipartite slot matching algorithm maximizes the number of filled slots, with role-scarcity ordering, primary-role and performance preferences, and randomized restarts. It can find an eligible full matching if one exists given the fixed locks.
- The resulting solutions are refined by compatible player swaps and bench substitutions. The weighted loss combines per-role average score spread and variance, class repetition, class minimum shortfalls, optional previous-team pairing repetition, a small preference for primary role, and a small preference for higher assigned scores. Role balance is computed separately for tanks, healers and DPS.
- A numeric 0 is a valid rating. Null ratings are not changed, but use half of the maximum score as a neutral estimate. Team and role averages show only recorded ratings. The balance calculation uses the midpoint for missing ratings and labels the results provisional.
- The displayed balance rating is `(100 − largest normalized role-average gap) × proportion of filled slots`. It measures balance and completeness, not player skill or class utility. Optimization is heuristic, not proof of global optimality.
- Balanced Shuffle seeks a different grouping meeting the minimum rating; role swaps within one team and team-number permutations alone do not count as a different group. If no suitable alternative is found, it returns the best candidate with a warning.
- Automatic team count fits as many teams by total headcount as possible (minimum one); role shortages are shown explicitly and players that cannot fit are benched. Override team count as needed. Dashboard readiness calculates the number of genuinely complete teams using role matching. Full-roster mode uses all available players' primary roles (existing locks preserved where compatible).
- Manual drag/drop or click-to-move validates role, lock and capacity; click a player to select, click another player to swap, click a vacant slot to move or click bench to unassign. Undo retains up to 30 manual changes for the session. History stores up to 20 recent generations. Expand a snapshot to review members before restoring. Removed or ineligible characters are omitted on restore.
- Class minimums are soft optimization targets, not guarantees. The engine does not simulate encounter mechanics or estimate performance directly from logs.

## Backup and privacy

Import validates schema version, IDs, names, all scores/ranges, class/role values, duplicates and current composition correctness. Replace restores every field. Merge matches by ID or case-insensitive name, retains local identity/settings/history, rescales incoming scores to local scale, and clears current teams to avoid stale constraints. Both require confirmation. Inactive members retain scores. Historical compositions may refer to removed players.

The browser key is `raid-forge-v1`. Limits include 2,000 characters, 500 slots per team, 100 teams, 1,000 total generated slots and 10 MB per import. Storage quotas vary by browser. If a save warning appears, export a JSON backup before leaving. Browser storage has no access controls or encryption provided by RaidForge. Anyone using the same browser profile on that origin could view it. Use an isolated origin and a trusted device.

JSON backups contain private officer scores. Do not publish them; send them privately. Local storage does not synchronize between officers, devices or URLs. Clearing browser data removes the local roster. The app uses React text rendering, and CSV output protects against spreadsheet formulas.

## Source layout

- `src/App.tsx` contains the dashboard, roster, rankings, builder, history, settings and transfer screens.
- `src/model.ts` defines version 1 data, templates, fictional demo characters and assignment reconciliation.
- `src/balance.ts` handles matching, optimization, live metrics, readiness and validated manual adjustments.
- `src/storage.ts` validates backups and handles persistence, merges and sanitized exports.
- `src/styles.css` provides the responsive theme. Vite bundles all required assets with relative URLs.
- `tests/` covers balancing, assignments, imports, recovery and exports.
