import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "./route";

const { findGames, findPlayers } = vi.hoisted(() => ({ findGames: vi.fn(), findPlayers: vi.fn() }));
vi.mock("@/lib/mongoose", () => ({ dbConnect: vi.fn() }));
vi.mock("@/lib/gameNumbers", () => ({
    getGameNumbers: async () => ({ numbers: new Map([["game1", 1], ["game2", 2]]), next: 3 }),
}));
vi.mock("@/models/Game", () => ({ default: { find: findGames, countDocuments: async () => 2 } }));
vi.mock("@/models/Player", () => ({ default: { find: findPlayers } }));

const player = { _id: "p1", gameId: "game1", name: "Bo", rank: 1, buyIn: 10, cashOut: 20, net: 10 };
const games = ["game2", "game1"].map(_id => ({ _id, toObject: () => ({ _id }) }));
const request = (query: string) => GET(new NextRequest(`http://localhost/api/games?${query}`));

beforeEach(() => {
    vi.clearAllMocks();
    findGames.mockReturnValue({ sort: () => ({ skip: () => ({ limit: async () => games }) }) });
    findPlayers.mockReturnValue({ select: () => ({ sort: () => ({ lean: async () => [player] }) }) });
});

it("fetches players for just the returned games in one query, including empty rosters", async () => {
    const result = await (await request("groupId=group&includePlayers=true")).json();
    expect(findPlayers).toHaveBeenCalledExactlyOnceWith({ gameId: { $in: ["game2", "game1"] } });
    expect(result.games).toEqual([
        { _id: "game2", gameNumber: 2, players: [] },
        { _id: "game1", gameNumber: 1, players: [{ id: "p1", name: "Bo", rank: 1, buyIn: 10, cashOut: 20, net: 10 }] },
    ]);
});

it("keeps the payout page's next-number lookup free of player data", async () => {
    const result = await (await request("groupId=group&limit=1")).json();
    expect(result.nextGameNumber).toBe(3);
    expect(result.games[0]).not.toHaveProperty("players");
    expect(findPlayers).not.toHaveBeenCalled();
});

it.each(["includePlayers=true", "groupId=g&includePlayers=true&limit=0", "groupId=g&includePlayers=true&limit=1001"])(
    "requires a group and a bounded page for player data (%s)", async query => {
        expect((await request(query)).status).toBe(400);
        expect(findPlayers).not.toHaveBeenCalled();
    }
);
