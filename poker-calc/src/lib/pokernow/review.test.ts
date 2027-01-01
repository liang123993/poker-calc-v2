import { describe, expect, it } from 'vitest';
import { compareTotal } from './combine';
import { addShots, editRow, emptyReview, removeRow, restoreRemoved } from './review';
import type { Review } from './review';
import { mergeRows, unmergeRows } from './rows';
import type { ParsedAccount, ParsedScreenshot, TableTotal } from './types';

const acct = (name: string | null, inCents: number, stackCents: number): ParsedAccount => ({
  name, inCents, outCents: 0, stackCents, netCents: stackCents - inCents,
});
const busted = (name: string) => acct(name, 5000, 0);
/** A first card cut down to its Stack/Net line. */
const bottomHalf = (a: ParsedAccount): ParsedAccount => ({ ...a, name: null, inCents: null, outCents: null });
const nameOnly = (a: ParsedAccount): ParsedAccount => ({
  name: a.name, inCents: null, outCents: null, stackCents: null, netCents: null,
});
const totalOf = (accounts: ParsedAccount[]): TableTotal => ({
  inCents: accounts.reduce((sum, a) => sum + a.inCents!, 0),
  outCents: 0,
  stackCents: accounts.reduce((sum, a) => sum + a.stackCents!, 0),
});
const shot = (accounts: ParsedAccount[], total: TableTotal | null = null): ParsedScreenshot => ({ accounts, total });

const noNames = { known: [], remembered: [] };
const add = (review: Review, ...shots: ParsedScreenshot[]) => addShots(review, shots, noNames);
const idOf = (review: Review, name: string | null) => review.rows.find((r) => r.name === name)!.id;
const players = (review: Review) => review.rows.map((r) => [r.name, r.playerName]);
const rowNames = (review: Review) => review.rows.map((r) => r.name);

const ana = acct('ana', 5000, 20000);
const cy = acct('cy', 5000, 7000);
const [leo, zed, kim] = ['leo', 'zed', 'kim'].map(busted);

describe('edits when screenshots are added', () => {
  it('follow their own card, not another player with the same amounts', () => {
    const total = totalOf([ana, leo, zed, cy]);
    let review = add(emptyReview, shot([bottomHalf(zed), cy], total));
    review = editRow(review, idOf(review, null), { playerName: 'Zed', inCents: 5000, outCents: 0 });
    review = add(review, shot([ana, leo, zed]));
    expect(players(review)).toEqual([['ana', 'ana'], ['leo', 'leo'], ['zed', 'Zed'], ['cy', 'cy']]);
    expect(compareTotal(review.rows, review.total).status).toBe('match');
  });

  it('keep IDs, amounts, players and merges', () => {
    const before = add(emptyReview, shot([leo, zed, cy]));
    let review = editRow(before, idOf(before, 'zed'), { stackCents: 1 });
    review = { ...review, rows: mergeRows(review.rows, [idOf(before, 'leo'), idOf(before, 'zed')], 'leo') };
    review = add(review, shot([ana, kim, leo, zed]));
    expect(players(review)).toEqual([['ana', 'ana'], ['kim', 'kim'], ['leo', 'leo'], ['zed', 'leo'], ['cy', 'cy']]);
    expect(review.rows.slice(2).map((r) => r.id)).toEqual(before.rows.map((r) => r.id));
    expect(review.rows[3].stackCents).toBe(1);
    expect(unmergeRows(review.rows, 'leo')[3].playerName).toBe('zed');
  });

  it('keep twins that were unmerged apart', () => {
    let review = add(emptyReview, shot([leo, leo, cy]));
    review = { ...review, rows: unmergeRows(review.rows, 'leo') };
    review = add(review, shot([ana, leo, leo]));
    expect(players(review)).toEqual([['ana', 'ana'], ['leo', 'leo'], ['leo', ''], ['cy', 'cy']]);
  });

  it('fill gaps from a full copy, and suggest a player once the name is visible', () => {
    let review = add(emptyReview, shot([bottomHalf(leo), cy]));
    review = editRow(review, idOf(review, null), { inCents: 7 });
    review = add(review, shot([ana, leo]));
    expect(review.rows[1]).toMatchObject({ ...leo, inCents: 7, playerName: 'leo' });
  });

  it('go back to their own card when a wrong join is undone', () => {
    // Without a total, a card with an unreadable name looks like leo.
    let review = add(emptyReview, shot([{ ...zed, name: null }, cy]));
    review = editRow(review, idOf(review, null), { playerName: 'Zed' });
    review = add(review, shot([ana, leo]));
    expect(players(review)).toEqual([['ana', 'ana'], ['leo', 'Zed'], ['cy', 'cy']]);
    // The total shows that there were two busted players.
    review = add(review, shot([], totalOf([ana, leo, zed, cy])));
    expect(players(review).sort()).toEqual([[null, 'Zed'], ['ana', 'ana'], ['cy', 'cy'], ['leo', 'leo']].sort());
  });

  it('do not follow a row to the other half when it is split', () => {
    // One leo without a total; the total then shows that there were two.
    let review = add(emptyReview, shot([ana, leo]), shot([leo, cy]));
    expect(review.rows).toHaveLength(3);
    review = editRow(review, idOf(review, 'leo'), { playerName: 'Leonard' });
    review = add(review, shot([cy], totalOf([ana, leo, leo, cy])));
    expect(review.rows.map((r) => [r.origins[0], r.playerName])).toEqual([
      ['0:0', 'ana'], ['0:1', 'Leonard'], ['1:0', 'leo'], ['1:1', 'cy'],
    ]);
    expect(new Set(review.rows.map((r) => r.id)).size).toBe(4);
  });

  it('prefer the more complete row when both rows were edited', () => {
    // Two readings of leo, set up as separate rows that the next screenshot joins.
    let review = add(emptyReview, shot([ana, leo]), shot([bottomHalf(leo), cy], totalOf([ana, leo, cy])));
    expect(review.rows).toHaveLength(3);
    const [a, l, c] = review.rows;
    const half = { ...l, ...bottomHalf(leo), id: 'half', source: bottomHalf(leo), origins: ['1:0'], changedOn: {} };
    const apart: Review = { ...review, rows: [a, { ...l, origins: ['0:1'] }, half, c] };
    review = editRow(editRow(apart, 'half', { playerName: 'Wrong', inCents: 1 }), l.id, { playerName: 'Leonard' });
    review = add(review, shot([cy]));
    expect(review.rows).toHaveLength(3);
    expect(review.rows[1]).toMatchObject({ id: l.id, playerName: 'Leonard', inCents: 5000 });
    // A player chosen on the less complete row still beats a suggestion.
    review = add(editRow(apart, 'half', { playerName: 'Leonard', inCents: 1 }), shot([cy]));
    expect(review.rows[1]).toMatchObject({ playerName: 'Leonard', inCents: 5000 });
  });
});

describe('removals when screenshots are added', () => {
  it('stay with their own card among identical busted players', () => {
    let review = add(emptyReview, shot([leo, zed, cy]));
    review = removeRow(review, idOf(review, 'zed'));
    review = add(review, shot([ana, kim, leo, zed]));
    expect(rowNames(review)).toEqual(['ana', 'kim', 'leo', 'cy']);
    expect(review.removed.map((r) => r.name)).toEqual(['zed']);
  });

  it('of one twin leave the other', () => {
    let review = add(emptyReview, shot([leo, leo, cy]));
    review = removeRow(review, review.rows[1].id);
    review = add(review, shot([ana, leo, leo]));
    expect(review.rows.map((r) => r.origins.includes('0:0'))).toContain(true);
    expect(rowNames(review)).toEqual(['ana', 'leo', 'cy']);
    expect(review.removed[0].origins).toContain('0:1');
  });

  it.each([['name only', nameOnly(leo)], ['no net', { ...leo, netCents: null }]])(
    'of a cut card (%s) are undone when the full account appears',
    (_, cut) => {
      let review = add(emptyReview, shot([ana, cut]));
      review = removeRow(review, idOf(review, 'leo'));
      review = add(review, shot([leo, cy], totalOf([ana, leo, cy])));
      expect(rowNames(review)).toEqual(['ana', 'leo', 'cy']);
      expect(review.removed).toEqual([]);
    }
  );

  it('of a cut card stay when nothing more is known, and never take out someone else', () => {
    let review = add(emptyReview, shot([bottomHalf(zed), cy]));
    review = removeRow(review, idOf(review, null));
    review = add(review, shot([bottomHalf(zed), cy]));
    expect(rowNames(review)).toEqual(['cy']);
    review = add(review, shot([ana, leo, zed]));
    expect(rowNames(review)).toEqual(['ana', 'leo', 'zed', 'cy']);
  });

  it('do not take out an account the user also kept', () => {
    let review = add(emptyReview, shot([ana, leo]), shot([kim, cy]), shot([leo, acct('dee', 5000, 1)]));
    const [l] = review.rows.filter((r) => r.name === 'leo');
    const copy = { ...l, id: 'copy', origins: ['2:0'], changedOn: {} };
    review = { ...review, rows: [...review.rows.map((r) => (r === l ? { ...r, origins: ['0:1'] } : r)), copy] };
    review = add(removeRow(review, 'copy'), shot([cy]));
    expect(rowNames(review).filter((name) => name === 'leo')).toHaveLength(1);
    expect(review.removed).toEqual([]);
  });

  it('keep the edits for Restore, even after more screenshots', () => {
    let review = add(emptyReview, shot([ana, leo]));
    const id = idOf(review, 'leo');
    review = editRow(review, id, { playerName: 'Alex', inCents: 6000 });
    review = add(removeRow(review, id), shot([leo, zed, cy]));
    expect(rowNames(review)).toEqual(['ana', 'zed', 'cy']);
    review = restoreRemoved(review);
    expect(review.removed).toEqual([]);
    expect(review.rows.find((r) => r.id === id)).toMatchObject({ name: 'leo', playerName: 'Alex', inCents: 6000 });
    review = add(review, shot([cy]));
    expect(players(review)).toEqual([['ana', 'ana'], ['leo', 'Alex'], ['zed', 'zed'], ['cy', 'cy']]);
  });
});
