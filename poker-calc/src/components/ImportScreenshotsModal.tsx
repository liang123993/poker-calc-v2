// src/components/ImportScreenshotsModal.tsx
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ImagePlus, Loader2, Merge, Trash2 } from 'lucide-react';
import { accountIssue, compareTotal } from '@/lib/pokernow/combine';
import { playerKey } from '@/lib/pokernow/names';
import { parseLedgerText } from '@/lib/pokernow/parseLedger';
import { createScreenshotReader, ScreenshotReader } from '@/lib/pokernow/readScreenshot';
import { addShots, editRow, emptyReview, Names, removeRow, restoreRemoved, Review } from '@/lib/pokernow/review';
import { canFill, mergedGroups, mergeRows, toPayout, unmergeRows } from '@/lib/pokernow/rows';
import { ImportRow, ParsedScreenshot, PayoutImport, TableTotal } from '@/lib/pokernow/types';
import { AmountField, formatCents, formatSignedCents, PlayerField, PlayerTag, RowIssue } from './ImportRowFields';

interface ImportScreenshotsModalProps {
    isOpen: boolean;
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
    if (status === 'missing') {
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
    if (status === 'match') return <span className="text-green-400">Matches table total ✓</span>;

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

export default function ImportScreenshotsModal({ isOpen, groupId, initialReview, onClose, onFill }: ImportScreenshotsModalProps) {
    // Mounted only while open, so every import starts from its props and closing stops any reading
    if (!isOpen || !groupId) return null;
    return <ImportWindow key={groupId} groupId={groupId} initialReview={initialReview} onClose={onClose} onFill={onFill} />;
}

function ImportWindow({
    groupId,
    initialReview = emptyReview,
    onClose,
    onFill,
}: { groupId: string } & Pick<ImportScreenshotsModalProps, 'initialReview' | 'onClose' | 'onFill'>) {
    const titleId = useId();
    const fileInput = useRef<HTMLInputElement>(null);
    // Replaced on every mount and marked closed on unmount, so late results can be ignored
    const session = useRef<{ closed: boolean; reader: ScreenshotReader | null }>({ closed: false, reader: null });

    const [names, setNames] = useState<Names | null>(null);
    const [namesFailed, setNamesFailed] = useState(false);
    const [review, setReview] = useState<Review>(initialReview);
    const [progress, setProgress] = useState<string | null>(null);
    const [errors, setErrors] = useState<string[]>([]);
    const [merging, setMerging] = useState(false);
    const [tickedIds, setTickedIds] = useState<string[]>([]);
    const [choosingName, setChoosingName] = useState(false);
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
    const ticked = rows.filter((row) => tickedIds.includes(row.id));
    const groups = mergedGroups(rows);
    const isReading = progress !== null;
    const isEditing = initialReview.shots.length > 0;
    const canMerge = rows.length >= 2;
    const isMerging = merging && canMerge; // the tick boxes are only shown while merging
    const canSubmit = !isReading && canFill(rows);

    const nameChoices: string[] = [];
    for (const row of ticked) {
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

    const toggleRow = (id: string) => {
        setTickedIds((current) =>
            current.includes(id) ? current.filter((tickedId) => tickedId !== id) : [...current, id]
        );
        setChoosingName(false);
    };

    // Nothing to lose until a screenshot is being read or something has changed
    const handleCancel = () => {
        if (isReading || review !== initialReview) setConfirmingCancel(true);
        else onClose();
    };

    const showMerging = (show: boolean) => {
        setMerging(show);
        setTickedIds([]);
        setChoosingName(false);
    };

    const mergeTicked = (name: string) => {
        const ids = ticked.map((row) => row.id);
        changeRows((current) => mergeRows(current, ids, name));
        showMerging(false);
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

    const accountName = (row: ImportRow) => row.name || 'Name not visible';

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
        <PlayerField
            label={`Player for ${accountName(row)}`}
            value={row.playerName}
            knownNames={names?.known ?? []}
            onChange={(playerName) => updateRow(row.id, { playerName })}
        />
    );

    const renderTick = (row: ImportRow) => (
        <input
            type="checkbox"
            checked={tickedIds.includes(row.id)}
            onChange={() => toggleRow(row.id)}
            aria-label={`Select ${accountName(row)} to merge`}
            className="h-5 w-5 md:h-4 md:w-4 shrink-0 accent-[#EA2831] cursor-pointer"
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
                        {isEditing ? 'Edit import' : 'Import screenshots'}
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

                <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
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
                            {review.shots.length === 0 && (
                                <p className="text-sm text-custom-secondary">
                                    Add screenshots of the PokerNow ledger, in any order. If it does not fit on one
                                    screen, let them overlap by at least one player. Images stay on this device.
                                </p>
                            )}

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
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
                                {canMerge && (
                                    <button
                                        type="button"
                                        onClick={() => showMerging(!isMerging)}
                                        aria-pressed={isMerging}
                                        className="bg-custom-surface hover:bg-custom-border text-custom-primary text-sm px-4 py-2 rounded flex items-center gap-2 transition-colors cursor-pointer"
                                    >
                                        <Merge size={16} />
                                        {isMerging ? 'Stop merging' : 'Merge players'}
                                    </button>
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
                                    {plural(review.shots.length, 'screenshot')} · {plural(rows.length, 'account')} ·{' '}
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
                                    {/* Above the list, so automatic merges are seen */}
                                    {groups.map((group) => (
                                        <div
                                            key={playerKey(group.playerName)}
                                            className="flex items-center justify-between gap-3 bg-custom-surface-alt border border-custom rounded-lg px-3 py-2 text-sm"
                                        >
                                            <p className="min-w-0 break-words text-custom-secondary">
                                                <span className="text-custom-primary font-medium">{group.playerName}</span>
                                                : {group.rowIds.length} accounts merged · In {formatCents(group.inCents)} · Out{' '}
                                                {formatCents(group.cashOutCents)} · Net {formatSignedCents(group.netCents)}
                                                {rows.some((row) => group.rowIds.includes(row.id) && accountIssue(row) === 'incomplete') &&
                                                    ' (some amounts missing)'}
                                            </p>
                                            <button
                                                type="button"
                                                onClick={() => changeRows((current) => unmergeRows(current, group.playerName))}
                                                aria-label={`Unmerge ${group.playerName}`}
                                                className="shrink-0 text-custom-primary underline py-1 cursor-pointer"
                                            >
                                                Unmerge
                                            </button>
                                        </div>
                                    ))}

                                    {/* Mobile: stacked cards */}
                                    <div className="md:hidden space-y-2">
                                        {rows.map((row) => (
                                            <div key={row.id} className="border border-custom rounded-lg p-2.5 space-y-2">
                                                <div className="flex items-center gap-2.5">
                                                    <label className="flex flex-1 min-w-0 items-center gap-2.5 text-sm font-medium">
                                                        {isMerging && renderTick(row)}
                                                        <span className="min-w-0">{renderAccountName(row)}</span>
                                                    </label>
                                                    <PlayerTag name={row.playerName} knownNames={names.known} />
                                                    {renderRemove(row)}
                                                </div>
                                                {renderPlayer(row)}
                                                <div className="grid grid-cols-4 gap-1.5">
                                                    {amountFields.map((field) => (
                                                        <div key={field.key} className="min-w-0">
                                                            <span aria-hidden="true" className="block text-xs text-custom-secondary mb-0.5">
                                                                {field.label}
                                                            </span>
                                                            {renderAmount(row, field)}
                                                        </div>
                                                    ))}
                                                </div>
                                                <RowIssue row={row} />
                                            </div>
                                        ))}
                                    </div>

                                    {/* Wider screens: table */}
                                    <table className="hidden md:table w-full table-fixed text-sm">
                                        <thead className="text-custom-secondary text-left">
                                            <tr>
                                                {isMerging && <th className="w-8"><span className="sr-only">Select</span></th>}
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
                                            {rows.map((row) => (
                                                <tr key={row.id} className="border-t border-custom">
                                                    {isMerging && <td className="py-2">{renderTick(row)}</td>}
                                                    <td className="py-2 pr-2">
                                                        {renderAccountName(row)}
                                                        <RowIssue row={row} />
                                                    </td>
                                                    {amountFields.map((field) => (
                                                        <td key={field.key} className="py-2 px-1">{renderAmount(row, field)}</td>
                                                    ))}
                                                    <td className="py-2 px-1">{renderPlayer(row)}</td>
                                                    <td className="py-2 px-1">
                                                        <PlayerTag name={row.playerName} knownNames={names.known} />
                                                    </td>
                                                    <td className="py-2">{renderRemove(row)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </>
                            )}
                        </>
                    )}
                </div>

                <div className="border-t border-custom px-4 sm:px-6 py-3 space-y-3">
                    {isMerging && ticked.length < 2 && (
                        <p className="text-sm text-custom-secondary">Tick the accounts that belong to the same person.</p>
                    )}
                    {isMerging && choosingName && ticked.length >= 2 && (
                        <div role="group" aria-label="Name to keep" className="flex flex-wrap items-center gap-2 text-sm max-h-32 overflow-y-auto">
                            <span className="text-custom-secondary">
                                {nameChoices.length > 0 ? 'Keep which name?' : 'Enter a player name for one of them first.'}
                            </span>
                            {nameChoices.map((name) => (
                                <button
                                    key={playerKey(name)}
                                    type="button"
                                    onClick={() => mergeTicked(name)}
                                    className="max-w-full break-words bg-custom-surface hover:bg-custom-border text-custom-primary px-3 py-1.5 rounded transition-colors cursor-pointer"
                                >
                                    {name}
                                </button>
                            ))}
                        </div>
                    )}
                    <div className="flex flex-wrap justify-end gap-2 text-sm">
                        {isMerging && (
                            <button
                                type="button"
                                onClick={() => setChoosingName((current) => !current)}
                                disabled={ticked.length < 2}
                                aria-expanded={choosingName && ticked.length >= 2}
                                className="w-full sm:w-auto sm:mr-auto bg-custom-surface hover:bg-custom-border text-custom-primary px-4 py-2 rounded transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                Merge selected
                            </button>
                        )}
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
                                : 'The screenshots and any changes you made here will be lost.'}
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
