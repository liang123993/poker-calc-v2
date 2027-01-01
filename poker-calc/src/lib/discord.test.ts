import {afterEach, expect, test, vi} from 'vitest';
import {drafts, notifyWinners} from './discord';

const roster = JSON.stringify({Liang:{discord:'123456789012345678'}, Hashika:{beem:'h4shika'}, Justin:{beem:'JustinLa'}, Guest:{payid:true}});
const transfers = [
    {from:'Hashika',to:'Liang',amount:120},
    {from:'Justin',to:'Liang',amount:45.01},
    {from:'Guest',to:'Liang',amount:10},
    {from:'Guest',to:'David',amount:5}
];
afterEach(() => {vi.unstubAllGlobals(); vi.unstubAllEnvs()});
test('one private split per winner, excludes PayID and preserves cents', () => {
    const [first, second] = drafts(roster, transfers, 42);
    expect(first.message.components[0].components[0].url).toBe('https://www.beem.com.au/split?amount=16501&description=Poker%20%2342&handle=h4shika,JustinLa');
    expect(first.message.content).toContain('Guest (PayID) — $10.00');
    expect(first.message.content).not.toContain('David');
    expect(second.id).toBeUndefined();
    expect(second.message.components).toHaveLength(0);
    expect(() => drafts(roster,[{from:'Justin',to:'Liang',amount:-1}],42)).toThrow();
});
test('only sends to linked winners in the configured group and reports failures', async () => {
    vi.stubEnv('DISCORD_TOKEN','mock').stubEnv('DISCORD_GROUP_ID','gg').stubEnv('DISCORD_PLAYERS',roster);
    const send = vi.fn().mockResolvedValueOnce(Response.json({id:'123'})).mockResolvedValueOnce(new Response(null,{status:403}));
    vi.stubGlobal('fetch',send);
    await notifyWinners('other',transfers,42);
    expect(send).not.toHaveBeenCalled();
    expect(await notifyWinners('gg',transfers,42)).toContain('Liang delivery unconfirmed');
    expect(send).toHaveBeenCalledTimes(2);
    expect(JSON.parse(send.mock.calls[0][1].body).recipient_id).toBe('123456789012345678');
});

test('posts the winner’s button privately with mentions disabled', async () => {
    vi.stubEnv('DISCORD_TOKEN','mock').stubEnv('DISCORD_GROUP_ID','gg').stubEnv('DISCORD_PLAYERS',roster);
    const send = vi.fn().mockResolvedValueOnce(Response.json({id:'789'})).mockResolvedValueOnce(Response.json({id:'987'}));
    vi.stubGlobal('fetch',send);
    expect(await notifyWinners('gg',transfers,42)).toContain('Liang sent');
    expect(send.mock.calls[1][0]).toBe('https://discord.com/api/v10/channels/789/messages');
    const payload = JSON.parse(send.mock.calls[1][1].body);
    expect(payload.allowed_mentions.parse).toEqual([]);
    expect(payload.components[0].components[0].style).toBe(5);
});
