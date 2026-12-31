import { pokerNowKey } from './names';
import type { CombinedLedger, ParsedAccount, ParsedScreenshot, TableTotal } from './types';

const AMOUNTS = ['inCents', 'outCents', 'stackCents', 'netCents'] as const;
const MAX_COMBINATIONS = 200;

export function accountIssue(a: ParsedAccount): 'incomplete' | 'mismatch' | null {
  const { inCents, outCents, stackCents, netCents } = a;
  if (inCents === null || outCents === null || stackCents === null || netCents === null) return 'incomplete';
  return outCents + stackCents - inCents === netCents ? null : 'mismatch';
}

/** The difference is accounts minus table. Missing amounts count as 0; accountIssue flags those. */
export function compareTotal(
  accounts: ParsedAccount[],
  total: TableTotal | null
): { status: 'match' | 'mismatch' | 'missing'; difference: TableTotal | null } {
  if (!total) return { status: 'missing', difference: null };
  const difference = {
    inCents: accounts.reduce((sum, a) => sum + (a.inCents ?? 0), 0) - total.inCents,
    outCents: accounts.reduce((sum, a) => sum + (a.outCents ?? 0), 0) - total.outCents,
    stackCents: accounts.reduce((sum, a) => sum + (a.stackCents ?? 0), 0) - total.stackCents,
  };
  const matches = !difference.inCents && !difference.outCents && !difference.stackCents;
  return { status: matches ? 'match' : 'mismatch', difference };
}

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

/** Whether two readings could be the same account; "similar" means the names differ slightly. */
function compareAccounts(a: ParsedAccount, b: ParsedAccount): 'exact' | 'similar' | null {
  let shared = 0;
  for (const field of AMOUNTS) {
    if (a[field] === null || b[field] === null) continue;
    if (a[field] !== b[field]) return null;
    shared++;
  }
  if (a.name === null || b.name === null) return shared >= 2 ? 'exact' : null;

  const [keyA, keyB] = [pokerNowKey(a.name), pokerNowKey(b.name)];
  if (keyA === keyB) return 'exact';
  if (shared < AMOUNTS.length) return null;
  // "sam1" and "sam2" are usually two accounts. "l" is dropped too, as it can be a misread 1.
  const withoutDigits = (key: string) => key.replace(/[\dl]/g, '');
  if (/\d/.test(a.name + b.name) && withoutDigits(keyA) === withoutDigits(keyB)) return null;
  // Up to two misread characters, but fewer in short names: "al" and "bo" can both have lost
  // the same buy-in, and must not become one account.
  const allowed = Math.min(2, Math.floor(Math.max(keyA.length, keyB.length) / 4));
  return editDistance(keyA, keyB) <= allowed ? 'similar' : null;
}

/** How many of the name and amounts could not be read. */
export function countGaps(a: ParsedAccount): number {
  return [a.name, ...AMOUNTS.map((field) => a[field])].filter((value) => value === null).length;
}

type Card = { account: ParsedAccount; origins: string[] };

/** Keeps the more complete copy and fills its gaps from the other. */
function mergeCopies(a: Card, b: Card): Card {
  const [best, other] = countGaps(b.account) < countGaps(a.account) ? [b, a] : [a, b];
  return {
    account: {
      name: best.account.name ?? other.account.name,
      inCents: best.account.inCents ?? other.account.inCents,
      outCents: best.account.outCents ?? other.account.outCents,
      stackCents: best.account.stackCents ?? other.account.stackCents,
      netCents: best.account.netCents ?? other.account.netCents,
    },
    origins: [...best.origins, ...other.origins],
  };
}

/** `atEnd`: the table total was right below these cards, so no player can follow them. */
type Run = { id: number; cards: Card[]; atEnd: boolean };
/** `right` can start at any of these positions in `left`, best first. */
type Join = { left: Run; right: Run; starts: number[]; exact: boolean; contained: boolean; overlap: number };

function findJoin(left: Run, right: Run): Join | null {
  const overlapAt = (start: number) => Math.min(left.cards.length - start, right.cards.length);
  const exactStarts: number[] = [];
  const similarStarts: number[] = [];
  // Going forward through `left` gives the longest overlap first.
  for (let start = 0; start < left.cards.length; start++) {
    const rightEnd = start + right.cards.length;
    if (left.atEnd && rightEnd > left.cards.length) continue;
    if (right.atEnd && rightEnd < left.cards.length) continue;
    let exact = true;
    let i = 0;
    for (; i < overlapAt(start); i++) {
      const result = compareAccounts(left.cards[start + i].account, right.cards[i].account);
      if (!result) break;
      if (result === 'similar') exact = false;
    }
    if (i === overlapAt(start)) (exact ? exactStarts : similarStarts).push(start);
  }
  // Exact names are better evidence than a longer overlap with misread ones.
  const starts = [...exactStarts, ...similarStarts];
  if (starts.length === 0) return null;
  return {
    left,
    right,
    starts,
    exact: exactStarts.length > 0,
    contained: starts[0] + right.cards.length <= left.cards.length,
    overlap: overlapAt(starts[0]),
  };
}

function isBetter(a: Join, b: Join): boolean {
  if (a.exact !== b.exact) return a.exact;
  if (a.contained !== b.contained) return a.contained;
  return a.overlap > b.overlap;
}

/**
 * Joins runs until none overlap. `choices` says which alternative to use at each join: 0 is the
 * best overlap, higher numbers are weaker ones, and the last one leaves the pair apart.
 */
function joinRuns(shots: Omit<Run, 'id'>[], choices: number[]) {
  let runs: Run[] = shots.map((shot, id) => ({ ...shot, id }));
  let nextId = runs.length;
  const joins = new Map<string, Join | null>(); // null: no overlap, or left apart
  const alternatives: number[] = [];

  const findBestJoin = () => {
    let best: Join | null = null;
    for (const left of runs) {
      for (const right of runs) {
        if (left === right) continue;
        const key = `${left.id}>${right.id}`;
        if (!joins.has(key)) joins.set(key, findJoin(left, right));
        const join = joins.get(key);
        if (join && (!best || isBetter(join, best))) best = join;
      }
    }
    return best;
  };

  for (let join: Join | null = findBestJoin(); join; join = findBestJoin()) {
    const { left, right, starts } = join;
    const start = starts[choices[alternatives.length] ?? 0];
    alternatives.push(starts.length);
    if (start === undefined) {
      joins.set(`${left.id}>${right.id}`, null);
      continue;
    }
    const cards = left.cards.map((card, i) => {
      const copy = i >= start ? right.cards[i - start] : undefined;
      return copy ? mergeCopies(card, copy) : card;
    });
    cards.push(...right.cards.slice(left.cards.length - start));
    const joined = { id: nextId++, cards, atEnd: left.atEnd || right.atEnd };
    const position = Math.min(runs.indexOf(left), runs.indexOf(right));
    runs = runs.map((run, i) => (i === position ? joined : run)).filter((run) => run !== left && run !== right);
  }
  const cards = runs.flatMap((run) => run.cards);
  return { accounts: cards.map((c) => c.account), origins: cards.map((c) => c.origins), alternatives, runCount: runs.length };
}

/** Joins overlapping screenshots, in any order, so each account counts once. */
export function combineScreenshots(shots: ParsedScreenshot[]): CombinedLedger {
  const lists = shots
    .map((shot, s) => ({
      cards: shot.accounts.map((account, c) => ({ account, origins: [`${s}:${c}`] })),
      atEnd: shot.total !== null,
    }))
    .filter((shot) => shot.cards.length > 0);
  const totals = shots.flatMap((shot) => shot.total ?? []);

  // Best overlaps first. If a visible total disagrees, try weaker ones. Several results can agree
  // when players lost the same amount, so prefer the one that leaves the fewest screenshots apart.
  const queue: number[][] = [[]];
  let first: CombinedLedger | null = null;
  let agreed: (CombinedLedger & { runCount: number }) | null = null;
  for (let tried = 0; tried < queue.length && tried < MAX_COMBINATIONS; tried++) {
    const choices = queue[tried];
    const { accounts, origins, alternatives, runCount } = joinRuns(lists, choices);
    const total = totals.find((t) => compareTotal(accounts, t).status === 'match');
    if (total && (!agreed || runCount < agreed.runCount)) {
      agreed = { accounts, origins, total, certain: runCount <= 1 && tried === 0, runCount };
    }
    if (agreed && agreed.runCount <= 1) break;
    first ??= { accounts, origins, total: totals[0] ?? null, certain: runCount <= 1 };
    if (totals.length === 0) break;
    for (let i = choices.length; i < alternatives.length && queue.length < MAX_COMBINATIONS; i++) {
      for (let choice = 1; choice <= alternatives[i]; choice++) {
        queue.push([...choices, ...Array(i - choices.length).fill(0), choice]);
      }
    }
  }
  if (agreed) {
    const { accounts, origins, total, certain } = agreed;
    return { accounts, origins, total, certain };
  }
  return first ?? { accounts: [], origins: [], total: null, certain: true };
}
