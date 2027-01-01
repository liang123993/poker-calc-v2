import { describe, expect, it } from 'vitest';
import { parseLedgerText } from './parseLedger';

const names = (text: string) => parseLedgerText(text).accounts.map((a) => a.name);
const amounts = (text: string) => {
  const { inCents, outCents, stackCents, netCents } = parseLedgerText(text).accounts[0];
  return [inCents, outCents, stackCents, netCents];
};

describe('parseLedgerText', () => {
  it('reads a cut first card, a full card and the total', () => {
    const text = `FULL LOG REPLAYER X
In: 50.00 Out: 0.00
Stack: 81.50 Net: +31.50
river king @ _A1bCdEf2g DETAILS
In: 50.00 Out: 0.00
Stack: 0.00 Net: -50.00
TABLE TOTAL IN: 100.00 OUT: 0.00 STACK: 81.50`;
    expect(parseLedgerText(text)).toEqual({
      accounts: [
        { name: null, inCents: 5000, outCents: 0, stackCents: 8150, netCents: 3150 },
        { name: 'river king', inCents: 5000, outCents: 0, stackCents: 0, netCents: -5000 },
      ],
      total: { inCents: 10000, outCents: 0, stackCents: 8150 },
    });
  });

  it('ignores headers, tabs and footers', () => {
    expect(
      parseLedgerText('9:41 5G\nPLAYER BUY-IN BUY-OUT STACK NET J)\nN———\nOpen in 3 tabs\n< ©  pokernow.com Cee')
    ).toEqual({ accounts: [], total: null });
  });

  it('strips ids and DETAILS from names', () => {
    expect(names('otto DETAILS')).toEqual(['otto']);
    expect(names('otto @ abcDeFG hI DETAILS')).toEqual(['otto']);
    expect(names('otto @ ab?D(FG)H DETAILS >')).toEqual(['otto']);
    expect(names('otto @ abcDeFGxhI')).toEqual(['otto']);
    expect(names('otto @ DETAILS')).toEqual(['otto']);
    expect(names('sam © abc DETAILS\nbo ® abc DETAlLS')).toEqual(['sam', 'bo']);
  });

  it('keeps spaces and @ inside names', () => {
    expect(names('mo @ home @ abcdefghij DETAILS')).toEqual(['mo @ home']);
    expect(names('mo@home @ abcdefghij DETAILS')).toEqual(['mo@home']);
    expect(names('table total @ abcdefghij DETAILS')).toEqual(['table total']);
    expect(names('all in 4 u @ abcdefghij')).toEqual(['all in 4 u']);
  });

  it('keeps a card whose name could not be read', () => {
    expect(names('@ abcdefghij DETAILS\nIn: 1 Out: 0')).toEqual([null]);
  });

  it('reads signs, thousands and short decimals', () => {
    expect(amounts('a DETAILS\nIn: 1,250.5 Out: 7\nStack: 0 Net: −1,243.50')).toEqual([125050, 700, 0, -124350]);
    expect(amounts('a DETAILS\nIn: 1 Out: 0 |\nStack: 3.00 Net: + 2.00 J)')).toEqual([100, 0, 300, 200]);
  });

  it('never reads part of a garbled amount', () => {
    expect(amounts('a DETAILS\nIn: 5O.00 Out: 81,50\nStack: 1 250.00 Net: 5.000')).toEqual([null, null, null, null]);
  });

  it('gives nulls for a card cut after its name or its In/Out line', () => {
    expect(amounts('a @ abcdefghij DETAILS')).toEqual([null, null, null, null]);
    expect(amounts('a DETAILS\nIn: 5.00 Out: 1.00\n< © pokernow.com Cee')).toEqual([500, 100, null, null]);
  });

  it('reads a first card cut to its Stack/Net line', () => {
    expect(parseLedgerText('LOG REPLAYER X\nStack: 4.00 Net: -1.00\nb DETAILS').accounts).toEqual([
      { name: null, inCents: null, outCents: null, stackCents: 400, netCents: -100 },
      { name: 'b', inCents: null, outCents: null, stackCents: null, netCents: null },
    ]);
  });

  it('does not give amounts to the previous player when a name line is missing', () => {
    const { accounts } = parseLedgerText(`a DETAILS
In: 5.00 Out: 0.00
Stack: 5.00 Net: 0.00
~~~
In: 9.00 Out: 0.00
Stack: 0.00 Net: -9.00`);
    expect(accounts.map((a) => [a.name, a.inCents])).toEqual([['a', 500], [null, 900]]);
  });

  it('never reads the total as an account, even wrapped, misread or unreadable', () => {
    const total = { inCents: 100, outCents: 0, stackCents: 100 };
    for (const text of [
      'TABLE TOTAL IN: 1.00 OUT: 0.00 STACK: 1.00\n< © pokernow.com Cee',
      'TABLE TOTAL\nIN: 1.00 OUT: 0.00\nSTACK: 1.00\n9:41',
      'TAELE TOTAI IN: 1.00 OUT: 0.00 STACK: 1.00',
    ]) {
      expect(parseLedgerText(text)).toEqual({ accounts: [], total });
    }
    expect(parseLedgerText('TABLE TOTAL IN: 1.O0 OUT: 0.00 STACK: 1.00')).toEqual({ accounts: [], total: null });
  });
});
