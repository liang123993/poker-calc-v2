import { describe, expect, it } from "vitest";
import { escapeRegex, normalizePlayerName } from "./playerNames";

describe("normalizePlayerName", () => {
    it("trims and proper-cases each word", () => {
        expect(normalizePlayerName("  rIVER kING ")).toBe("River King");
    });
});

describe("escapeRegex", () => {
    it.each(["sam(2)", "a+b", "a.b*c?", "[x]{1}^$|\\"])("matches %s literally", name => {
        expect(new RegExp(`^${escapeRegex(name)}$`, "i").test(name.toUpperCase())).toBe(true);
    });

    it("does not let symbols match other names", () => {
        expect(new RegExp(`^${escapeRegex("a+b")}$`).test("aab")).toBe(false);
        expect(new RegExp(`^${escapeRegex("s.m")}$`).test("sam")).toBe(false);
    });
});
