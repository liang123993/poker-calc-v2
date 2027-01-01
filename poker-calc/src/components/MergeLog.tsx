// src/components/MergeLog.tsx
import React, { useId } from 'react';
import { ImportRow } from '@/lib/pokernow/types';
import { accountName, netSummary } from './ImportRowFields';

interface MergeLogProps {
    entries: ImportRow[][]; // from listEntries; entries with a single account are left out
    onUnmerge?: (playerName: string) => void;
}

// Which PokerNow accounts became which player, so that a wrong merge can be found afterwards
export default function MergeLog({ entries, onUnmerge }: MergeLogProps) {
    const titleId = useId();
    const merged = entries.filter((entry) => entry.length > 1);
    if (merged.length === 0) return null;

    return (
        <section aria-labelledby={titleId} className="bg-custom-surface-alt border border-custom rounded-lg px-3 py-2 text-sm sm:max-w-md">
            <h4 id={titleId} className="font-medium text-custom-primary">Merge log</h4>
            <ul>
                {merged.map((entry) => (
                    <li key={entry[0].id} className="border-t border-custom mt-2 pt-2 flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                            <p className="break-words text-custom-primary font-medium">{entry[0].playerName.trim()}</p>
                            <ul className="text-xs text-custom-secondary">
                                {entry.map((row) => (
                                    <li key={row.id} className="flex flex-wrap justify-between gap-x-3 py-0.5">
                                        <span className="min-w-0 break-words">{accountName(row)}</span>
                                        <span>{netSummary([row])}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                        {onUnmerge && (
                            <button
                                type="button"
                                onClick={() => onUnmerge(entry[0].playerName)}
                                aria-label={`Unmerge ${entry[0].playerName.trim()}`}
                                className="shrink-0 text-custom-primary underline py-1 cursor-pointer"
                            >
                                Unmerge
                            </button>
                        )}
                    </li>
                ))}
            </ul>
        </section>
    );
}
