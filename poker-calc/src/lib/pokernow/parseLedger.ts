import type { AmountField, ParsedAccount, ParsedScreenshot, TableTotal } from './types';

type Amounts = { field: AmountField; cents: number | null }[];

/** The order in which a card shows its amounts. */
const FIELD_ORDER: AmountField[] = ['inCents', 'outCents', 'stackCents', 'netCents'];

const DETAILS = /^(.*)DETA[IlL1|]{2}S/;
const SPACED_AT = /^(.*)(?:^|\s)[@©®](?:\s|$)/;
const FOOTER = /poker\s*now[\s.,]*c[o0][mrn]/i;
const TOTAL = /^\W*TA\w{1,3}\s*TOTA/i;
// The colon may be lost, but then a number must follow. "BUY-IN" is a header, not a label.
const LABEL = /(^|[^\w-])([il1|]n|[o0]ut|stack|net)\s*(?:[:;.]\s*|(?=[+\-−–—]?\s*\d))/gi;

/** Returns null unless the whole text is one clear amount, so a garbled one is never half-read. */
function parseCents(text: string): number | null {
  const cleaned = text.trim().replace(/(\s+[^\d\s]+)+$/, ''); // stray marks after the amount
  const match = cleaned.match(/^([+\-−–—]?)\s*\$?\s*(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/);
  if (!match) return null;
  const cents = Number(match[2].replace(/,/g, '')) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
  const negative = match[1] !== '' && match[1] !== '+';
  return negative && cents !== 0 ? -cents : cents;
}

function fieldFor(label: string): AmountField {
  const text = label.toLowerCase();
  if (text === 'stack') return 'stackCents';
  if (text === 'net') return 'netCents';
  return text.endsWith('ut') ? 'outCents' : 'inCents';
}

function readAmounts(line: string): Amounts {
  if (!/\d/.test(line)) return [];
  const labels = Array.from(line.matchAll(LABEL));
  return labels.map((label, i) => {
    const field = fieldFor(label[2]);
    const cents = parseCents(line.slice(label.index! + label[0].length, labels[i + 1]?.index));
    // Only net can be negative; anything else is a misread.
    return { field, cents: cents !== null && cents < 0 && field !== 'netCents' ? null : cents };
  });
}

function readTotal(lines: string[]): TableTotal | null {
  // The total can wrap onto the next lines.
  for (let count = 1; count <= 3; count++) {
    const amounts = readAmounts(lines.slice(0, count).join(' '));
    const get = (field: AmountField) => amounts.find((a) => a.field === field)?.cents ?? null;
    const [inCents, outCents, stackCents] = [get('inCents'), get('outCents'), get('stackCents')];
    if (inCents !== null && outCents !== null && stackCents !== null) return { inCents, outCents, stackCents };
  }
  return null;
}

/** Reads the OCR text of one ledger screenshot. Anything unreadable becomes null. */
export function parseLedgerText(text: string): ParsedScreenshot {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  const accounts: ParsedAccount[] = [];
  let lastField = FIELD_ORDER.length; // position of the newest account's last amount

  const addAccount = (name: string | null) => {
    accounts.push({ name, inCents: null, outCents: null, stackCents: null, netCents: null });
    lastField = -1;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const details = line.match(DETAILS);
    const beforeAt = (details ? details[1] : line).match(SPACED_AT);

    if (!details) {
      if (FOOTER.test(line)) continue;

      const amounts = readAmounts(line);
      const has = (field: AmountField) => amounts.some((a) => a.field === field);
      const looksLikeTotal = has('inCents') && has('outCents') && has('stackCents') && !has('netCents');
      if (looksLikeTotal || (TOTAL.test(line) && !beforeAt)) {
        return { accounts, total: readTotal(lines.slice(i)) };
      }

      // A lone label needs its colon and no "@", so words in names or page text do not count.
      if (amounts.length > 1 || (amounts.length === 1 && !beforeAt && /^\W*\w+\s*[:;]/.test(line))) {
        for (const { field, cents } of amounts) {
          // An amount out of order belongs to another card, whose name was cut off or unreadable.
          if (FIELD_ORDER.indexOf(field) <= lastField) addAccount(null);
          accounts[accounts.length - 1][field] = cents;
          lastField = FIELD_ORDER.indexOf(field);
        }
        continue;
      }
      if (!beforeAt) continue;
    }

    addAccount((beforeAt ? beforeAt[1] : details![1]).trim() || null);
  }
  return { accounts, total: null };
}
