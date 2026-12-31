import { describe, expect, it } from 'vitest';
import { playerKey, playerStatus, pokerNowKey, suggestPlayer } from './names';

describe('keys', () => {
  it('playerKey ignores case and spacing only', () => {
    expect(playerKey('  River   King ')).toBe('river king');
    expect(playerKey('Ian')).not.toBe(playerKey('lan'));
  });

  it('pokerNowKey treats I, l, 1 and | as the same', () => {
    expect(new Set(['Ian', 'lan', '1an', '|an'].map(pokerNowKey)).size).toBe(1);
  });
});

describe('suggestPlayer', () => {
  const remembered = [{ pokerNowName: 'Iguana', playerName: 'alex' }];

  it('uses a remembered name first, in the known spelling', () => {
    expect(suggestPlayer('lguana', remembered, ['Alex', 'Iguana'])).toBe('Alex');
    expect(suggestPlayer('lguana', remembered, [])).toBe('alex');
  });

  it('leaves the choice to the user when known players look alike', () => {
    expect(suggestPlayer('Ian', [], ['Ian', 'Lan'])).toBe('');
    expect(suggestPlayer('Ian', [{ pokerNowName: 'Ian', playerName: 'Ian' }], ['Ian', 'Lan'])).toBe('');
  });

  it('uses a unique look-alike and leaves several for the user', () => {
    expect(suggestPlayer('1an', [], ['Ian', 'Bo'])).toBe('Ian');
    expect(suggestPlayer('1an', [], ['Ian', 'Lan'])).toBe('');
  });

  it('leaves conflicting remembered names for the user', () => {
    const conflicting = [...remembered, { pokerNowName: '1guana', playerName: 'Bo' }];
    expect(suggestPlayer('Iguana', conflicting, [])).toBe('');
  });

  it('falls back to the PokerNow name, or nothing when it was unreadable', () => {
    expect(suggestPlayer('newbie', remembered, ['Alex'])).toBe('newbie');
    expect(suggestPlayer(null, remembered, ['Alex'])).toBe('');
  });
});

describe('playerStatus', () => {
  it('uses only the exact player key', () => {
    expect(playerStatus(' ALEX ', ['Alex'])).toBe('existing');
    expect(playerStatus('lan', ['Ian'])).toBe('new');
    expect(playerStatus('  ', ['Ian'])).toBe('empty');
  });
});
