import { describe, expect, it } from 'vitest';
import { canFill, createRows as rowsFrom, mergedGroups, mergeRows, toPayout, unmergeRows } from './rows';
import type { ParsedAccount, RememberedName } from './types';

const acct = (name: string | null, inCents: number, outCents: number, stackCents: number): ParsedAccount => ({
  name, inCents, outCents, stackCents, netCents: outCents + stackCents - inCents,
});
/** Every account comes from its own card. */
const createRows = (accounts: ParsedAccount[], remembered: RememberedName[], known: string[]) =>
  rowsFrom({ accounts, origins: accounts.map((_, i) => [`0:${i}`]) }, remembered, known);
const sam = acct('Sam', 5000, 12000, 0);
const sammy = acct('sammy2', 4000, 0, 1000);
const jo = acct('Jo', 5000, 2000, 0);
const players = (rows: { playerName: string }[]) => rows.map((r) => r.playerName);

describe('createRows', () => {
  it('suggests players and gives each row its own ID', () => {
    const rows = createRows([sam, sam, acct(null, 1, 1, 0)], [], ['SAM']);
    expect(players(rows)).toEqual(['SAM', 'SAM', '']);
    expect(new Set(rows.map((r) => r.id)).size).toBe(3);
    expect(rows[0]).toMatchObject({ ...sam, source: sam, preMergeName: null });
  });
});

describe('merging', () => {
  const start = () => createRows([sam, sammy, jo], [], []);

  it('merges ticked rows and unmerges them again', () => {
    const rows = start();
    const merged = mergeRows(rows, [rows[0].id, rows[1].id], 'Sam');
    expect(players(merged)).toEqual(['Sam', 'Sam', 'Jo']);
    expect(mergedGroups(merged)).toEqual([
      { playerName: 'Sam', rowIds: [rows[0].id, rows[1].id], inCents: 9000, cashOutCents: 13000, netCents: 4000 },
    ]);
    const unmerged = unmergeRows(merged, ' sam ');
    expect(players(unmerged)).toEqual(['Sam', 'sammy2', 'Jo']);
    expect(unmerged.every((row) => row.preMergeName === null)).toBe(true);
  });

  it("does not hand the kept name to another row on unmerge", () => {
    const rows = start();
    const merged = mergeRows(rows, [rows[0].id, rows[1].id], 'sammy2');
    expect(players(unmergeRows(merged, 'sammy2'))).toEqual(['Sam', 'sammy2', 'Jo']);
  });

  it('restores original names after merging twice', () => {
    const rows = start();
    const once = mergeRows(rows, [rows[0].id, rows[1].id], 'Sam');
    const twice = mergeRows(once, rows.map((r) => r.id), 'Jo');
    expect(players(unmergeRows(twice, 'Jo'))).toEqual(['Sam', 'sammy2', 'Jo']);
  });

  it('separates rows that were merged by a suggestion', () => {
    const rows = createRows([sam, sammy, sam], [{ pokerNowName: 'sammy2', playerName: 'Sam' }], ['Sam']);
    expect(mergedGroups(rows)).toHaveLength(1);
    expect(players(unmergeRows(rows, 'Sam'))).toEqual(['Sam', 'sammy2', '']);
  });

  it('ignores a blank merge name and does not group unnamed rows', () => {
    const rows = createRows([acct(null, 1, 1, 0), acct(null, 2, 2, 0)], [], []);
    expect(mergeRows(rows, rows.map((r) => r.id), ' ')).toEqual(rows);
    expect(mergedGroups(rows)).toEqual([]);
  });
});

describe('filling Payout', () => {
  it('needs a player and In, Out and Stack on every row, but allows a mismatch', () => {
    const [row] = createRows([sam], [], []);
    expect(canFill([])).toBe(false);
    expect(canFill([{ ...row, netCents: 1 }])).toBe(true);
    expect(canFill([{ ...row, netCents: null }])).toBe(true);
    expect(canFill([row, { ...row, playerName: ' ' }])).toBe(false);
    for (const field of ['inCents', 'outCents', 'stackCents']) {
      expect(canFill([{ ...row, [field]: null }])).toBe(false);
    }
  });

  it('collapses repeated spaces in the player name', () => {
    const rows = createRows([sam], [], []).map((r) => ({ ...r, playerName: ' Sam   Lee ' }));
    expect(toPayout(rows)[0].name).toBe('Sam Lee');
  });

  it('gives one entry per player with every PokerNow name', () => {
    const rows = createRows([sam, sammy, jo, sam, acct(null, 100, 0, 100)], [], []).map((r, i) =>
      i === 2 ? r : { ...r, playerName: i === 0 ? ' Sam ' : 'sam' }
    );
    expect(toPayout(rows)).toEqual([
      { name: 'Sam', buyInCents: 14100, cashOutCents: 25100, pokerNowNames: ['Sam', 'sammy2'] },
      { name: 'Jo', buyInCents: 5000, cashOutCents: 2000, pokerNowNames: ['Jo'] },
    ]);
  });
});
