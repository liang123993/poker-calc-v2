import { countGaps } from './combine';
import { playerKey, similarNames, suggestPlayer } from './names';
import type { AmountField, CombinedLedger, ImportRow, PayoutImport, RememberedName } from './types';

const AMOUNTS: AmountField[] = ['inCents', 'outCents', 'stackCents', 'netCents'];

let nextRowId = 1;

/**
 * Makes one row per account. What the user did to `previous` rows, removed ones included, carries
 * over by the card it was done on, never by look-alike values: several players can have lost the
 * same buy-in. Rows that are still removed have `changedOn.removed`.
 */
export function createRows(
  { accounts, origins }: Pick<CombinedLedger, 'accounts' | 'origins'>,
  remembered: RememberedName[],
  knownNames: string[],
  previous: ImportRow[] = []
): ImportRow[] {
  return accounts.map((account, i) => {
    const cards = new Set(origins[i]);
    // Earlier rows that are now part of this account, the most complete first.
    const earlier = previous
      .filter((row) => row.origins.some((card) => cards.has(card)))
      .sort((a, b) => countGaps(a.source) - countGaps(b.source));
    const changed = (row: ImportRow, field: keyof ImportRow['changedOn']) => {
      const card = row.changedOn[field];
      return card !== undefined && cards.has(card);
    };

    const row: ImportRow = {
      ...account,
      id: earlier.find((r) => cards.has(r.origins[0]))?.id ?? `row-${nextRowId++}`,
      source: account,
      origins: origins[i],
      changedOn: {},
      playerName: suggestPlayer(account.name, remembered, knownNames),
      preMergeName: null,
    };

    for (const field of AMOUNTS) {
      // A less complete row's amount only fills a gap.
      const from = earlier.find((r, rank) => changed(r, field) && (rank === 0 || account[field] === null));
      if (!from) continue;
      row[field] = from[field];
      row.changedOn[field] = from.changedOn[field];
    }

    // A player left blank gives way to a suggestion once the name is read differently.
    const chosen = earlier.find(
      (r) => changed(r, 'playerName') && (r.playerName.trim() || r.source.name === account.name)
    );
    if (chosen) {
      row.playerName = chosen.playerName;
      row.preMergeName = chosen.preMergeName;
      row.changedOn.playerName = chosen.changedOn.playerName;
    }

    // Stay removed, unless this is also a row the user kept, or more of the account can now be read.
    const removed = earlier.find((r) => changed(r, 'removed') && countGaps(r.source) <= countGaps(account));
    if (removed && earlier.every((r) => r.changedOn.removed)) row.changedOn.removed = removed.changedOn.removed;
    return row;
  });
}

/** Marks fields as changed by the user on the row's most complete card. */
export function changeRow(
  row: ImportRow,
  values: Partial<Pick<ImportRow, AmountField | 'playerName' | 'preMergeName'>>
): ImportRow {
  const changedOn = { ...row.changedOn };
  for (const field of [...AMOUNTS, 'playerName'] as const) {
    if (field in values) changedOn[field] = row.origins[0];
  }
  return { ...row, ...values, changedOn };
}

const tidyName = (name: string) => name.trim().replace(/\s+/g, ' ');

function groupRows(rows: ImportRow[]): ImportRow[][] {
  const groups = new Map<string, ImportRow[]>();
  for (const row of rows) {
    const key = playerKey(row.playerName);
    if (key) groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return Array.from(groups.values());
}

function sumRows(rows: ImportRow[]) {
  const inCents = rows.reduce((sum, r) => sum + (r.inCents ?? 0), 0);
  const cashOutCents = rows.reduce((sum, r) => sum + (r.outCents ?? 0) + (r.stackCents ?? 0), 0);
  return { inCents, cashOutCents, netCents: cashOutCents - inCents };
}

/** Rows given the same player. Missing amounts count as 0 here, and block canFill. */
export function mergedGroups(
  rows: ImportRow[]
): { playerName: string; rowIds: string[]; inCents: number; cashOutCents: number; netCents: number }[] {
  return groupRows(rows)
    .filter((group) => group.length > 1)
    .map((group) => ({
      playerName: tidyName(group[0].playerName),
      rowIds: group.map((r) => r.id),
      ...sumRows(group),
    }));
}

/**
 * One entry per player for the list, with similar PokerNow names next to each other. The row in
 * `typingId` stays on its own, so that passing through another player's name does not merge it.
 */
export function listEntries(rows: ImportRow[], typingId: string | null = null): ImportRow[][] {
  const grouped = new Map<string, ImportRow[]>();
  for (const row of rows) {
    const player = row.id === typingId ? '' : playerKey(row.playerName);
    const key = player ? `player:${player}` : `row:${row.id}`;
    grouped.set(key, [...(grouped.get(key) ?? []), row]);
  }

  // Only names as read count, so the list does not move while players are typed.
  const similar = (a: ImportRow[], b: ImportRow[]) =>
    a.some((x) => b.some((y) => x.name !== null && y.name !== null && similarNames(x.name, y.name)));
  let waiting = Array.from(grouped.values());
  const entries: ImportRow[][] = [];
  while (waiting.length > 0) {
    const [first, ...others] = waiting;
    const near = others.filter((entry) => similar(first, entry));
    entries.push(first, ...near);
    waiting = others.filter((entry) => !near.includes(entry));
  }
  return entries;
}

export function mergeRows(rows: ImportRow[], ids: string[], playerName: string): ImportRow[] {
  const key = playerKey(playerName);
  if (!key) return rows;
  const alreadyMerged = new Set(mergedGroups(rows).flatMap((group) => group.rowIds));
  return rows.map((row) => {
    if (!ids.includes(row.id)) return row;
    if (playerKey(row.playerName) === key) return changeRow(row, { playerName });
    // Merging a merged row again keeps its original name for Unmerge.
    const original = alreadyMerged.has(row.id) ? row.preMergeName : null;
    return changeRow(row, { playerName, preMergeName: original ?? row.playerName });
  });
}

/** One row keeps the merged name; the others go back to a name of their own, or none. */
export function unmergeRows(rows: ImportRow[], playerName: string): ImportRow[] {
  const key = playerKey(playerName);
  const group = rows.filter((row) => key && playerKey(row.playerName) === key);
  // The row that had this name before the merge keeps it, ideally the one read with that name.
  const unchanged = group.filter((row) => row.preMergeName === null);
  const keeper = unchanged.find((row) => row.name && playerKey(row.name) === key) ?? unchanged[0] ?? group[0];
  return rows.map((row) => {
    if (!group.includes(row)) return row;
    if (row === keeper) return changeRow(row, { playerName: row.playerName, preMergeName: null });
    const ownName = [row.preMergeName, row.name].find((name) => name !== null && playerKey(name) !== key);
    return changeRow(row, { playerName: ownName ?? '', preMergeName: null });
  });
}

/** A mismatch only warns, but a missing player or amount blocks filling. */
export function canFill(rows: ImportRow[]): boolean {
  return (
    rows.length > 0 &&
    rows.every(
      (r) => playerKey(r.playerName) && r.inCents !== null && r.outCents !== null && r.stackCents !== null
    )
  );
}

/** One entry per player. Check canFill first. */
export function toPayout(rows: ImportRow[]): PayoutImport[] {
  return groupRows(rows).map((group) => {
    const { inCents, cashOutCents } = sumRows(group);
    const names = group.flatMap((r) => r.name?.trim() || []);
    return {
      name: tidyName(group[0].playerName),
      buyInCents: inCents,
      cashOutCents,
      pokerNowNames: Array.from(new Set(names)),
    };
  });
}
