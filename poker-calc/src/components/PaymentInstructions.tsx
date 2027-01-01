// src/components/PaymentInstructions.tsx
import React from 'react';
import { groupByReceiver } from '@/lib/transfers';
import { Transfer } from '@/types/player';

interface PaymentInstructionsProps {
    transfers: Transfer[];
    gameNumber?: number | null;
}

const formatCurrency = (amount: number) => `$${amount.toFixed(2)}`;

// People screenshot this box, so the game number and request totals are inside it
export default function PaymentInstructions({ transfers, gameNumber }: PaymentInstructionsProps) {
    if (transfers.length === 0) return null;

    return (
        <div className="p-3 sm:p-4 bg-custom-surface rounded-lg border border-custom">
            <div className="flex items-baseline justify-between gap-3 mb-2 sm:mb-3">
                <h4 className="text-base sm:text-lg font-semibold text-custom-primary">Payment Instructions</h4>
                {gameNumber != null && (
                    <span className="shrink-0 text-base sm:text-lg font-semibold text-custom-primary">Game #{gameNumber}</span>
                )}
            </div>
            <div className="space-y-2.5 sm:space-y-4">
                {groupByReceiver(transfers).map((group) => (
                    <div key={group.to} className="space-y-1 sm:space-y-2">
                        {group.transfers.map((transfer, index) => (
                            <div key={index} className="flex items-center justify-between gap-3 bg-custom-background px-3 py-1.5 sm:py-3 rounded border border-custom">
                                <span className="min-w-0 break-words text-custom-primary">
                                    <span className="font-semibold text-red-400">{transfer.from}</span>
                                    {' pays '}
                                    <span className="font-semibold text-green-400">{transfer.to}</span>
                                </span>
                                <span className="font-bold text-custom-primary sm:text-lg">
                                    {formatCurrency(transfer.amount)}
                                </span>
                            </div>
                        ))}
                        {/* With one payer, the payment is already the total */}
                        {group.transfers.length > 1 && (
                            <div className="flex items-center justify-between gap-3 px-3 text-sm text-custom-secondary">
                                <span>{group.to} requests in total</span>
                                <span className="font-semibold text-custom-primary">{formatCurrency(group.total)}</span>
                            </div>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
}
