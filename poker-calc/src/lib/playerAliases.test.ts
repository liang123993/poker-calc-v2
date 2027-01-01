import { beforeEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";
import PlayerAlias from "@/models/PlayerAlias";
import { buildAliasEntries, saveAliases } from "./playerAliases";

// No database in unit tests: only the model call is replaced
vi.mock("@/models/PlayerAlias", () => ({ default: { bulkWrite: vi.fn() } }));

const bulkWrite = vi.mocked(PlayerAlias.bulkWrite);
const alias = (pokerNowName: unknown, playerName: unknown) => ({ pokerNowName, playerName });

describe("buildAliasEntries", () => {
    it("builds entries with a match key and a normalised player name", () => {
        expect(buildAliasEntries([alias("  riverking ", " alex SMITH ")])).toEqual([
            { aliasKey: expect.any(String), pokerNowName: "riverking", playerName: "Alex Smith" }
        ]);
    });

    it("returns nothing for input that is not a list", () => {
        for (const input of [undefined, null, "sam", 5, {}, alias("sam", "Sam")]) {
            expect(buildAliasEntries(input)).toEqual([]);
        }
    });

    it("ignores malformed, blank and over-long values", () => {
        const long = "x".repeat(101);
        expect(buildAliasEntries([
            null,
            "sam",
            {},
            alias({ $ne: null }, "Sam"),
            alias("sam", { $gt: "" }),
            alias(["sam"], "Sam"),
            alias("   ", "Sam"),
            alias("sam", "  "),
            alias(long, "Sam"),
            alias("sam", long)
        ])).toEqual([]);
    });

    it("accepts values of exactly 100 characters", () => {
        const max = "x".repeat(100);
        expect(buildAliasEntries([alias(max, max)])).toHaveLength(1);
    });

    it("removes repeats of the same alias and player", () => {
        expect(buildAliasEntries([alias("sammy", "sam"), alias(" SAMMY ", "Sam ")])).toHaveLength(1);
    });

    it("drops an alias given to different players and keeps the rest", () => {
        const entries = buildAliasEntries([
            alias("Bill", "Sam"),
            alias("bi11", "Alex"),
            alias("bill", "Sam"),
            alias("jo", "Jo")
        ]);
        expect(entries.map(entry => entry.pokerNowName)).toEqual(["jo"]);
    });
});

describe("saveAliases", () => {
    const groupId = "0123456789abcdef01234567";

    beforeEach(() => {
        bulkWrite.mockReset();
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    it("upserts one plain-string match per alias within the group", async () => {
        expect(await saveAliases(groupId, [alias("sammy", "sam")])).toBe(true);

        const [operation] = bulkWrite.mock.calls[0][0] as any[];
        const { filter, update, upsert } = operation.updateOne;
        expect(filter.groupId).toBeInstanceOf(Types.ObjectId);
        expect(String(filter.groupId)).toBe(groupId);
        expect(typeof filter.aliasKey).toBe("string");
        expect(update).toEqual({ $set: { pokerNowName: "sammy", playerName: "Sam" } });
        expect(upsert).toBe(true);
    });

    it("succeeds without writing when there is nothing to remember", async () => {
        expect(await saveAliases(groupId, undefined)).toBe(true);
        expect(await saveAliases(groupId, [])).toBe(true);
        expect(bulkWrite).not.toHaveBeenCalled();
    });

    it("reports failure instead of throwing", async () => {
        bulkWrite.mockRejectedValue(new Error("down"));
        expect(await saveAliases(groupId, [alias("sammy", "Sam")])).toBe(false);
        expect(await saveAliases("not-an-id", [alias("sammy", "Sam")])).toBe(false);
    });
});
