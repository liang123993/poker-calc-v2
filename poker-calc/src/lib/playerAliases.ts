import mongoose from "mongoose";
import PlayerAlias from "@/models/PlayerAlias";
import { normalizePlayerName } from "@/lib/playerNames";
import { playerKey, pokerNowKey } from "@/lib/pokernow/names";

const MAX_NAME_LENGTH = 100;

export interface AliasEntry {
    aliasKey: string;
    pokerNowName: string;
    playerName: string;
}

// Trimmed string, or null if the value is not a usable name
function cleanName(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const name = value.trim();
    return name && name.length <= MAX_NAME_LENGTH ? name : null;
}

// Turn untrusted request input into the matches worth remembering
export function buildAliasEntries(input: unknown): AliasEntry[] {
    if (!Array.isArray(input)) return [];

    const entries = new Map<string, AliasEntry>();
    const conflicts = new Set<string>();

    for (const item of input) {
        const pokerNowName = cleanName(item?.pokerNowName);
        const playerName = cleanName(item?.playerName);
        if (!pokerNowName || !playerName) continue;

        const aliasKey = pokerNowKey(pokerNowName);
        const existing = entries.get(aliasKey);
        if (!existing) {
            entries.set(aliasKey, { aliasKey, pokerNowName, playerName: normalizePlayerName(playerName) });
        } else if (playerKey(existing.playerName) !== playerKey(playerName)) {
            conflicts.add(aliasKey);
        }
    }

    return Array.from(entries.values()).filter(entry => !conflicts.has(entry.aliasKey));
}

// Save matches for a group, newest wins. Never throws: the game is already saved.
export async function saveAliases(groupId: unknown, input: unknown): Promise<boolean> {
    try {
        const entries = buildAliasEntries(input);
        if (entries.length === 0) return true;

        const groupObjectId = new mongoose.Types.ObjectId(String(groupId));
        await PlayerAlias.bulkWrite(entries.map(({ aliasKey, pokerNowName, playerName }) => ({
            updateOne: {
                filter: { groupId: groupObjectId, aliasKey },
                update: { $set: { pokerNowName, playerName } },
                upsert: true
            }
        })));
        return true;
    } catch (error) {
        console.error('Error saving player aliases:', error);
        return false;
    }
}
