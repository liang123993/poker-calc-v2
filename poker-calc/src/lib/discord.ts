import type { Transfer } from '@/types/player';
import { groupByReceiver } from './transfers';

type Profile = { discord?: string; beem?: string; payid?: boolean };
const key = (name: string) => name.trim().toLowerCase();
const dollars = (cents: number) => '$' + (cents / 100).toFixed(2);

export function drafts(raw: string, transfers: Transfer[], number: number) {
    const roster = new Map<string, Profile>();
    const ids = new Set<string>(), handles = new Set<string>();
    for (const [name, profile] of Object.entries(JSON.parse(raw) as Record<string, Profile>)) {
        const {discord, beem} = profile;
        if (!key(name) || roster.has(key(name)) || (discord !== undefined &&
            (typeof discord !== 'string' || !/^\d{17,20}$/.test(discord) || ids.has(discord))) ||
            (beem !== undefined && (typeof beem !== 'string' || !/^[a-zA-Z0-9_.-]{1,40}$/.test(beem)
            || handles.has(key(beem)) || profile.payid))) throw Error('Invalid or duplicate player mapping');
        if (discord) ids.add(discord);
        if (beem) handles.add(key(beem));
        roster.set(key(name), profile);
    }
    const names = new Map<string, string>();
    for (const {from, to, amount} of transfers) {
        for (const name of [from, to]) {
            if (!key(name) || name.length > 64 || /[\r\n]/.test(name) ||
                (names.has(key(name)) && names.get(key(name)) !== name)) throw Error('Ambiguous player');
            names.set(key(name), name);
        }
        if (key(from) === key(to) || !Number.isFinite(amount) || amount <= 0 ||
            !Number.isSafeInteger(Math.round(amount * 100)) || Math.round(amount * 100) / 100 !== amount)
            throw Error('Invalid transfer');
    }
    return groupByReceiver(transfers).map(group => {
        const winner = roster.get(key(group.to));
        const amounts = new Map<string, number>();
        for (const t of group.transfers)
            amounts.set(t.from, (amounts.get(t.from) ?? 0) + Math.round(t.amount * 100));
        const players: string[] = [];
        let total = 0;
        const lines = ['**Game #' + number + ' · Collect ' + dollars(Math.round(group.total * 100)) + '**'];
        for (const [name, cents] of amounts) {
            const payer = roster.get(key(name));
            const handle = !winner?.payid && payer?.beem;
            if (handle) {
                players.push(handle);
                total += cents;
            }
            const method = handle ? '@' + handle : winner?.payid || payer?.payid ? 'PayID' : 'manual';
            lines.push(name.replace(/[^\p{L}\p{N} .'-]/gu, '') + ' (' + method + ') — ' + dollars(cents));
        }
        const components = [];
        if (players.length) {
            const params = new URLSearchParams({amount: String(total), description: 'Poker #' + number});
            const url = 'https://www.beem.com.au/split?' + params.toString().replaceAll('+', '%20') + '&handle=' + players.join(',');
            if (url.length > 512) throw Error('Link too long');
            lines.push('Beem starts with equal amounts. Set yourself to $0 and enter the Beem shares above. Check everyone before swiping. This split may be outside GG.');
            components.push({type: 1, components: [{type: 2, style: 5, label: 'Open Beem split · ' + dollars(total), url}]});
        }
        const content = lines.join('\n');
        if (content.length > 2000) throw Error('Message too long');
        return {name: group.to, id: winner?.discord, message: {content, components, allowed_mentions: {parse: []}}};
    });
}

export async function notifyWinners(groupId: string, transfers: Transfer[], number?: number) {
    const {DISCORD_TOKEN, DISCORD_PLAYERS, DISCORD_GROUP_ID} = process.env;
    if (!number || !DISCORD_TOKEN || !DISCORD_PLAYERS || groupId !== DISCORD_GROUP_ID)
        return 'No Discord messages sent. Check the game number, group and Discord configuration.';
    const signal = AbortSignal.timeout(10000);
    async function post(path: string, data: unknown) {
        const response = await fetch('https://discord.com/api/v10/' + path, {
            method: 'POST', redirect: 'error', signal,
            headers: {Authorization: 'Bot ' + DISCORD_TOKEN, 'Content-Type': 'application/json'},
            body: JSON.stringify(data)
        });
        if (!response.ok) throw Error('Discord request failed');
        return response.json();
    }
    const results = [];
    for (const {id, name, message} of drafts(DISCORD_PLAYERS, transfers, number)) {
        if (!id) {
            results.push(name + ' skipped (no linked Discord ID)');
            continue;
        }
        try {
            const channel = await post('users/@me/channels', {recipient_id: id});
            if (!/^\d+$/.test(channel.id)) throw Error('Missing DM channel');
            await post('channels/' + channel.id + '/messages', message);
            results.push(name + ' sent');
        } catch {
            results.push(name + ' delivery unconfirmed');
        }
    }
    return 'Discord DMs — ' + results.join(', ');
}
