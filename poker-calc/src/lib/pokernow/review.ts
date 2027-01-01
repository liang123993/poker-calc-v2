import { combineScreenshots } from './combine';
import { changeRow, createRows } from './rows';
import type { AmountField, ImportRow, ParsedScreenshot, RememberedName, TableTotal } from './types';

export interface Names {
  known: string[];
  remembered: RememberedName[];
}

export interface Review {
  /** Only ever added to, so a card's position never changes. */
  shots: ParsedScreenshot[];
  total: TableTotal | null;
  /** False if a screenshot overlapped with no other, or only a weaker overlap agreed with the total. */
  certain: boolean;
  rows: ImportRow[];
  /** Kept so that adding a screenshot does not bring them back, and for Restore. */
  removed: ImportRow[];
}

export const emptyReview: Review = { shots: [], total: null, certain: true, rows: [], removed: [] };

/** Recombines every screenshot and carries over what the user has done so far. */
export function addShots(review: Review, newShots: ParsedScreenshot[], names: Names): Review {
  const shots = [...review.shots, ...newShots];
  const combined = combineScreenshots(shots);
  const all = createRows(combined, names.remembered, names.known, [...review.rows, ...review.removed]);
  return {
    shots,
    total: combined.total,
    certain: combined.certain,
    rows: all.filter((row) => !row.changedOn.removed),
    removed: all.filter((row) => row.changedOn.removed),
  };
}

/** Typing a player replaces any earlier merge name. */
export function editRow(
  review: Review,
  id: string,
  values: Partial<Pick<ImportRow, AmountField | 'playerName'>>
): Review {
  const change = 'playerName' in values ? { ...values, preMergeName: null } : values;
  return { ...review, rows: review.rows.map((row) => (row.id === id ? changeRow(row, change) : row)) };
}

export function removeRow(review: Review, id: string): Review {
  const removed = review.rows
    .filter((row) => row.id === id)
    .map((row) => ({ ...row, changedOn: { ...row.changedOn, removed: row.origins[0] } }));
  return { ...review, rows: review.rows.filter((row) => row.id !== id), removed: [...review.removed, ...removed] };
}

export function restoreRemoved(review: Review): Review {
  const restored = review.removed.map((row) => ({ ...row, changedOn: { ...row.changedOn, removed: undefined } }));
  return { ...review, rows: [...review.rows, ...restored], removed: [] };
}
