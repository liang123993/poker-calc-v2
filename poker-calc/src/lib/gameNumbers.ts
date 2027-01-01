import Game from "@/models/Game";

interface NumberedGame {
    _id: unknown;
    gameNumber?: number | null;
    createdAt: Date;
}

/**
 * Number for every game in one group. Saved numbers never change. Games without one, such as
 * those saved before numbering, follow on from the highest number, oldest first.
 */
export function numberGames(games: NumberedGame[]): { numbers: Map<string, number>; next: number } {
    const numbers = new Map<string, number>();
    let next = 1;
    for (const game of games) {
        if (typeof game.gameNumber !== 'number') continue;
        numbers.set(String(game._id), game.gameNumber);
        next = Math.max(next, game.gameNumber + 1);
    }

    games
        .filter((game) => typeof game.gameNumber !== 'number')
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || String(a._id).localeCompare(String(b._id)))
        .forEach((game) => numbers.set(String(game._id), next++));

    return { numbers, next };
}

/** The group's numbers as they stand, without saving anything. */
export async function getGameNumbers(groupId: unknown) {
    const games = await Game.find({ groupId }).select('gameNumber createdAt').lean<NumberedGame[]>();
    return { ...numberGames(games), games };
}

/** Saves a number on every game in the group that has none. Never throws: the game is already saved. */
export async function saveGameNumbers(groupId: unknown): Promise<Map<string, number> | null> {
    const attempts = 5;
    for (let attempt = 1; attempt <= attempts; attempt++) {
        try {
            const { games, numbers } = await getGameNumbers(groupId);
            const missing = games.filter((game) => typeof game.gameNumber !== 'number');
            if (missing.length === 0) return numbers;

            await Game.bulkWrite(missing.map((game) => ({
                updateOne: {
                    filter: { _id: game._id, gameNumber: null }, // also matches a missing field
                    update: { $set: { gameNumber: numbers.get(String(game._id)) } },
                    timestamps: false
                }
            })) as Parameters<typeof Game.bulkWrite>[0]);
            // Read back, in case another save numbered some of them first
        } catch (error) {
            // The unique index refuses a number that another save has just taken
            const taken = (error as { code?: number })?.code === 11000;
            if (!taken || attempt === attempts) {
                console.error('Error saving game numbers:', error);
                return null;
            }
        }
    }
    return null;
}
