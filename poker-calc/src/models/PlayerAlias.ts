import mongoose from "mongoose";

// Remembers which player a PokerNow name belongs to, per group
const PlayerAliasSchema = new mongoose.Schema(
    {
        groupId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Group",
            required: true
        },
        aliasKey: {
            type: String,
            required: true
        },
        pokerNowName: {
            type: String,
            required: true,
            trim: true
        },
        playerName: {
            type: String,
            required: true,
            trim: true
        },
    },
    {
        timestamps: true,
    }
);

// One match per PokerNow name per group
PlayerAliasSchema.index({ groupId: 1, aliasKey: 1 }, { unique: true });

export default mongoose.models.PlayerAlias || mongoose.model("PlayerAlias", PlayerAliasSchema);
