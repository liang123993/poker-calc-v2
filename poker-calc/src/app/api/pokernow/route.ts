import { compareTotal } from '@/lib/pokernow/combine';

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const game = typeof body?.link === 'string' &&
    /^https:\/\/(?:www\.)?pokernow\.(?:com|club)\/games\/([\w-]{1,100})\/?(?:[?#].*)?$/i.exec(body.link.trim());
  if (!game) return Response.json({ error: 'Paste a PokerNow game link ending in /games/…' }, { status: 400 });

  const scale = body.wholeUnits === false ? 1 : 100;
  function cents(value: unknown) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value * scale)) throw new Error();
    return value * scale;
  }
  function amount(value: unknown) {
    const result = cents(value);
    if (result < 0) throw new Error();
    return result;
  }

  try {
    const response = await fetch(`https://www.pokernow.com/games/${game[1]}/players_sessions`, {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error();
    const data = await response.json();
    const total = {
      inCents: amount(data.buyInTotal),
      outCents: amount(data.buyOutTotal),
      stackCents: amount(data.inGameTotal),
    };
    const accounts = Object.values<Record<string, unknown>>(data.playersInfos).map(player => {
      const name = Array.isArray(player.names) && player.names[0];
      if (typeof name !== 'string' || !name.trim()) throw new Error();
      return {
        name: name.trim(),
        inCents: amount(player.buyInSum),
        outCents: amount(player.buyOutSum),
        stackCents: amount(player.inGame),
        netCents: cents(player.net),
      };
    });
    if (!accounts.length || compareTotal(accounts, total).status !== 'match') throw new Error();
    return Response.json({ accounts, total, fromLink: true });
  } catch {
    return Response.json({ error: 'Could not read a complete PokerNow ledger. Check the link or use screenshots.' }, { status: 502 });
  }
}
