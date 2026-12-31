// src/app/api/players/aliases/route.ts
import { NextRequest, NextResponse } from "next/server";
import { dbConnect } from "@/lib/mongoose";
import PlayerAlias from "@/models/PlayerAlias";

// Reads query params, so it can never be prerendered
export const dynamic = 'force-dynamic';

// GET /api/players/aliases?groupId= → remembered PokerNow names for a group
export async function GET(req: NextRequest) {
    try {
        const url = new URL(req.url);
        const groupId = url.searchParams.get('groupId');

        if (!groupId || !/^[a-f\d]{24}$/i.test(groupId)) {
            return NextResponse.json({ error: "A valid group ID is required" }, { status: 400 });
        }

        await dbConnect();

        const aliases = await PlayerAlias.find({ groupId })
            .select('pokerNowName playerName -_id')
            .lean();

        return NextResponse.json({ aliases });

    } catch (error) {
        console.error('Error fetching player aliases:', error);
        return NextResponse.json({
            error: "Failed to fetch player aliases",
            details: error instanceof Error ? error.message : 'Unknown error'
        }, { status: 500 });
    }
}
