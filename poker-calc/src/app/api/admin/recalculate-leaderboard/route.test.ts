import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { dbConnect } from "@/lib/mongoose";
import Leaderboard from "@/models/Leaderboard";
import { POST } from "./route";

vi.mock("@/lib/mongoose", () => ({ dbConnect: vi.fn() }));
vi.mock("@/models/Leaderboard", () => ({
    default: {
        deleteMany: vi.fn(),
        distinct: async () => [],
        find: () => ({ sort: () => ({ limit: async () => [] }) }),
    },
}));
vi.mock("@/models/Player", () => ({ default: { find: () => ({ populate: async () => [] }) } }));

afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
});

function request(password?: string) {
    return POST(new NextRequest("http://localhost/api/admin/recalculate-leaderboard", {
        method: "POST",
        body: JSON.stringify({ password }),
    }));
}

it("fails closed when the server has no password configured", async () => {
    vi.stubEnv("ADMIN_PASSWORD", undefined);
    expect((await request()).status).toBe(500);
    expect(dbConnect).not.toHaveBeenCalled();
});

it("rejects incorrect passwords before opening a database connection", async () => {
    vi.stubEnv("ADMIN_PASSWORD", "test-only");
    expect((await request("wrong")).status).toBe(401);
    expect(dbConnect).not.toHaveBeenCalled();
});

it("allows the configured password", async () => {
    vi.stubEnv("ADMIN_PASSWORD", "test-only");
    expect((await request("test-only")).status).toBe(200);
    expect(Leaderboard.deleteMany).toHaveBeenCalledOnce();
});
