import { describe, expect, it, vi } from 'vitest';
import { accountIssue, combineScreenshots, compareTotal } from './combine';
import { parseLedgerText } from './parseLedger';
import type { ParsedAccount, ParsedScreenshot, TableTotal } from './types';

// Counts name comparisons, to measure work without a clock.
const work = vi.hoisted(() => ({ names: 0 }));
vi.mock('./names', async (importOriginal) => {
  const names = await importOriginal<typeof import('./names')>();
  return {
    ...names,
    pokerNowKey: (name: string) => {
      work.names++;
      return names.pokerNowKey(name);
    },
  };
});

/** Amounts in dollars; net defaults to the correct value. */
function acct(
  name: string | null,
  buyIn: number | null,
  out: number | null,
  stack: number | null,
  net: number | null = buyIn === null || out === null || stack === null ? null : out + stack - buyIn
): ParsedAccount {
  const cents = (n: number | null) => (n === null ? null : n * 100);
  return { name, inCents: cents(buyIn), outCents: cents(out), stackCents: cents(stack), netCents: cents(net) };
}
const shot = (accounts: ParsedAccount[], total: TableTotal | null = null): ParsedScreenshot => ({ accounts, total });
const totalOf = (accounts: ParsedAccount[]): TableTotal => ({
  inCents: accounts.reduce((sum, a) => sum + a.inCents!, 0),
  outCents: accounts.reduce((sum, a) => sum + a.outCents!, 0),
  stackCents: accounts.reduce((sum, a) => sum + a.stackCents!, 0),
});
const combined = (...shots: ParsedScreenshot[]) => combineScreenshots(shots).accounts;

const ana = acct('ana', 50, 0, 80);
const bo = acct('bo', 40, 10, 0);
const cy = acct('cy', 30, 0, 45);
const dee = acct('dee', 60, 0, 45);
const eve = acct('eve', 20, 5, 1);

describe('accountIssue', () => {
  it('flags missing and inconsistent amounts', () => {
    expect(accountIssue(ana)).toBeNull();
    expect(accountIssue(acct('x', 50, 0, 80, 31))).toBe('mismatch');
    expect(accountIssue(acct('x', 50, 0, null))).toBe('incomplete');
  });
});

describe('compareTotal', () => {
  it('reports a match, the difference (accounts minus table) or a missing total', () => {
    const total = totalOf([ana, bo]);
    expect(compareTotal([ana, bo], total)).toEqual({
      status: 'match',
      difference: { inCents: 0, outCents: 0, stackCents: 0 },
    });
    expect(compareTotal([ana], total)).toEqual({
      status: 'mismatch',
      difference: { inCents: -4000, outCents: -1000, stackCents: 0 },
    });
    expect(compareTotal([ana], null)).toEqual({ status: 'missing', difference: null });
  });
});

describe('combineScreenshots', () => {
  it('joins overlapping screenshots in any upload order', () => {
    const shots = [shot([ana, bo, cy]), shot([bo, cy, dee]), shot([dee, eve])];
    for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
      expect(combined(...order.map((i) => shots[i]))).toEqual([ana, bo, cy, dee, eve]);
    }
  });

  it('counts a repeated or contained screenshot once', () => {
    expect(combined(shot([ana, bo]), shot([ana, bo]))).toEqual([ana, bo]);
    expect(combined(shot([bo]), shot([ana, bo, cy]))).toEqual([ana, bo, cy]);
  });

  it('never collapses identical accounts within one screenshot', () => {
    expect(combined(shot([ana, ana, bo]))).toEqual([ana, ana, bo]);
    expect(combined(shot([ana, bo, bo]), shot([bo, bo, cy]))).toEqual([ana, bo, bo, cy]);
  });

  it('keeps every account, in upload order, when nothing overlaps', () => {
    expect(combined(shot([cy, dee]), shot([ana, bo]))).toEqual([cy, dee, ana, bo]);
  });

  it('does not join on conflicting amounts', () => {
    expect(combined(shot([ana, bo]), shot([{ ...bo, inCents: 4100 }, cy]))).toHaveLength(4);
  });

  it('fills a cut card from its full copy, whichever side is cut', () => {
    const cutTop = acct(null, null, null, 0, -30);
    const cutBottom = acct('bo', 40, 10, null);
    expect(combined(shot([ana, bo]), shot([cutTop, cy]))).toEqual([ana, bo, cy]);
    expect(combined(shot([ana, cutBottom]), shot([bo, cy]))).toEqual([ana, bo, cy]);
    expect(combined(shot([ana, acct('bo', null, null, null)]), shot([bo, cy]))).toEqual([ana, bo, cy]);
  });

  it('fills a cut card from a contained screenshot', () => {
    expect(combined(shot([ana, acct('bo', 40, 10, null)]), shot([bo]))).toEqual([ana, bo]);
  });

  it('does not join a nameless card on a single amount', () => {
    expect(combined(shot([ana, bo]), shot([acct(null, null, null, 0, null), cy]))).toHaveLength(4);
  });

  it('joins a misread name only when all amounts agree', () => {
    const misread = { ...dee, name: 'riverkimq' };
    const right = { ...dee, name: 'riverking' };
    expect(combined(shot([ana, right]), shot([misread, cy]))).toEqual([ana, right, cy]);
    expect(combined(shot([ana, right]), shot([{ ...misread, netCents: null }, cy]))).toHaveLength(4);
  });

  it('keeps different short names with the same amounts', () => {
    expect(combined(shot([ana, acct('al', 50, 0, 0)]), shot([acct('bo', 50, 0, 0), cy]))).toHaveLength(4);
  });

  it('uses a shorter overlap when only that agrees with the table total', () => {
    const all = [ana, bo, bo, bo, cy];
    expect(combined(shot([ana, bo, bo]), shot([bo, bo, cy], totalOf(all)))).toEqual(all);
    expect(combined(shot([bo, bo, cy], totalOf(all)), shot([ana, bo, bo]))).toEqual(all);
    // Not an overlap at all.
    expect(combined(shot([ana, bo]), shot([bo, cy], totalOf([ana, bo, bo, cy])))).toEqual([ana, bo, bo, cy]);
    expect(combined(shot([ana, bo]), shot([bo], totalOf([ana, bo, bo])))).toEqual([ana, bo, bo]);
  });

  it('never puts players after the table total', () => {
    const last = shot([dee, bo], totalOf([ana, bo, cy, dee, bo]));
    expect(combined(last, shot([bo, cy]), shot([ana, bo]))).toEqual([dee, bo, ana, bo, cy]);
  });

  it('prefers fully joined screenshots when several results agree with the total', () => {
    // Losing a twin but listing bo twice gives the same total as the true ledger.
    const lost = (name: string) => acct(name, 50, 0, 0);
    const [twin, busted, leo, sam] = ['twin', 'bo', 'leo', 'sam'].map(lost);
    const all = [twin, twin, twin, ana, cy, busted, dee, leo, sam];
    const { accounts, certain } = combineScreenshots([
      shot([twin, acct('twin', null, null, null)]),
      shot([twin, ana, cy, busted]),
      shot([twin, twin, { ...ana, stackCents: null, netCents: null }]),
      shot([busted, dee, leo]),
      shot([leo, sam], totalOf(all)),
    ]);
    expect(accounts).toEqual(all);
    expect(certain).toBe(false);
  });

  it('says whether the joins are certain', () => {
    expect(combineScreenshots([shot([ana, bo]), shot([bo, cy])]).certain).toBe(true);
    expect(combineScreenshots([shot([ana, bo]), shot([], totalOf([ana, bo]))]).certain).toBe(true);
    expect(combineScreenshots([shot([ana]), shot([bo], totalOf([ana, bo]))]).certain).toBe(false);
    // Only a shorter overlap agrees with the total.
    expect(combineScreenshots([shot([ana, bo, bo]), shot([bo, bo, cy], totalOf([ana, bo, bo, bo, cy]))]).certain).toBe(false);
  });

  it('keeps the longest overlap when nothing agrees with the total', () => {
    const total = totalOf([ana, bo, cy, dee]);
    expect(combineScreenshots([shot([ana, bo]), shot([bo, cy], total)])).toMatchObject({ accounts: [ana, bo, cy], total });
  });

  it('keeps a total from a contained or account-free screenshot', () => {
    const total = totalOf([ana, bo]);
    expect(combineScreenshots([shot([ana, bo]), shot([bo], total)]).total).toEqual(total);
    expect(combineScreenshots([shot([ana, bo]), shot([], total)])).toMatchObject({ accounts: [ana, bo], total });
  });

  it('prefers the total that agrees when two copies were read differently', () => {
    const total = totalOf([ana, bo]);
    const misread = { ...total, inCents: 1 };
    expect(combineScreenshots([shot([ana, bo], misread), shot([ana, bo], total)]).total).toEqual(total);
  });

  it('limits the work for many identical screenshots and a wrong total', () => {
    const many = Array.from({ length: 10 }, () => shot(Array(10).fill(bo)));
    many.push(shot([], totalOf([ana])));
    work.names = 0;
    expect(combined(...many)).toHaveLength(10);
    expect(work.names).toBeGreaterThan(0);
    expect(work.names).toBeLessThan(5_000_000);
  }, 60_000);

  it('handles no screenshots', () => {
    expect(combineScreenshots([])).toEqual({ accounts: [], origins: [], total: null, certain: true });
  });

  it('prefers a shorter exact overlap over a longer one with misread names', () => {
    const [a1, a2, a3] = ['samson', 'samsen', 'samsan'].map((name) => acct(name, 50, 0, 0));
    expect(combined(shot([ana, a1, a2]), shot([a2, a3, cy]))).toEqual([ana, a1, a2, a3, cy]);
  });

  it('never treats names that differ only in digits as misread', () => {
    const [sam1, sam2, sam3] = ['sam1', 'sam2', 'sam3'].map((name) => acct(name, 50, 0, 0));
    expect(combined(shot([ana, sam1, sam2]), shot([sam2, sam3, cy]))).toEqual([ana, sam1, sam2, sam3, cy]);
    expect(combined(shot([ana, sam2]), shot([sam3, cy]))).toHaveLength(4);
    expect(combined(shot([ana, { ...sam1, name: 'samI' }]), shot([sam2, cy]))).toHaveLength(4);
  });

  it('reports which cards each account came from, the most complete first', () => {
    const cut = acct(null, null, null, 0, -30);
    const { origins } = combineScreenshots([shot([cut, cy]), shot([]), shot([ana, bo])]);
    expect(origins).toEqual([['2:0'], ['2:1', '0:0'], ['0:1']]);
  });
});

describe('from OCR text to table total', () => {
  const first = `FULL LOG REPLAYER X
PLAYER BUY-IN BUY-OUT STACK NET J)
N———
river king @ _A1bCdEf2g DETAILS
In: 50.00 Out: 0.00
Stack: 81.50 Net: +31.50
otto DETAILS
In: 50.00 Out: 0.00
Stack: 0.00 Net: -50.00
Iguana @ abcDeFG hI DETAILS
In: 1,100.00 Out: 20.00
< ©  pokernow.com Cee`;
  const second = `FULL LOG REPLAYER X
Stack: 0.00 Net: -50.00
lguana @ ab?D(FGxhI DETAILS
In: 1,100.00 Out: 20.00
Stack: 1,098.50 Net: +18.50
otto @ zzcDeFGxhI DETAILS
In: 50.00 Out: 0.00
Stack: 50.00 Net: 0.00
TABLE TOTAL IN: 1,250.00 OUT: 20.00 STACK: 1,230.00
< ©  pokernow.com Cee`;

  it.each([['in order', [first, second]], ['reversed', [second, first]], ['repeated', [first, second, first]]])(
    'agrees with the table total: %s',
    (_, texts) => {
      const { accounts, total } = combineScreenshots(texts.map(parseLedgerText));
      expect(accounts.map((a) => a.name)).toEqual(['river king', 'otto', expect.stringMatching(/^[Il]guana$/), 'otto']);
      expect(accounts.map(accountIssue)).toEqual([null, null, null, null]);
      expect(compareTotal(accounts, total).status).toBe('match');
    }
  );
});
