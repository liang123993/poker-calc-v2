// src/components/CompactResults.tsx
import React from 'react';
import { Player } from '@/types/player';

const formatCurrency = (amount: number) => `$${Math.abs(amount).toFixed(2)}`;

// Phones only: one line per player, best result first, so a full table of players fits on a screen
export default function CompactResults({ players }: { players: Player[] }) {
    return (
        <table className="sm:hidden w-full mb-4 text-sm">
            <thead className="text-xs text-custom-secondary">
                <tr>
                    <th className="pb-1 text-left font-medium">Player</th>
                    <th className="pb-1 pl-1.5 text-right font-medium whitespace-nowrap">Buy-in</th>
                    <th className="pb-1 pl-1.5 text-right font-medium whitespace-nowrap">Cash-out</th>
                    <th className="pb-1 pl-1.5 text-right font-medium whitespace-nowrap">Net</th>
                </tr>
            </thead>
            <tbody>
                {[...players]
                    .sort((a, b) => b.net - a.net)
                    .map((player, index) => (
                        <tr key={player.id} className="border-t border-custom">
                            <td className="py-1.5 text-custom-primary font-medium break-words [overflow-wrap:anywhere]">
                                <span className="text-custom-secondary mr-1">{index + 1}</span>
                                {player.name}
                            </td>
                            <td className="py-1.5 pl-1.5 text-right text-xs text-custom-primary">{formatCurrency(player.buyIn)}</td>
                            <td className="py-1.5 pl-1.5 text-right text-xs text-custom-primary">{formatCurrency(player.cashOut)}</td>
                            <td className={`py-1.5 pl-1.5 text-right font-semibold whitespace-nowrap ${
                                player.net > 0 ? 'text-green-400' :
                                player.net < 0 ? 'text-red-400' :
                                'text-gray-400'
                            }`}>
                                {player.net >= 0 ? '+' : '-'}{formatCurrency(player.net)}
                            </td>
                        </tr>
                    ))}
            </tbody>
        </table>
    );
}
