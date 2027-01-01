// src/app/api/games/route.ts
import { NextRequest, NextResponse } from "next/server";
import { dbConnect } from "@/lib/mongoose";
import Game from "@/models/Game";
import Player from "@/models/Player";
import Leaderboard from "@/models/Leaderboard";
import { escapeRegex, normalizePlayerName } from "@/lib/playerNames";
import { saveAliases } from "@/lib/playerAliases";
import { getGameNumbers, saveGameNumbers } from "@/lib/gameNumbers";
import type { Player as HistoryPlayer } from "@/types/player";

// Reads query params, so it can never be prerendered
export const dynamic = 'force-dynamic';

// History searches player names and opens details locally. Fetch only the fields it uses.
async function playersByGame(gameIds: string[]) {
    const grouped = new Map<string, HistoryPlayer[]>();
    if (!gameIds.length) return grouped;

    const players = await Player.find({ gameId: { $in: gameIds } })
        .select("gameId name buyIn cashOut net rank")
        .sort({ gameId: 1, rank: 1 })
        .lean();
    for (const player of players) {
        const gameId = String(player.gameId);
        const rows = grouped.get(gameId) ?? [];
        const { _id, name, buyIn, cashOut, net, rank } = player;
        rows.push({ id: String(_id), name, buyIn, cashOut, net, rank });
        grouped.set(gameId, rows);
    }
    return grouped;
}

// GET, fetch all games (with optional group filtering)
export async function GET(req: NextRequest) {
    try {
        const url = new URL(req.url)
        const page = parseInt(url.searchParams.get('page') || '1'); // which page of results
        const limit = parseInt(url.searchParams.get('limit') || '10'); // how many games per page
        const search = url.searchParams.get('search') || ''; // search item
        const groupId = url.searchParams.get('groupId'); // filter by group
        const includePlayers = url.searchParams.get('includePlayers') === 'true';
        if (includePlayers && (!groupId || !Number.isInteger(limit) || limit < 1 || limit > 1000)) {
            return NextResponse.json({ error: "Select a group and request 1 to 1000 games" }, { status: 400 });
        }

        await dbConnect();
        const skip = (page - 1) * limit;
        
        // Build search query
        let searchQuery: any = {};
        
        // Add group filter if provided
        if (groupId) {
            searchQuery.groupId = groupId;
        }
        
        // Add text search if provided
        if (search) {
            searchQuery.title = { $regex: search, $options: 'i' };
        }

        const games = await Game.find(searchQuery) // finds game
            .sort({ createdAt: -1}) // most recent first
            .skip(skip)
            .limit(limit)

        const [total, numbering, players] = await Promise.all([
            Game.countDocuments(searchQuery),
            groupId ? getGameNumbers(groupId) : null,
            includePlayers ? playersByGame(games.map(game => String(game._id))) : null,
        ]);

        return NextResponse.json({
            games: games.map(game => ({
                ...game.toObject(),
                ...(players && { players: players.get(String(game._id)) ?? [] }),
                gameNumber: numbering?.numbers.get(String(game._id)) ?? game.gameNumber
            })),
            nextGameNumber: numbering?.next,
            pagination: {
                page,
                limit,
                total,
                pages: Math.ceil(total / limit)
            }
        });
    } catch (error) {
        console.error('Error fetching games:', error);
        return NextResponse.json({ error: "Failed to fetch games" }, { status: 500 });
    }
}

// POST, create new game and update leaderboard
export async function POST(req: NextRequest) {
    try {
        await dbConnect();
        
        const body = await req.json();
        const { title, groupId, players, transfers, aliases } = body;
        
        if (!title || !groupId || !players || !Array.isArray(players) || players.length < 2) {
            return NextResponse.json({ 
                error: "Missing required fields or invalid data" 
            }, { status: 400 });
        }

        // Verify group exists
        const Group = (await import("@/models/Group")).default;
        const group = await Group.findById(groupId);
        if (!group) {
            return NextResponse.json({ 
                error: "Invalid group ID" 
            }, { status: 400 });
        }

        // Normalize player names to prevent case-sensitive duplicates
        const normalizedPlayers = players.map(player => ({
            ...player,
            name: normalizePlayerName(player.name)
        }));

        // Validate that game is balanced
        const totalNet = normalizedPlayers.reduce((sum: number, player: any) => sum + player.net, 0);
        if (Math.abs(totalNet) > 0.01) {
            return NextResponse.json({ 
                error: "Game is not balanced" 
            }, { status: 400 });
        }

        // Calculate game totals
        const totalAmount = normalizedPlayers.reduce((sum: number, player: any) => sum + player.buyIn, 0);
        const playerCount = normalizedPlayers.length;
        
        // Create the game
        const newGame = await Game.create({
            title,
            groupId,
            totalAmount,
            playerCount,
            isBalanced: true,
            transfers: transfers || []
        });

        // Sort players by net profit (highest first) and add rank
        const rankedPlayers = normalizedPlayers
            .sort((a: any, b: any) => b.net - a.net)
            .map((player: any, index: number) => ({
                name: player.name,
                buyIn: player.buyIn,
                cashOut: player.cashOut,
                net: player.net,
                gameId: newGame._id,
                groupId: groupId,
                rank: index + 1
            }));

        // Create player entries
        await Player.insertMany(rankedPlayers);
        
        // Update leaderboard for each player in this group
        await updateLeaderboard(rankedPlayers, groupId);
        
        // Update group stats
        await updateGroupStats(groupId);
        
        // Remember PokerNow names last, so a failure here never loses the game
        const aliasesSaved = await saveAliases(newGame.groupId, aliases);
        
        const gameNumbers = await saveGameNumbers(newGame.groupId);
        
        return NextResponse.json({
            success: true,
            game: {
                ...newGame.toObject(),
                gameNumber: gameNumbers?.get(String(newGame._id))
            },
            message: "Game saved successfully",
            aliasesSaved
        });
        
    } catch (error) {
        console.error('Error creating game:', error);
        return NextResponse.json({ error: "Failed to create game" }, { status: 500 });
    }
}

// Helper function to update group statistics
async function updateGroupStats(groupId: string) {
    try {
        const Group = (await import("@/models/Group")).default;
        const mongoose = await import("mongoose");
        
        // Get game count and last game date for this group
        const gameStats = await Game.aggregate([
            { $match: { groupId: new mongoose.default.Types.ObjectId(groupId) } },
            {
                $group: {
                    _id: null,
                    totalGames: { $sum: 1 },
                    lastGameDate: { $max: "$createdAt" }
                }
            }
        ]);

        // Get unique player count for this group
        const playerStats = await Player.aggregate([
            { $match: { groupId: new mongoose.default.Types.ObjectId(groupId) } },
            {
                $group: {
                    _id: "$name"
                }
            },
            {
                $group: {
                    _id: null,
                    totalPlayers: { $sum: 1 }
                }
            }
        ]);

        const stats = {
            totalGames: gameStats[0]?.totalGames || 0,
            totalPlayers: playerStats[0]?.totalPlayers || 0,
            lastGameDate: gameStats[0]?.lastGameDate || null
        };

        await Group.findByIdAndUpdate(groupId, { stats });
    } catch (error) {
        console.error('Error updating group stats:', error);
    }
}

// Helper function to update leaderboard (with group awareness)
async function updateLeaderboard(players: any[], groupId: string) {
    const mongoose = await import("mongoose");
    
    for (const player of players) {
        try {
            // CRITICAL: Use case-insensitive lookup BUT only within this specific group
            let leaderboardEntry = await Leaderboard.findOne({ 
                playerName: { $regex: new RegExp(`^${escapeRegex(player.name)}$`, 'i') },
                groupId: new mongoose.default.Types.ObjectId(groupId) // Ensure this is an ObjectId
            });
            
            if (!leaderboardEntry) {
                // New player in this group - create entry with normalized name
                console.log(`Creating new leaderboard entry for ${player.name} in group ${groupId}`);
                leaderboardEntry = await Leaderboard.create({
                    playerName: player.name, // Already normalized
                    groupId: new mongoose.default.Types.ObjectId(groupId),
                    totalProfit: player.net,
                    gamesPlayed: 1,
                    currentRank: 999999, // Will be updated later
                    previousRank: null,
                    rankChange: 'new'
                });
            } else {
                // Existing player in this group - update stats and normalize the name if needed
                console.log(`Updating existing leaderboard entry for ${player.name} in group ${groupId}`);
                if (leaderboardEntry.playerName !== player.name) {
                    leaderboardEntry.playerName = player.name; // Update to normalized version
                }
                leaderboardEntry.totalProfit += player.net;
                leaderboardEntry.gamesPlayed += 1;
                await leaderboardEntry.save();
            }
        } catch (error) {
            console.error(`Error updating leaderboard for ${player.name} in group ${groupId}:`, error);
        }
    }
    
    // Recalculate ranks for all players in this specific group only
    await updateAllRanks(groupId);
}

// Helper function to recalculate all ranks within a group
async function updateAllRanks(groupId: string) {
    try {
        const mongoose = await import("mongoose");
        
        // Get all players in this specific group sorted by total profit (highest first)
        const allPlayers = await Leaderboard.find({ 
            groupId: new mongoose.default.Types.ObjectId(groupId) 
        }).sort({ totalProfit: -1 });
        
        console.log(`Updating ranks for ${allPlayers.length} players in group ${groupId}`);
        
        // Update ranks and track changes
        for (let i = 0; i < allPlayers.length; i++) {
            const player = allPlayers[i];
            const newRank = i + 1;
            const oldRank = player.currentRank;
            
            // Determine rank change
            let rankChange = 'same';
            if (player.previousRank === null) {
                rankChange = 'new';
            } else if (newRank < oldRank) {
                rankChange = 'up';
            } else if (newRank > oldRank) {
                rankChange = 'down';
            }
            
            // Update player record
            player.previousRank = oldRank;
            player.currentRank = newRank;
            player.rankChange = rankChange;
            
            await player.save();
        }
    } catch (error) {
        console.error('Error updating ranks for group:', groupId, error);
    }
}
