export interface ParsedAccount {
  name: string | null;
  inCents: number | null;
  outCents: number | null;
  stackCents: number | null;
  netCents: number | null;
}

export interface TableTotal {
  inCents: number;
  outCents: number;
  stackCents: number;
}

export interface ParsedScreenshot {
  fromLink?: boolean;
  accounts: ParsedAccount[];
  total: TableTotal | null;
}

/** Combined screenshots. A card is written "screenshot:position", such as "0:2". */
export interface CombinedLedger extends ParsedScreenshot {
  /** The cards behind each account, in the same order as `accounts`, most complete card first. */
  origins: string[][];
  /** False if a screenshot overlapped with no other, or only a weaker overlap agreed with the total. */
  certain: boolean;
}

export interface RememberedName {
  pokerNowName: string;
  playerName: string;
}

export type AmountField = 'inCents' | 'outCents' | 'stackCents' | 'netCents';

export interface ImportRow extends ParsedAccount {
  id: string;
  /** The account as read, before user edits. */
  source: ParsedAccount;
  /** The cards this row was read from, most complete first. */
  origins: string[];
  /** What the user changed, and the card it was changed on, so it can never move to another account. */
  changedOn: Partial<Record<AmountField | 'playerName' | 'removed', string>>;
  playerName: string;
  /** The player name before "Merge selected" changed it. */
  preMergeName: string | null;
}

export interface PayoutImport {
  name: string;
  buyInCents: number;
  cashOutCents: number;
  pokerNowNames: string[];
}
