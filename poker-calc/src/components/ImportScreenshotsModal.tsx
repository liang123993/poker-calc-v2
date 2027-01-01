// src/components/ImportScreenshotsModal.tsx
import React, { Fragment, useCallback, useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { accountIssue, compareTotal } from '@/lib/pokernow/combine';
import { playerKey } from '@/lib/pokernow/names';
import { parseLedgerText } from '@/lib/pokernow/parseLedger';
import { createScreenshotReader, ScreenshotReader } from '@/lib/pokernow/readScreenshot';
import { addShots, editRow, emptyReview, Names, removeRow, restoreRemoved, Review } from '@/lib/pokernow/review';
import { canFill, listEntries, mergeRows, toPayout, unmergeRows } from '@/lib/pokernow/rows';
import { ImportRow, ParsedScreenshot, PayoutImport, TableTotal } from '@/lib/pokernow/types';
import {
    accountName,
    AmountField,
    formatCents,
    formatSignedCents,
    netSummary,
    PlayerField,
    PlayerTag,
    RowIssue,
    sumCents,
} from './ImportRowFields';
import MergeLog from './MergeLog';

interface ImportScreenshotsModalProps {
    mode: 'screenshots' | 'link' | 'edit' | null;
    groupId: string | null;
    initialReview?: Review; // an earlier import to edit again
    onClose: () => void;
    onFill: (players: PayoutImport[], review: Review) => void;
}

const amountFields = [
    { key: 'inCents', label: 'In', required: true },
    { key: 'outCents', label: 'Out', required: true },
    { key: 'stackCents', label: 'Stack', required: true },
    { key: 'netCents', label: 'Net', required: false },
] as const;

async function fetchNames(groupId: string): Promise<Names> {
    const load = async (path: string) => {
        const response = await fetch(`${path}?groupId=${encodeURIComponent(groupId)}`, { cache: 'no-store' });
        if (!response.ok) throw new Error(`Failed to load ${path}`);
        return response.json();
    };
    const [players, aliases] = await Promise.all([load('/api/players/names'), load('/api/players/aliases')]);
    if (!Array.isArray(players.names) || !Array.isArray(aliases.aliases)) throw new Error('Unexpected names response');
    return { known: players.names, remembered: aliases.aliases };
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

function TotalStatus({ rows, total, certain }: { rows: ImportRow[]; total: TableTotal | null; certain: boolean }) {
    const { status, difference } = compareTotal(rows, total);
    if (!total || status === 'missing') {
        return (
            <span className="text-yellow-200">
                Table total not visible. Check that every player is listed once.
            </span>
        );
    }
    // Missing amounts count as 0 in the comparison, so its result cannot be trusted yet
    if (rows.some((row) => accountIssue(row) === 'incomplete')) {
        return <span className="text-yellow-200">Fill in the missing amounts to check the table total.</span>;
    }
    // Players who lost the same amount can hide one missing and one counted twice
    if (status === 'match' && !certain) {
        return (
            <span className="text-yellow-200">
                Matches table total, but it is not certain how the screenshots overlap. Check that every player is
                listed once.
            </span>
        );
    }
    const net = total.outCents + total.stackCents - total.inCents;
    if (status === 'match' && net !== 0) {
        return <span className="text-yellow-200">Ledger net {formatSignedCents(net)}. Check for an unfinished hand or missing chips.</span>;
    }
    if (status === 'match') return <span className="text-green-400">Matches table total&nbsp;✓</span>;

    const parts = difference
        ? [
            { label: 'In', cents: difference.inCents },
            { label: 'Out', cents: difference.outCents },
            { label: 'Stack', cents: difference.stackCents },
        ].filter((part) => part.cents !== 0)
        : [];
    return (
        <span className="text-yellow-200">
            Differs from table total
            {parts.length > 0 && `: ${parts.map((part) => `${part.label} ${formatSignedCents(part.cents)}`).join(', ')}`}.
            {' '}A screenshot may be missing, or an account counted twice.
        </span>
    );
}

export default function ImportScreenshotsModal({ mode, groupId, initialReview, onClose, onFill }: ImportScreenshotsModalProps) {
    // Mounted only while open, so every import starts from its props and closing stops any reading
    if (!mode || !groupId) return null;
    return <ImportWindow key={groupId} mode={mode} groupId={groupId} initialReview={initialReview} onClose={onClose} onFill={onFill} />;
}

function ImportWindow({
    mode,
    groupId,
    initialReview = emptyReview,
    onClose,
    onFill,
}: { groupId: string } & Pick<ImportScreenshotsModalProps, 'mode' | 'initialReview' | 'onClose' | 'onFill'>) {
    const titleId = useId();
    const fileInput = useRef<HTMLInputElement>(null);
    // Replaced on every mount and marked closed on unmount, so late results can be ignored
    const session = useRef<{ closed: boolean; reader: ScreenshotReader | null }>({ closed: false, reader: null });

    const [names, setNames] = useState<Names | null>(null);
    const [namesFailed, setNamesFailed] = useState(false);
    const [review, setReview] = useState<Review>(initialReview);
    const [progress, setProgress] = useState<string | null>(null);
    const [errors, setErrors] = useState<string[]>([]);
    const [tickedIds, setTickedIds] = useState<string[]>([]);
    const [openIds, setOpenIds] = useState<string[]>([]); // accounts whose details were opened
    const [typingId, setTypingId] = useState<string | null>(null); // account whose player is being typed
    const [confirmingCancel, setConfirmingCancel] = useState(false);

    const loadNames = useCallback(async () => {
        const current = session.current;
        setNamesFailed(false);
        try {
            const loaded = await fetchNames(groupId);
            if (!current.closed) setNames(loaded);
        } catch (error) {
            console.error('Error loading player names:', error);
            if (!current.closed) setNamesFailed(true);
        }
    }, [groupId]);

    useEffect(() => {
        const current = { closed: false, reader: null as ScreenshotReader | null };
        session.current = current;
        loadNames();
        return () => {
            current.closed = true;
            current.reader?.close();
        };
    }, [loadNames]);

    const { rows, removed } = review;
    const entries = listEntries(rows, typingId);
    const isTicked = (entry: ImportRow[]) => entry.every((row) => tickedIds.includes(row.id));
    const ticked = entries.filter(isTicked);
    const [link, setLink] = useState('');
    const [wholeUnits, setWholeUnits] = useState(true);
    const linked = mode === 'link' || review.shots[0]?.fromLink;
    const isReading = progress !== null;
    const isEditing = initialReview.shots.length > 0;
    const canMerge = entries.length >= 2;
    const canSubmit = !isReading && canFill(rows);

    const nameChoices: string[] = [];
    for (const row of ticked.flat()) {
        const name = (row.playerName.trim() || row.name || '').trim();
        if (name && !nameChoices.some((choice) => playerKey(choice) === playerKey(name))) nameChoices.push(name);
    }

    const changeRows = (change: (current: ImportRow[]) => ImportRow[]) => {
        setReview((current) => ({ ...current, rows: change(current.rows) }));
    };

    const updateRow = (id: string, values: Parameters<typeof editRow>[2]) => {
        setReview((current) => editRow(current, id, values));
    };

    const handleRemove = (id: string) => {
        setReview((current) => removeRow(current, id));
        setTickedIds((current) => current.filter((tickedId) => tickedId !== id));
    };

    const toggleEntry = (entry: ImportRow[]) => {
        const ids = entry.map((row) => row.id);
        setTickedIds((current) => {
            const others = current.filter((id) => !ids.includes(id));
            return isTicked(entry) ? others : [...others, ...ids];
        });
    };

    // Nothing to lose until a screenshot is being read or something has changed
    const handleCancel = () => {
        if (isReading || review !== initialReview) setConfirmingCancel(true);
        else onClose();
    };

    const mergeTicked = (name: string) => {
        const ids = ticked.flat().map((row) => row.id);
        changeRows((current) => mergeRows(current, ids, name));
        setTickedIds([]);
    };

    const unmerge = (playerName: string) => {
        changeRows((current) => unmergeRows(current, playerName));
        setTickedIds([]);
    };

    const fetchLedger = async () => {
        if (!names || isReading || review.shots.length) return;
        setErrors([]);
        setProgress('Fetching ledger...');
        try {
            const response = await fetch('/api/pokernow', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ link, wholeUnits }),
            });
            const ledger = await response.json();
            if (!response.ok) {
                setErrors([ledger.error]);
                return;
            }
            setReview(addShots(emptyReview, [ledger], names));
        } catch {
            setErrors(['Unable to fetch the ledger. Try again or use screenshots.']);
        } finally {
            setProgress(null);
        }
    };

    const handleFiles = async (files: File[]) => {
        const current = session.current;
        if (!names || isReading || files.length === 0) return;

        setErrors([]);
        setProgress('Preparing text reader...');
        const newShots: ParsedScreenshot[] = [];
        const newErrors: string[] = [];
        try {
            const reader = await createScreenshotReader();
            if (current.closed) {
                await reader.close();
                return;
            }
            current.reader = reader;
            for (let i = 0; i < files.length; i++) {
                setProgress(`Reading screenshot ${i + 1} of ${files.length}...`);
                try {
                    const shot = parseLedgerText(await reader.read(files[i]));
                    if (shot.accounts.length === 0 && !shot.total) {
                        newErrors.push(`${files[i].name}: no PokerNow ledger found.`);
                    } else {
                        newShots.push(shot);
                    }
                } catch (error) {
                    console.error('Error reading screenshot:', error);
                    newErrors.push(`${files[i].name}: this image could not be read.`);
                }
                if (current.closed) return;
            }
        } catch (error) {
            console.error('Error starting text reader:', error);
            newErrors.push('The text reader could not be loaded. Check your connection and try again.');
        } finally {
            // Unmounting has already closed the reader when the window is closed
            if (!current.closed) {
                current.reader?.close();
                current.reader = null;
            }
        }
        if (current.closed) return;

        if (newShots.length > 0) setReview((latest) => addShots(latest, newShots, names));
        setErrors(newErrors);
        setProgress(null);
    };

    const renderAmount = (row: ImportRow, field: (typeof amountFields)[number]) => (
        <AmountField
            label={`${field.label} for ${accountName(row)}`}
            value={row[field.key]}
            onChange={(cents) => updateRow(row.id, { [field.key]: cents })}
            signed={field.key === 'netCents'}
            required={field.required}
            // Tab goes from name to name, stopping only at amounts that need checking
            skipTab={accountIssue(row) === null}
        />
    );

    const renderPlayer = (row: ImportRow) => (
        <div
            data-player-field
            onFocus={() => setTypingId(row.id)}
            onBlur={(e) => {
                // Moving to another player sets it there, so that field is not merged away first
                if (!e.relatedTarget?.closest('[data-player-field]')) setTypingId(null);
            }}
        >
            <PlayerField
                label={`Player for ${accountName(row)}`}
                value={row.playerName}
                knownNames={names?.known ?? []}
                onChange={(playerName) => updateRow(row.id, { playerName })}
            />
        </div>
    );

    // Amounts that need checking are always shown
    const needsCheck = (entry: ImportRow[]) => entry.some((row) => accountIssue(row) !== null);
    const isEntryOpen = (entry: ImportRow[]) => needsCheck(entry) || entry.some((row) => openIds.includes(row.id));

    const renderToggle = (entry: ImportRow[], label: string, text?: string) =>
        needsCheck(entry) ? (
            text && <span className="shrink-0 text-xs text-custom-secondary">{text}</span>
        ) : (
            <button
                type="button"
                onClick={() => {
                    const ids = entry.map((row) => row.id);
                    setOpenIds((current) =>
                        isEntryOpen(entry) ? current.filter((id) => !ids.includes(id)) : [...current, ...ids]
                    );
                }}
                tabIndex={-1}
                aria-expanded={isEntryOpen(entry)}
                aria-label={label}
                className="shrink-0 flex items-center gap-1 -my-1 py-1.5 pl-2 text-xs text-custom-secondary cursor-pointer"
            >
                {text}
                <ChevronDown size={14} className={`transition-transform ${isEntryOpen(entry) ? 'rotate-180' : ''}`} />
            </button>
        );

    const keepOpen = (row: ImportRow) =>
        setOpenIds((current) => (current.includes(row.id) ? current : [...current, row.id]));

    const renderAmounts = (row: ImportRow) => (
        // Stay open while typing, even once the amounts add up
        <div className="grid grid-cols-4 gap-1.5" onFocus={() => keepOpen(row)}>
            {amountFields.map((field) => (
                <div key={field.key} className="min-w-0">
                    <span aria-hidden="true" className="block text-xs text-custom-secondary mb-0.5">
                        {field.label}
                    </span>
                    {renderAmount(row, field)}
                </div>
            ))}
        </div>
    );

    const mergedLabel = (entry: ImportRow[]) => `${entry.length} merged: ${entry.map(accountName).join(', ')}`;

    const renderUnmerge = (entry: ImportRow[]) => (
        <button
            type="button"
            onClick={() => unmerge(entry[0].playerName)}
            tabIndex={-1}
            className="shrink-0 text-custom-primary underline text-xs py-1 cursor-pointer"
        >
            Unmerge
        </button>
    );

    // Phones: amounts are usually right, so they stay folded away unless they need checking
    const renderCard = (entry: ImportRow[]) => {
        const [row] = entry;
        const isMerged = entry.length > 1;
        const title = isMerged ? row.playerName.trim() : accountName(row);
        return (
            <div key={row.id} className="border-b border-custom py-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                    <label className="flex min-w-0 items-center gap-2.5 font-medium">
                        {canMerge && renderTick(entry)}
                        <span className="min-w-0">
                            {isMerged ? <span className="break-words text-custom-primary">{title}</span> : renderAccountName(row)}
                        </span>
                    </label>
                    {renderToggle(entry, `Amounts for ${title}: ${netSummary(entry)}`, netSummary(entry))}
                </div>
                {isMerged ? (
                    <div className="flex items-center justify-between gap-2">
                        <p className="min-w-0 break-words text-xs text-custom-secondary">{mergedLabel(entry)}</p>
                        {renderUnmerge(entry)}
                    </div>
                ) : (
                    <div className="flex items-center gap-2">
                        <div className="flex-1 min-w-0">{renderPlayer(row)}</div>
                        <PlayerTag name={row.playerName} knownNames={names?.known ?? []} />
                        {renderRemove(row)}
                    </div>
                )}
                {isEntryOpen(entry) &&
                    entry.map((account) => (
                        <div key={account.id} className={isMerged ? 'border-l-2 border-custom pl-2 space-y-1' : 'space-y-1.5'}>
                            {isMerged && (
                                <div className="flex items-center justify-between gap-2 text-sm">
                                    {renderAccountName(account)}
                                    {renderRemove(account)}
                                </div>
                            )}
                            {renderAmounts(account)}
                            <RowIssue row={account} />
                        </div>
                    ))}
            </div>
        );
    };

    // Wider screens: merged accounts share one line, with each account below it when opened
    const renderTableRows = (entry: ImportRow[]) => {
        const isMerged = entry.length > 1;
        const accountRow = (row: ImportRow) => (
            <tr
                key={row.id}
                className={isMerged ? 'bg-custom-surface-alt' : 'border-t border-custom'}
                onFocus={isMerged ? () => keepOpen(row) : undefined}
            >
                <td className="py-2">{!isMerged && canMerge && renderTick(entry)}</td>
                <td className={`py-2 pr-2 ${isMerged ? 'pl-3' : ''}`}>
                    {renderAccountName(row)}
                    <RowIssue row={row} />
                </td>
                {amountFields.map((field) => (
                    <td key={field.key} className="py-2 px-1">{renderAmount(row, field)}</td>
                ))}
                <td className="py-2 px-1">{!isMerged && renderPlayer(row)}</td>
                <td className="py-2 px-1">
                    {!isMerged && <PlayerTag name={row.playerName} knownNames={names?.known ?? []} />}
                </td>
                <td className="py-2">{renderRemove(row)}</td>
            </tr>
        );
        if (!isMerged) return accountRow(entry[0]);

        const playerName = entry[0].playerName.trim();
        return (
            <Fragment key={entry[0].id}>
                <tr className="border-t border-custom">
                    <td className="py-2">{canMerge && renderTick(entry)}</td>
                    <td className="py-2 pr-2 break-words text-custom-secondary">{mergedLabel(entry)}</td>
                    {amountFields.map((field) => {
                        const cents = sumCents(entry, field.key);
                        return (
                            <td key={field.key} className="py-2 px-1 text-center text-custom-primary">
                                {cents === null ? '?' : formatCents(cents)}
                            </td>
                        );
                    })}
                    <td className="py-2 px-1">
                        <div className="flex items-center justify-between gap-2">
                            <span className="min-w-0 break-words font-medium text-custom-primary">{playerName}</span>
                            {renderUnmerge(entry)}
                        </div>
                    </td>
                    <td className="py-2 px-1"><PlayerTag name={playerName} knownNames={names?.known ?? []} /></td>
                    <td className="py-2">{renderToggle(entry, `Accounts of ${playerName}`)}</td>
                </tr>
                {isEntryOpen(entry) && entry.map(accountRow)}
            </Fragment>
        );
    };

    const renderTick = (entry: ImportRow[]) => (
        <input
            type="checkbox"
            checked={isTicked(entry)}
            onChange={() => toggleEntry(entry)}
            tabIndex={-1} // Tab goes from name to name; typing the same player also merges
            aria-label={`Select ${entry.length > 1 ? entry[0].playerName.trim() : accountName(entry[0])} to merge`}
            className="h-5 w-5 md:h-4 md:w-4 shrink-0 align-middle accent-[#EA2831] cursor-pointer"
        />
    );

    const renderRemove = (row: ImportRow) => (
        <button
            type="button"
            onClick={() => handleRemove(row.id)}
            tabIndex={-1}
            className="shrink-0 text-red-400 hover:text-red-300 hover:bg-red-900/20 p-2 rounded transition-colors cursor-pointer"
            aria-label={`Remove ${accountName(row)}`}
            title="Remove account"
        >
            <Trash2 size={16} />
        </button>
    );

    const renderAccountName = (row: ImportRow) => (
        <span className={`break-words ${row.name ? 'text-custom-primary' : 'text-custom-secondary italic'}`}>
            {accountName(row)}
        </span>
    );

    return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-2 sm:p-4 z-50">
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                className="bg-custom-background rounded-lg max-w-4xl w-full max-h-full sm:max-h-[90vh] flex flex-col border border-custom"
            >
                <div className="flex justify-between items-center px-4 sm:px-6 py-3 border-b border-custom">
                    <h3 id={titleId} className="text-xl font-bold text-custom-primary">
                        {isEditing ? 'Edit import' : linked ? 'Import from PokerNow link' : 'Import screenshots'}
                    </h3>
                    <button
                        type="button"
                        onClick={handleCancel}
                        aria-label="Close"
                        className="text-2xl px-2 -mr-2 text-custom-secondary hover:text-custom-primary transition-colors cursor-pointer"
                    >
                        ×
                    </button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-3 sm:py-4 space-y-3 sm:space-y-4">
                    {namesFailed ? (
                        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm text-red-400">
                            Past players could not be loaded.
                            <button
                                type="button"
                                onClick={loadNames}
                                className="bg-custom-surface hover:bg-custom-border text-custom-primary px-4 py-2 rounded transition-colors cursor-pointer"
                            >
                                Retry
                            </button>
                        </div>
                    ) : !names ? (
                        <p role="status" className="flex items-center gap-2 text-sm text-custom-secondary">
                            <Loader2 className="animate-spin" size={16} />
                            Loading past players...
                        </p>
                    ) : (
                        <>
                            {linked && review.shots.length === 0 && (
                                <div className="flex flex-wrap gap-2 text-sm">
                                    <input type="url" aria-label="PokerNow game link" placeholder="https://www.pokernow.com/games/…"
                                        className="min-w-0 flex-auto rounded bg-custom-surface text-custom-primary px-3 py-2 border border-custom"
                                        value={link} disabled={isReading} onChange={e => setLink(e.target.value)} />
                                    <select aria-label="PokerNow amount units" value={wholeUnits ? 'whole' : 'cents'}
                                        className="rounded bg-custom-surface text-custom-primary px-2" disabled={isReading}
                                        onChange={e => setWholeUnits(e.target.value === 'whole')}>
                                        <option value="whole">1:1 units (5000 = $5000)</option>
                                        <option value="cents">Cents (5000 = $50)</option>
                                    </select>
                                    <button type="button" disabled={isReading || !link.trim()} onClick={fetchLedger}
                                        className="rounded bg-custom-primary text-white px-4 py-2 disabled:opacity-50 cursor-pointer">
                                        Fetch ledger
                                    </button>
                                </div>
                            )}
                            {!linked && review.shots.length === 0 && (
                                <p className="text-sm text-custom-secondary">
                                    Add screenshots of the PokerNow ledger, in any order. If it does not fit on one
                                    screen, let them overlap by at least one player. Images stay on this device.
                                </p>
                            )}

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                                {!linked && (
                                    <>
                                        <input
                                            ref={fileInput}
                                            type="file"
                                            accept="image/*"
                                            multiple
                                            hidden
                                            aria-label="Screenshots"
                                            onChange={(e) => {
                                                const files = Array.from(e.target.files ?? []);
                                                e.target.value = ''; // allow choosing the same file again
                                                handleFiles(files);
                                            }}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => fileInput.current?.click()}
                                            disabled={isReading}
                                            className="bg-custom-surface hover:bg-custom-border text-custom-primary text-sm px-4 py-2 rounded flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                            <ImagePlus size={16} />
                                            {review.shots.length === 0 ? 'Choose screenshots' : 'Add more'}
                                        </button>
                                    </>
                                )}
                                <p role="status" className="flex items-center gap-2 text-sm text-custom-secondary">
                                    {isReading && <Loader2 className="animate-spin" size={16} />}
                                    {progress}
                                </p>
                            </div>

                            {errors.length > 0 && (
                                <ul role="alert" className="text-sm text-red-400 space-y-1">
                                    {errors.map((error, index) => (
                                        <li key={index} className="break-words">{error}</li>
                                    ))}
                                </ul>
                            )}

                            {review.shots.length > 0 && (
                                <p className="text-sm text-custom-primary">
                                    {linked ? 'PokerNow ledger' : plural(review.shots.length, 'screenshot')} · {plural(rows.length, 'account')}
                                    {entries.length < rows.length && `, ${plural(entries.length, 'player')}`} ·{' '}
                                    <TotalStatus rows={rows} total={review.total} certain={review.certain} />
                                </p>
                            )}

                            {removed.length > 0 && (
                                <p className="text-sm text-custom-secondary">
                                    {plural(removed.length, 'account')} removed
                                    <button
                                        type="button"
                                        onClick={() => setReview(restoreRemoved)}
                                        className="ml-3 py-1 text-custom-primary underline cursor-pointer"
                                    >
                                        Restore
                                    </button>
                                </p>
                            )}

                            {rows.length > 0 && (
                                <>
                                    {/* Phones: compact list */}
                                    <div className="md:hidden border-t border-custom">
                                        {entries.map(renderCard)}
                                    </div>

                                    {/* Wider screens: table */}
                                    <table className="hidden md:table w-full table-fixed text-sm">
                                        <thead className="text-custom-secondary text-left">
                                            <tr>
                                                <th className="w-8"><span className="sr-only">Select</span></th>
                                                <th className="py-2 pr-2 font-medium">PokerNow name</th>
                                                {amountFields.map((field) => (
                                                    <th key={field.key} className="w-[5.5rem] py-2 px-1 font-medium text-center">
                                                        {field.label}
                                                    </th>
                                                ))}
                                                <th className="w-44 py-2 px-1 font-medium">Player</th>
                                                <th className="w-28 py-2 px-1"><span className="sr-only">Status</span></th>
                                                <th className="w-9"><span className="sr-only">Remove</span></th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {entries.map(renderTableRows)}
                                        </tbody>
                                    </table>

                                    <MergeLog entries={entries} onUnmerge={unmerge} />
                                </>
                            )}
                        </>
                    )}
                </div>

                <div className="border-t border-custom px-4 sm:px-6 py-3 space-y-3">
                    {canMerge && (
                        <div role="group" aria-label="Merge accounts" className="flex flex-wrap items-center gap-2 text-sm max-h-32 overflow-y-auto">
                            <button
                                type="button"
                                onClick={() => setTickedIds(rows.map(row => row.id))}
                                disabled={ticked.length === entries.length}
                                className="text-custom-primary underline py-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-default"
                            >
                                Select all
                            </button>
                            {ticked.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setTickedIds([])}
                                    className="text-custom-secondary underline py-1.5 cursor-pointer"
                                >
                                    Clear
                                </button>
                            )}
                            <span className="text-custom-secondary">
                                {ticked.length === 0
                                    ? 'Same person twice? Tick both accounts to merge them.'
                                    : ticked.length === 1
                                      ? 'Tick another account of the same person.'
                                      : nameChoices.length > 0
                                        ? `Merge ${ticked.length} as:`
                                        : 'Enter a player name for one of them first.'}
                            </span>
                            {ticked.length >= 2 &&
                                nameChoices.map((name) => (
                                    <button
                                        key={playerKey(name)}
                                        type="button"
                                        onClick={() => mergeTicked(name)}
                                        aria-label={`Merge as ${name}`}
                                        className="max-w-full break-words bg-custom-surface hover:bg-custom-border text-custom-primary px-3 py-1.5 rounded transition-colors cursor-pointer"
                                    >
                                        {name}
                                    </button>
                                ))}
                        </div>
                    )}
                    <div className="flex flex-wrap justify-end gap-2 text-sm">
                        <button
                            type="button"
                            onClick={handleCancel}
                            className="flex-1 sm:flex-none bg-gray-600 hover:bg-gray-500 text-white px-4 py-2 rounded transition-colors cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                if (canSubmit) onFill(toPayout(rows), review);
                            }}
                            disabled={!canSubmit}
                            className={`flex-1 sm:flex-none px-4 py-2 rounded transition-colors ${
                                canSubmit
                                    ? 'bg-custom-primary hover:opacity-80 text-white cursor-pointer'
                                    : 'bg-gray-600 text-gray-400 cursor-not-allowed'
                            }`}
                        >
                            Fill payout
                        </button>
                    </div>
                </div>
            </div>

            {confirmingCancel && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[60]">
                    <div
                        role="alertdialog"
                        aria-modal="true"
                        aria-labelledby={`${titleId}-cancel`}
                        aria-describedby={`${titleId}-cancel-text`}
                        className="bg-custom-surface rounded-lg p-6 max-w-md w-full border border-custom"
                    >
                        <h3 id={`${titleId}-cancel`} className="text-lg font-semibold mb-4 text-custom-primary">
                            {isEditing ? 'Discard changes?' : 'Cancel import?'}
                        </h3>
                        <p id={`${titleId}-cancel-text`} className="text-custom-secondary mb-6">
                            {isEditing
                                ? 'Your changes to this import will be lost. Payout stays as it is.'
                                : 'The imported ledger and any changes you made here will be lost.'}
                        </p>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                autoFocus
                                onClick={() => setConfirmingCancel(false)}
                                className="bg-gray-600 hover:bg-gray-500 text-white px-4 py-2 rounded transition-colors cursor-pointer"
                            >
                                Keep editing
                            </button>
                            <button
                                type="button"
                                onClick={onClose}
                                className="bg-red-600 hover:bg-red-500 text-white px-4 py-2 rounded transition-colors cursor-pointer"
                            >
                                {isEditing ? 'Discard changes' : 'Cancel import'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
