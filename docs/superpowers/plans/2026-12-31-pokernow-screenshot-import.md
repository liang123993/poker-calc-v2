# PokerNow Screenshot Import Implementation Plan

**Goal:** Fill the Payout page from overlapping PokerNow ledger screenshots, with name matching and manual merging.

**Architecture:** The browser cleans each image and runs Tesseract.js. Pure functions parse, join and match accounts. A review window hands confirmed rows to the existing Payout page. `POST /api/games` remembers names after a successful save.

**Tech stack:** Next.js 14, React 18, Mongoose, Tailwind, Tesseract.js, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-31-pokernow-screenshot-import-design.md`

App root is `poker-calc/`; paths below are relative to it.

## Global constraints

- Screenshots never leave the browser. No LLM and no paid service.
- Money inside the import code is whole cents; Payout receives dollars.
- Nothing is saved without the existing Payout review, summary and password steps.
- Never silently drop, merge or guess an account.
- Tests use made-up names. Never commit real screenshots or read `.env` files.
- Never connect to the live database. Match the existing theme and code style.
- Do not commit; leave changes in the working tree. Implementers do not start subagents.

## Review focus

1. Two genuine accounts with the same name and amounts in one screenshot: both are kept.
2. A cut-off first card under the ledger tabs: tab text never becomes its name.
3. The same screenshot added twice, or added in the wrong order: players count once.
4. Names with symbols, such as `sam(2)` or `a+b`: leaderboard updates work.
5. Past players or remembered names fail to load: nobody is falsely tagged New player.

## Shared interfaces

`src/lib/pokernow/types.ts`:

```ts
export interface ParsedAccount {
  name: string | null;
  inCents: number | null;
  outCents: number | null;
  stackCents: number | null;
  netCents: number | null;
}
export interface TableTotal { inCents: number; outCents: number; stackCents: number }
export interface ParsedScreenshot { accounts: ParsedAccount[]; total: TableTotal | null }
export interface RememberedName { pokerNowName: string; playerName: string }
export interface ImportRow extends ParsedAccount {
  id: string;
  source: ParsedAccount;      // as read, before user edits
  playerName: string;
  preMergeName: string | null; // name before Merge selected changed it
}
export interface PayoutImport { name: string; buyInCents: number; cashOutCents: number; pokerNowNames: string[] }
```

### Task 1: Ledger parsing and import logic

**Files:** create `src/lib/pokernow/{types,names,parseLedger,combine,rows}.ts`, tests beside them as `*.test.ts`, and `vitest.config.ts` with the `@` alias. Modify `package.json` (`"test": "vitest run"`).

**Produces:**

```ts
// names.ts
playerKey(name: string): string       // trim, collapse spaces, lower case: is it the same player?
pokerNowKey(name: string): string     // playerKey, then i, l, 1 and | become l: is it the same alias?
suggestPlayer(pokerNowName: string | null, remembered: RememberedName[], knownNames: string[]): string
playerStatus(playerName: string, knownNames: string[]): 'existing' | 'new' | 'empty'
// parseLedger.ts
parseLedgerText(text: string): ParsedScreenshot
// combine.ts
accountIssue(a: ParsedAccount): 'incomplete' | 'mismatch' | null
combineScreenshots(shots: ParsedScreenshot[]): ParsedScreenshot
compareTotal(accounts: ParsedAccount[], total: TableTotal | null): { status: 'match' | 'mismatch' | 'missing'; difference: TableTotal | null } // accounts minus table
// rows.ts
createRows(accounts: ParsedAccount[], remembered: RememberedName[], knownNames: string[], previous?: ImportRow[]): ImportRow[]
mergeRows(rows: ImportRow[], ids: string[], playerName: string): ImportRow[]
unmergeRows(rows: ImportRow[], playerName: string): ImportRow[]
mergedGroups(rows: ImportRow[]): { playerName: string; rowIds: string[]; inCents: number; cashOutCents: number; netCents: number }[]
canFill(rows: ImportRow[]): boolean
toPayout(rows: ImportRow[]): PayoutImport[]
```

Decisions:

- `suggestPlayer`: remembered match by `pokerNowKey`, using the known spelling when that player is known; then one exact `playerKey` match among known players; then a unique `pokerNowKey` match. Several matches give `''`; none gives the PokerNow name; null gives `''`.
- `playerStatus` uses `playerKey` only, since a look-alike spelling saves as a different player.
- OCR text resembles the block below. A name line must contain an `@ id` or `DETAILS`; strip both. Names may contain spaces or `@`, so split at the last spaced `@`. Accept `©`/`®` as a misread `@`. Accept `+`, `-`, Unicode minus, thousands commas, one or two decimals, and whole numbers. Ignore headers and tabs. Never read `TABLE TOTAL` as an account. A card cut at either end yields nulls.

```
FULL LOG REPLAYER X
In: 50.00 Out: 0.00
Stack: 81.50 Net: +31.50
river king @ _A1bCdEf2g DETAILS
In: 50.00 Out: 0.00
Stack: 0.00 Net: -50.00
TABLE TOTAL IN: 100.00 OUT: 0.00 STACK: 81.50
```

- Two accounts match when every field visible in both agrees (names by `pokerNowKey`) and they share a name or at least two amounts. If all four amounts agree, names may differ by up to two edits.
- `combineScreenshots`: drop a screenshot fully contained as a run in another. Repeatedly join the pair with the longest end-to-start overlap, in either upload order. Fill null fields from the matching copy; prefer the complete copy. With no overlap, append in upload order. If a table total is visible and disagrees, try shorter overlaps at the joins (at most 200 combinations) and use one that agrees; otherwise keep the longest-overlap result.
- `createRows(previous)` keeps a prior row's ID, edits and player when its `source` matches the new account; each prior row is used once.
- Rows with the same non-empty `playerKey` are a merged group. Cash-out is Out + Stack; net is recalculated from In, Out and Stack.
- `unmergeRows`: the first row keeps the name. Each other row takes its `preMergeName`, else its PokerNow name, skipping any that would still equal the merged name; else `''`.
- `canFill`: at least one row, and every row has a player name, In, Out and Stack. A mismatch does not block.
- `toPayout` outputs one entry per player, with distinct non-null PokerNow names.

Steps:

- [ ] Write failing tests for each decision above and Review focus 1 to 3; run `npm test` and see them fail.
- [ ] Implement; `npm test`, `npx tsc --noEmit` pass.

### Task 2: Remembering names on the server

**Files:** create `src/models/PlayerAlias.ts`, `src/lib/playerNames.ts`, `src/lib/playerAliases.ts`, `src/app/api/players/aliases/route.ts`, `src/lib/playerNames.test.ts`, `src/lib/playerAliases.test.ts`. Modify `src/app/api/games/route.ts`, `src/app/api/games/[id]/route.ts`.

**Consumes:** `pokerNowKey`, `playerKey` from `@/lib/pokernow/names`; `RememberedName` from `@/lib/pokernow/types`.

**Produces:**

- `normalizePlayerName(name)` moved unchanged to `playerNames.ts` and imported by the game routes; `escapeRegex(text)`.
- `buildAliasEntries(input: unknown): { aliasKey: string; pokerNowName: string; playerName: string }[]`: ignores malformed, blank or over-100-character values; normalises player names; removes repeats; drops an alias given to different players.
- Model fields `groupId`, `aliasKey`, `pokerNowName`, `playerName`, timestamps; unique index on `{ groupId, aliasKey }`.
- `GET /api/players/aliases?groupId=` returns `{ aliases: RememberedName[] }`; 400 for a missing or invalid group ID.
- `POST /api/games` accepts optional `aliases: RememberedName[]`, upserts after the game, leaderboard and stats are saved, and adds `aliasesSaved: boolean` to its response. An alias failure never fails the game. No aliases means `true`.

Steps:

- [ ] Write failing tests for `buildAliasEntries`, `escapeRegex` with `sam(2)` and `a+b`, and `normalizePlayerName`.
- [ ] Implement, and escape player names in all three leaderboard lookups; tests and `npx tsc --noEmit` pass.

### Task 3: Screenshot reader, review window and Payout

**Files:** create `src/lib/pokernow/readScreenshot.ts`, `src/components/ImportScreenshotsModal.tsx`. Modify `src/app/payout/page.tsx`, `src/types/player.ts` (`pokerNowNames?: string[]` on `Player`), `README.md`.

**Consumes:** Tasks 1 and 2.

**Produces:**

```ts
createScreenshotReader(): Promise<{ read(file: File): Promise<string>; close(): Promise<void> }>
<ImportScreenshotsModal isOpen groupId onClose onFill={(players: PayoutImport[]) => void} />
```

Decisions:

- Import Tesseract dynamically. One worker reads images in turn, with page segmentation mode 6. Close it when finished or cancelled.
- Before OCR: flatten on white, find and crop the white ledger panel (whole image if none), scale widths under 1100px up to about 1200px, convert to greyscale, then apply `value * 2.5 - 382`, clamped. This makes the pale grey and green text readable.
- On opening, load both past names and remembered names for the group. If either fails, show an error with **Retry**, not tags.
- Images can be added more than once. Recombine all screenshots and pass the current rows as `previous`. A file with no accounts and no total gets a named error; others continue. Ignore results that arrive after closing.
- Show screenshot and account counts, table-total status, tags, flags, editable names and amounts, remove, tick boxes, **Merge selected** with a choice of name, and merged lines with **Unmerge**. Merging needs two or more ticked rows.
- Player suggestions come from past players; a typed name is allowed. Tags read exactly **Existing player** and **New player**.
- Phones get stacked cards; wider screens get a table. Controls have accessible labels.
- **Import screenshots** sits beside **Add Player**, disabled without a group or while saving. Confirm before replacing any existing rows.
- Save sends `aliases` built from final Payout names. If `aliasesSaved` is false, say the game was saved but names were not remembered.
- `README.md` gets a short how-to.

Steps:

- [ ] Implement; `npm test`, `npx tsc --noEmit`, `npm run lint` and `npm run build` pass, or match the recorded baseline.

### Task 4: Whole-feature check

- [ ] A fresh reviewer checks the full diff against the spec; fix confirmed findings and re-review.
- [ ] Run the app against a temporary in-memory MongoDB. Import both sample screenshots, in both orders, at phone and desktop widths. Check tags, merge, unmerge, fill, save, leaderboard and remembered names on a second import.
