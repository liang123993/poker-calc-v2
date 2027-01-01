import { afterEach, expect, it, vi } from 'vitest';
import { POST } from './route';

function request(link: string, wholeUnits?: boolean) {
  return POST(new Request('http://localhost/api/pokernow', {
    method: 'POST', body: JSON.stringify({ link, wholeUnits }),
  }));
}

afterEach(() => vi.unstubAllGlobals());

it('only fetches the fixed PokerNow endpoint and preserves the ledger amounts', async () => {
  const ledger = {
    buyInTotal: 5000, buyOutTotal: 2000, inGameTotal: 3000,
    playersInfos: { a: { names: ['Jo'], buyInSum: 5000, buyOutSum: 2000, inGame: 3000, net: 0 } },
  };
  const fetchLedger = vi.fn(async () => Response.json(ledger));
  vi.stubGlobal('fetch', fetchLedger);
  expect((await request('https://pokernow.com.evil.example/games/a')).status).toBe(400);
  expect(fetchLedger).not.toHaveBeenCalled();
  const link = 'https://pokernow.club/games/a-b?token=secret';
  expect((await (await request(link, false)).json()).accounts).toEqual([
    { name: 'Jo', inCents: 5000, outCents: 2000, stackCents: 3000, netCents: 0 },
  ]);
  expect(fetchLedger).toHaveBeenCalledWith('https://www.pokernow.com/games/a-b/players_sessions',
    expect.objectContaining({ redirect: 'error' }));
  expect((await (await request(link)).json()).total.inCents).toBe(500000);
  ledger.buyInTotal++;
  expect((await request(link)).status).toBe(502);
});
