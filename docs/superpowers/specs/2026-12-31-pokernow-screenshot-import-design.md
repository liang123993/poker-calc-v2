# PokerNow screenshot import

Status: approved and built

## Why

Typing every player into Payout by hand is tedious. PokerNow already shows all the
numbers, but its ledger often needs several overlapping phone screenshots, and
people play under aliases or join on two accounts.

## Goals

- Add one or more PokerNow ledger screenshots and have the Payout page filled in.
- Count players repeated across overlapping screenshots once.
- Confirm who each PokerNow name is, with a tag showing **Existing player** or **New player**.
- Merge two or more accounts into one person by hand.
- Remember confirmed names per group, so each alias is only sorted out once.

## Non-goals

- CSV import, an LLM, or a paid OCR service.
- PokerNow's desktop layout. Only the iPhone ledger layout has been tested.
- Importing from the edit-game window, or changing past games.

## Anti-goals

- Saving a game without the user reviewing it.
- Silently dropping, merging or guessing a player.

## Approaches

| Approach | Trade-off |
|---|---|
| **Tesseract.js in the browser (chosen)** | Free, no key, screenshots stay on the device. We own the parsing, so a PokerNow redesign can break it. |
| Cloud OCR | Reads text better, but needs an account and key, and still needs our parsing. |
| Vision LLM | Copes best with layout changes, but costs money and needs a key. |

The user asked for screenshots rather than CSV and for a way without an LLM. A
throwaway test on two real overlapping screenshots, cropped and contrast-boosted,
read every amount correctly in about half a second each. It confused capital I
with lowercase l in one name, and read account IDs unreliably.

## User flow

1. Select a group on Payout, then press **Import screenshots**. The button is
   disabled until a group is selected.
2. Choose one or more images. More can be added while the window is open.
3. Review the accounts found:

```
2 screenshots · 5 accounts · matches table total ✓

    PokerNow name   In       Out      Net       Player
[ ] Sam             50.00    120.00   +70.00    [Sam      ▾]  Existing player
[ ] sammy2          40.00     10.00   -30.00    [Sam      ▾]  Existing player
[ ] riverking       60.00     80.00   +20.00    [Alex     ▾]  Existing player
[ ] Jo              50.00     20.00   -30.00    [Jo       ▾]  New player
[ ] pat99           30.00      0.00   -30.00    [Pat99    ▾]  New player

Sam: 2 accounts merged · In 90.00 · Out 130.00 · Net +40.00   [Unmerge]

[Merge selected]                       [Cancel] [Fill payout]
```

4. Press **Fill payout**. If Payout already has rows, ask before replacing them.
5. Review, calculate and save on Payout as usual. Until the game is saved, **Edit import**
   reopens the import as it was left. Filling again replaces the rows, and asks first if they
   were changed on Payout.

On phones, each account is a stacked card, matching the existing Payout page.

## Behaviour

### Names and tags

The Player field is prefilled in this order:

1. The remembered match for that PokerNow name in this group: **Existing player**.
2. A past player in this group with the same name: **Existing player**.
3. Otherwise the PokerNow name itself: **New player**.

- Name comparison ignores case and surrounding spaces, and treats `I`, `l`, `1` and `|` as the same.
- If several past players match, leave the field empty for the user to choose.
  This comes before remembered matches: with both an Ian and a Lan in the group, the
  reader cannot tell them apart, so the user chooses each time.
- The field accepts a past player or a typed name. The tag updates as it changes,
  and is based only on whether the chosen name is a past player in this group.
- Every field needs a name before **Fill payout** is enabled. Pressing it confirms the names.

### Manual merge

- Press **Merge players** at the top to show the tick boxes. Tick two or more accounts and press **Merge selected**, then choose whose name to keep.
- Giving two accounts the same player also merges them. The merged line always shows this.
- A remembered match can prefill two accounts with the same player; this is shown the same way.
- Buy-ins and cash-outs are added, and net is recalculated. **Unmerge** restores the separate accounts.

### Reading a screenshot

- Trim to the white ledger panel, convert to greyscale and raise the contrast before OCR.
- Read the PokerNow name (without `@` and the account ID), In, Out, Stack and Net.
- Payout buy-in = In. Payout cash-out = Out + Stack.
- Work in whole cents. Flag an account unless Out + Stack - In equals Net.
- Flagged or incomplete accounts can be corrected or removed in the review window.
- If an image has no readable ledger, name that file in an error and keep the others.

### Overlapping screenshots

- Screenshots can be added in any order.
- Join screenshots where the last accounts of one match the first accounts of
  another, as a run in the same order. Never collapse accounts within one screenshot:
  two accounts can share a name and amounts.
- A half-cut account can match on whichever fields are visible, and takes missing fields from its full copy.
- If no overlap is found, keep every account.
- Compare the result with PokerNow's Table Total. Show a match, the difference,
  or "table total not visible". A mismatch warns that a screenshot may be missing
  or an account counted twice.
- A mismatch or flagged account warns but does not block **Fill payout**. Missing
  amounts do block it. Payout's existing balance check still blocks saving.

### Remembering names

- Store group, PokerNow name and player name. Each PokerNow name has one match per group; the newest replaces the old one.
- Save matches only when the game itself saves successfully. Use the final Payout
  name, so corrections made there are remembered too.
- If the same PokerNow name belongs to different people in one game, do not remember it.
- If saving matches fails, the game still counts as saved, and the user is told names were not remembered.

## Parts

| Part | Responsibility |
|---|---|
| Screenshot reader | Image cleanup and Tesseract.js. Loaded only when an import starts. Returns text. |
| Ledger parser | Text to accounts and table total. No browser code. |
| Import logic | Overlaps, name matching, merging and checks. No browser code. |
| Import window | Upload, progress, review, tags and merging. |
| Alias model and read route | Remembered names for a group. |
| `POST /api/games` | Accepts optional name matches and saves them after the game. |
| Payout page | Import button, filling rows, and carrying PokerNow names until save. |

`POST /api/games` currently puts player names into a regular expression unescaped.
Names such as `sam(2)` or `a+b` can miss their leaderboard entry. Escape them as part
of this work, since imported names make this more likely.

## Testing

- Add Vitest, as the project has no test runner.
- Unit test parsing, half-cut accounts, overlaps in any order, identical accounts,
  table-total mismatches, name matching, tags, merging and unmerging.
- Use made-up names in fixtures. Do not commit real screenshots.
- Check the full flow in a browser at phone and desktop widths, using the two sample
  screenshots locally, without saving to the live database.

## Calls made without asking

- New players start with their PokerNow name filled in.
- Remembered names are kept per group, not shared across groups.
- Names are remembered on game save, not on **Fill payout**.
- Tesseract.js downloads its engine and language files from its default CDN on first use. Screenshots are not uploaded.

## Left to the builder

File names, exact styling within the existing theme, and progress wording.
