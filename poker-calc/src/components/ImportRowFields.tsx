// src/components/ImportRowFields.tsx
// Inputs and labels used by each account in the screenshot import window
import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { playerKey, playerStatus } from '@/lib/pokernow/names';
import { accountIssue } from '@/lib/pokernow/combine';
import { AmountField as AmountKey, ImportRow } from '@/lib/pokernow/types';

const inputClass =
    'w-full bg-custom-surface-alt border rounded py-1.5 text-base sm:text-sm text-custom-primary placeholder-custom-secondary focus:outline-none focus:border-custom-primary';

export const formatCents = (cents: number) => (cents / 100).toFixed(2);

export const formatSignedCents = (cents: number) => `${cents > 0 ? '+' : ''}${formatCents(cents)}`;

export const accountName = (row: ImportRow) => row.name || 'Name not visible';

export function sumCents(rows: ImportRow[], field: AmountKey): number | null {
    return rows.reduce<number | null>((sum, row) => {
        const cents = row[field];
        return sum === null || cents === null ? null : sum + cents;
    }, 0);
}

export function netSummary(rows: ImportRow[]) {
    const inCents = sumCents(rows, 'inCents');
    const netCents = sumCents(rows, 'netCents');
    return `In ${inCents === null ? '?' : formatCents(inCents)} · Net ${netCents === null ? '?' : formatSignedCents(netCents)}`;
}

interface AmountFieldProps {
    label: string;
    value: number | null;
    onChange: (cents: number | null) => void;
    signed?: boolean;
    required?: boolean;
    skipTab?: boolean;
}

export function AmountField({ label, value, onChange, signed = false, required = false, skipTab = false }: AmountFieldProps) {
    // What is being typed, kept as text so that "12." is not rewritten
    const [draft, setDraft] = useState<string | null>(null);

    const handleChange = (text: string) => {
        const cleaned = text.replace(/[\s,$+]/g, '').replace('\u2212', '-');
        if (!(signed ? /^-?\d*\.?\d{0,2}$/ : /^\d*\.?\d{0,2}$/).test(cleaned)) return;
        setDraft(cleaned);
        onChange(/\d/.test(cleaned) ? Math.round(parseFloat(cleaned) * 100) : null);
    };

    return (
        <input
            type="text"
            // Phone number pads have no minus key
            inputMode={signed ? 'text' : 'decimal'}
            autoComplete="off"
            tabIndex={skipTab ? -1 : undefined}
            aria-label={label}
            aria-invalid={required && value === null}
            value={draft ?? (value === null ? '' : formatCents(value))}
            onChange={(e) => handleChange(e.target.value)}
            onBlur={() => setDraft(null)}
            placeholder="?"
            className={`${inputClass} px-1.5 md:text-center ${
                required && value === null ? 'border-red-400' : 'border-custom'
            }`}
        />
    );
}

interface PlayerFieldProps {
    label: string;
    value: string;
    knownNames: string[];
    onChange: (name: string) => void;
}

export function PlayerField({ label, value, knownNames, onChange }: PlayerFieldProps) {
    const listId = useId();
    const listRef = useRef<HTMLUListElement>(null);
    const [open, setOpen] = useState(false);
    // Only filter once the user types, so a prefilled name does not hide the others
    const [typed, setTyped] = useState(false);
    const [active, setActive] = useState(-1);

    const options = typed
        ? knownNames.filter((name) => playerKey(name).includes(playerKey(value)))
        : knownNames;
    const showList = open && options.length > 0;

    useEffect(() => {
        if (showList) listRef.current?.scrollIntoView({ block: 'nearest' });
    }, [showList]);

    useEffect(() => {
        if (active >= 0) listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
    }, [active]);

    const openList = () => {
        setOpen(true);
        setTyped(false);
        setActive(-1);
    };

    const choose = (name: string) => {
        onChange(name);
        setOpen(false);
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!showList) {
                openList();
                return;
            }
            const step = e.key === 'ArrowDown' ? 1 : -1;
            setActive((current) => Math.max(0, Math.min(options.length - 1, current + step)));
        } else if (e.key === 'Enter' && showList && options[active] !== undefined) {
            e.preventDefault();
            choose(options[active]);
        } else if (e.key === 'Escape') {
            setOpen(false);
        }
    };

    return (
        <div className="relative">
            <input
                type="text"
                role="combobox"
                aria-label={label}
                aria-expanded={showList}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
                aria-invalid={!value.trim()}
                autoComplete="off"
                value={value}
                onChange={(e) => {
                    onChange(e.target.value);
                    setOpen(true);
                    setTyped(true);
                    setActive(-1);
                }}
                onFocus={(e) => {
                    e.target.select();
                    openList();
                }}
                onClick={() => {
                    if (!open) openList();
                }}
                onBlur={() => setOpen(false)}
                onKeyDown={handleKeyDown}
                placeholder="Player name"
                className={`${inputClass} pl-3 pr-8 ${value.trim() ? 'border-custom' : 'border-red-400'}`}
            />
            <ChevronDown
                size={16}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-custom-secondary pointer-events-none"
            />
            {showList && (
                <ul
                    ref={listRef}
                    id={listId}
                    role="listbox"
                    tabIndex={-1} // browsers can otherwise stop here on Tab when the list scrolls
                    aria-label="Past players"
                    // Keep focus in the input so that a tap selects before the list closes
                    onMouseDown={(e) => e.preventDefault()}
                    className="absolute z-20 left-0 right-0 top-full mt-1 bg-custom-surface-alt border border-custom rounded-md shadow-lg max-h-40 overflow-y-auto"
                >
                    {options.map((name, index) => (
                        <li
                            key={name}
                            id={`${listId}-${index}`}
                            role="option"
                            aria-selected={playerKey(name) === playerKey(value)}
                            onClick={() => choose(name)}
                            className={`px-3 py-2 text-sm text-custom-primary break-words hover:bg-custom-border cursor-pointer ${
                                index === active || playerKey(name) === playerKey(value) ? 'bg-custom-surface' : ''
                            }`}
                        >
                            {name}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

export function PlayerTag({ name, knownNames }: { name: string; knownNames: string[] }) {
    const status = playerStatus(name, knownNames);
    if (status === 'empty') {
        return <span className="text-xs text-red-400">Choose a player</span>;
    }
    return (
        <span
            className={`inline-block whitespace-nowrap rounded border px-1.5 py-0.5 text-xs ${
                status === 'existing' ? 'border-green-400/40 text-green-400' : 'border-yellow-400/40 text-yellow-200'
            }`}
        >
            {status === 'existing' ? 'Existing player' : 'New player'}
        </span>
    );
}

export function RowIssue({ row }: { row: ImportRow }) {
    const missing = [
        row.inCents === null && 'In',
        row.outCents === null && 'Out',
        row.stackCents === null && 'Stack',
    ].filter(Boolean);
    if (missing.length > 0) {
        return <p className="text-xs text-red-400">Enter the missing amounts: {missing.join(', ')}</p>;
    }
    const issue = accountIssue(row);
    if (!issue) return null;
    return (
        <p className="text-xs text-yellow-200">
            {issue === 'mismatch'
                ? 'Out + Stack - In does not equal Net. Check the amounts.'
                : 'Net is missing. Check the amounts.'}
        </p>
    );
}
