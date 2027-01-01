// src/app/payout/page.tsx
"use client";

import { useState, useEffect } from "react";
import { Player, Transfer } from "@/types/player";
import Header from "@/components/Header";
import GroupSelector from "@/components/GroupSelector";
import { useGroupSelection } from "@/hooks/useGroupSelection";
import { Plus, Trash2, Calculator, Loader2, ImagePlus, Link2, Pencil } from "lucide-react";
import PayoutSummaryModal from "@/components/PayoutSummaryModal";
import PasswordModal from "@/components/PasswordModal";
import ImportScreenshotsModal from "@/components/ImportScreenshotsModal";
import MergeLog from "@/components/MergeLog";
import { PayoutImport } from "@/lib/pokernow/types";
import { Review } from "@/lib/pokernow/review";
import { listEntries } from "@/lib/pokernow/rows";

export default function PayoutPage() {
    const [players, setPlayers] = useState<Player[]>([]);
    const [showSummary, setShowSummary] = useState(false);
    const [showPasswordModal, setShowPasswordModal] = useState(false);
    const [importWindow, setImportWindow] = useState<'screenshots' | 'link' | 'edit' | null>(null);
    // The import behind the filled rows, kept until the game is saved so it can be edited again
    const [lastImport, setLastImport] = useState<{ groupId: string; review: Review; filled: Player[] } | null>(null);
    const [dropdownOpen, setDropdownOpen] = useState<string | null>(null);
    const [searchTerms, setSearchTerms] = useState<{ [key: string]: string }>({});
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [nextGameNumber, setNextGameNumber] = useState<number | null>(null);
    const [pendingGameTitle, setPendingGameTitle] = useState<string>("");
    const [previousNames, setPreviousNames] = useState<string[]>([]);

    // Group selection
    const { 
        groups, 
        selectedGroupId, 
        selectedGroup, 
        setSelectedGroupId, 
        loading: groupsLoading 
    } = useGroupSelection();

    // Fetch player names from database (filtered by selected group)
    useEffect(() => {
        if (selectedGroupId) {
            fetchPlayerNames();
        }
    }, [selectedGroupId]);

    // Show the number this game will get, checked each time the summary opens
    useEffect(() => {
        if (!showSummary || !selectedGroupId) return;
        let ignore = false;
        setNextGameNumber(null);
        fetch(`/api/games?limit=1&groupId=${selectedGroupId}`, { cache: 'no-store' })
            .then((response) => (response.ok ? response.json() : Promise.reject(response.status)))
            .then((data) => {
                if (!ignore) setNextGameNumber(data.nextGameNumber ?? null);
            })
            .catch((error) => console.error('Error fetching the next game number:', error));
        return () => {
            ignore = true;
        };
    }, [showSummary, selectedGroupId]);

    const fetchPlayerNames = async () => {
        try {
            const url = selectedGroupId 
                ? `/api/players/names?groupId=${selectedGroupId}`
                : '/api/players/names';
            const response = await fetch(url);
            if (response.ok) {
                const data = await response.json();
                setPreviousNames(data.names || []);
            }
        } catch (error) {
            console.error('Error fetching player names:', error);
        }
    };

    // add player
    const addPlayer = () => {
        if (isSubmitting) return; // Prevent adding players during submission
        
        const newPlayer: Player = {
            id: Date.now().toString(),
            name: "",
            buyIn: 0,
            cashOut: 0,
            net: 0,
        };
        setPlayers([...players, newPlayer]);
    };

    // fill the rows from imported screenshots
    const fillFromImport = (imported: PayoutImport[], review: Review) => {
        if (isSubmitting || !selectedGroupId) return;
        // Editing an import only needs a warning if the rows it filled were changed since
        const unchanged = importWindow === 'edit' && players === lastImport?.filled;
        if (
            players.length > 0 &&
            !unchanged &&
            !window.confirm(
                importWindow === 'edit'
                    ? "Replace the players on Payout? Changes you made there will be lost."
                    : "Replace the players already entered with the imported ones?"
            )
        ) {
            return;
        }

        const importId = Date.now();
        const filled: Player[] = imported.map((player, index) => ({
            id: `${importId}-${index}`,
            name: player.name,
            buyIn: player.buyInCents / 100,
            cashOut: player.cashOutCents / 100,
            net: (player.cashOutCents - player.buyInCents) / 100,
            pokerNowNames: player.pokerNowNames,
        }));
        setPlayers(filled);
        setLastImport({ groupId: selectedGroupId, review, filled });
        setDropdownOpen(null);
        setSearchTerms({});
        setImportWindow(null);
    };

    // remove player
    const removePlayer = (id: string) => {
        if (isSubmitting) return; // Prevent removing players during submission
        setPlayers(players.filter((player) => player.id !== id));
    };

    // update details
    const updatePlayer = (
        id: string,
        field: keyof Player,
        value: string | number
    ) => {
        if (isSubmitting) return; // Prevent updates during submission
        
        setPlayers(
            players.map((player) => {
                if (player.id == id) {
                    const updated = { ...player, [field]: value };

                    if (field === "buyIn" || field === "cashOut") {
                        const buyIn = Math.round(updated.buyIn * 100) / 100;
                        const cashOut = Math.round(updated.cashOut * 100) / 100;
                        updated.net = Math.round((cashOut - buyIn) * 100) / 100;
                    }

                    return updated;
                }
                return player;
            })
        );
    };

    // Calculate optimal transfers
    const calculateOptimalTransfers = (): Transfer[] => {
        const debtors = players.filter(p => p.net < 0).map(p => ({ name: p.name, amount: Math.abs(p.net) }));
        const creditors = players.filter(p => p.net > 0).map(p => ({ name: p.name, amount: p.net }));
        
        const transfers: Transfer[] = [];
        
        debtors.sort((a, b) => b.amount - a.amount);
        creditors.sort((a, b) => b.amount - a.amount);
        
        let i = 0, j = 0;
        
        while (i < debtors.length && j < creditors.length) {
            const debt = debtors[i].amount;
            const credit = creditors[j].amount;
            const transferAmount = Math.min(debt, credit);
            
            if (transferAmount > 0.01) {
                transfers.push({
                    from: debtors[i].name,
                    to: creditors[j].name,
                    amount: Math.round(transferAmount * 100) / 100
                });
            }
            
            debtors[i].amount -= transferAmount;
            creditors[j].amount -= transferAmount;
            
            if (debtors[i].amount < 0.01) i++;
            if (creditors[j].amount < 0.01) j++;
        }
        
        return transfers;
    };

    // calcs every players net summed tgt
    const getTotalNet = () => {
        return players.reduce((sum, player) => sum + player.net, 0);
    };

    const isGameBalanced = () => {
        return Math.abs(getTotalNet()) < 0.01;
    };

    // Check if we can calculate
    const canCalculate = () => {
        return (
            selectedGroupId && // Must have a group selected
            players.length >= 2 &&
            players.every((p) => p.name.trim() !== "") &&
            isGameBalanced() &&
            !isSubmitting // Can't calculate during submission
        );
    };

    // Format currency display
    const formatCurrency = (amount: number) => {
        return `$${Math.abs(amount).toFixed(2)}`;
    };

    // Get balance message
    const getBalanceMessage = () => {
        const totalNet = getTotalNet();
        if (Math.abs(totalNet) < 0.01) {
            return <span className="text-green-400">Balanced ✓</span>;
        } else if (totalNet > 0) {
            return (
                <span className="text-red-400">
                    Over by {formatCurrency(totalNet)}
                </span>
            );
        } else {
            return (
                <span className="text-red-400">
                    Missing {formatCurrency(totalNet)}
                </span>
            );
        }
    };

    // Handle calculate button click
    const handleCalculate = () => {
        if (!canCalculate()) {
            if (!selectedGroupId) {
                alert("Please select a group first.");
                return;
            }
            if (players.length < 2) {
                alert("Please add at least 2 players.");
                return;
            }
            if (players.some((p) => p.name.trim() === "")) {
                alert("All players must have names.");
                return;
            }
            if (!isGameBalanced()) {
                alert(
                    `Game is not balanced. Total net: ${formatCurrency(getTotalNet())}`
                );
                return;
            }
        }
        setShowSummary(true);
    };

    // Save game to database
    const saveGameToDatabase = async (gameTitle: string, password: string, notify: boolean) => {
        if (!selectedGroupId) {
            throw new Error("No group selected");
        }

        setIsSubmitting(true);
        try {
            const transfers = calculateOptimalTransfers();
            
            const gameData = {
                title: gameTitle,
                groupId: selectedGroupId,
                players: players.map(player => ({
                    name: player.name,
                    buyIn: player.buyIn,
                    cashOut: player.cashOut,
                    net: player.net
                })),
                transfers,
                // Remember who each imported PokerNow name turned out to be
                aliases: players.flatMap(player =>
                    (player.pokerNowNames ?? []).map(pokerNowName => ({
                        pokerNowName,
                        playerName: player.name
                    }))
                )
            };

            const response = await fetch('/api/games', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(notify ? { ...gameData, notify: true, password } : gameData),
            });

            if (!response.ok) {
                const errorData = await response.json();
                throw new Error(errorData.error || 'Failed to save game');
            }

            const result = await response.json();
            console.log('Game saved successfully:', result);
            
            // Refresh player names after successful save
            await fetchPlayerNames();
            
            return result;
        } catch (error) {
            console.error('Error saving game:', error);
            throw error;
        } finally {
            setIsSubmitting(false);
        }
    };

    // Filter names for dropdown
    const getFilteredNames = (playerId: string) => {
        const searchTerm = searchTerms[playerId] || "";
        const currentPlayerNames = players.map(p => p.name.toLowerCase());
        return previousNames.filter((name) => 
            name.toLowerCase().includes(searchTerm.toLowerCase()) &&
            !currentPlayerNames.includes(name.toLowerCase()) &&
            name.toLowerCase() !== searchTerm.toLowerCase()
        );
    };

    // Handle name selection from dropdown
    const handleNameSelect = (playerId: string, name: string) => {
        if (isSubmitting) return;
        updatePlayer(playerId, "name", name);
        setDropdownOpen(null);
        setSearchTerms({ ...searchTerms, [playerId]: "" });
    };

    // Handle name input change
    const handleNameInputChange = (playerId: string, value: string) => {
        if (isSubmitting) return;
        updatePlayer(playerId, "name", value);
        setSearchTerms({ ...searchTerms, [playerId]: value });
        if (value && getFilteredNames(playerId).length > 0) {
            setDropdownOpen(playerId);
        } else {
            setDropdownOpen(null);
        }
    };

    return (
        <div className="min-h-screen bg-custom-background text-custom-primary">
            <Header currentPage="payout" />
            <main className="px-4 py-6 sm:px-6 sm:py-8">
                <div className="flex flex-col gap-4 sm:flex-row sm:justify-between sm:items-center mb-6">
                    <h2 className="text-2xl font-bold text-custom-primary">
                        Payout Entry
                    </h2>
                    <GroupSelector
                        groups={groups}
                        selectedGroupId={selectedGroupId}
                        onGroupChange={setSelectedGroupId}
                        loading={groupsLoading}
                        label="Save to Group"
                        placeholder="Select a group to save games..."
                        disabled={isSubmitting}
                    />
                </div>

                {!selectedGroupId && !groupsLoading && (
                    <div className="mb-6 p-4 bg-yellow-900/20 border border-yellow-600 rounded-lg">
                        <p className="text-yellow-200">
                            Please select a group above to save your game. If no groups exist, 
                            <a href="/groups" className="text-yellow-100 underline ml-1">create one first</a>.
                        </p>
                    </div>
                )}

                {/* Loading overlay for the entire form */}
                <div className="relative">
                    {isSubmitting && (
                        <div className="absolute inset-0 bg-black/20 flex items-center justify-center z-10 rounded-lg">
                            <div className="bg-custom-background p-4 rounded-lg border border-custom flex items-center gap-3">
                                <Loader2 className="animate-spin text-custom-primary" size={24} />
                                <span className="text-custom-primary font-medium">Processing game...</span>
                            </div>
                        </div>
                    )}
                    
                    {/* Mobile: stacked player cards */}
                    <div className={`sm:hidden mb-6 ${isSubmitting ? 'opacity-50' : ''}`}>
                        {players.length === 0 ? (
                            <div className="bg-custom-background border border-dashed border-custom rounded-lg p-8 text-center text-custom-secondary">
                                No players yet. Add them or import a PokerNow ledger below.
                            </div>
                        ) : (
                            <div className="space-y-1.5">
                                {players.map((player, index) => (
                                    <div
                                        key={player.id}
                                        className={`bg-custom-background border rounded-lg p-2 space-y-1.5 ${
                                            index % 2 === 0 ? "border-[#8C4A4C]" : "border-[#8C6F3C]"
                                        }`}
                                    >
                                        {/* Row 1: name, net, delete */}
                                        <div className="flex items-center gap-2">
                                            <div className="relative flex-1 min-w-0">
                                                <input
                                                    type="text"
                                                    value={player.name}
                                                    onChange={(e) => handleNameInputChange(player.id, e.target.value)}
                                                    onFocus={() => {
                                                        if (player.name && getFilteredNames(player.id).length > 0) {
                                                            setDropdownOpen(player.id);
                                                        }
                                                    }}
                                                    onBlur={() => {
                                                        setTimeout(() => setDropdownOpen((open) => (open === player.id ? null : open)), 150);
                                                    }}
                                                    disabled={isSubmitting}
                                                    className="w-full bg-custom-surface-alt border border-custom rounded px-2.5 py-1 text-base text-custom-primary placeholder-custom-secondary focus:outline-none focus:border-custom-primary disabled:opacity-50 disabled:cursor-not-allowed"
                                                    placeholder="Player name"
                                                    id={`player-input-mobile-${player.id}`}
                                                />

                                                {dropdownOpen === player.id && getFilteredNames(player.id).length > 0 && !isSubmitting && (
                                                    <div className="absolute left-0 right-0 top-full mt-1 z-20 bg-custom-surface-alt border border-custom rounded-md shadow-lg max-h-40 overflow-y-auto">
                                                        {getFilteredNames(player.id).map((name, index) => (
                                                            <button
                                                                key={index}
                                                                type="button"
                                                                onClick={() => handleNameSelect(player.id, name)}
                                                                className="w-full px-3 py-2 text-left text-custom-primary hover:bg-custom-surface focus:bg-custom-surface focus:outline-none transition-colors cursor-pointer"
                                                            >
                                                                {name}
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                            <span
                                                className={`shrink-0 text-right text-sm font-semibold whitespace-nowrap ${
                                                    player.net > 0
                                                        ? "text-green-400"
                                                        : player.net < 0
                                                          ? "text-red-400"
                                                          : "text-gray-400"
                                                }`}
                                            >
                                                {player.net >= 0 ? "+" : "-"}${Math.abs(player.net).toFixed(2)}
                                            </span>
                                            <button
                                                onClick={() => removePlayer(player.id)}
                                                disabled={isSubmitting}
                                                className="shrink-0 text-red-400 hover:text-red-300 hover:bg-red-900/20 p-1.5 rounded transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                                aria-label="Delete player"
                                                title="Delete player"
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        </div>

                                        {/* Row 2: buy-in, cash-out */}
                                        <div className="flex items-center gap-2.5">
                                            <label className="flex flex-1 min-w-0 items-center gap-1.5">
                                                <span className="shrink-0 text-xs text-custom-secondary">Buy-in</span>
                                                <input
                                                    type="number"
                                                    inputMode="decimal"
                                                    step="0.01"
                                                    value={player.buyIn || ""}
                                                    onChange={(e) =>
                                                        updatePlayer(
                                                            player.id,
                                                            "buyIn",
                                                            parseFloat(e.target.value) || 0
                                                        )
                                                    }
                                                    disabled={isSubmitting}
                                                    className="w-full bg-custom-surface-alt border border-custom rounded px-1.5 py-1 text-base text-custom-primary focus:outline-none focus:border-custom-primary disabled:opacity-50 disabled:cursor-not-allowed"
                                                    placeholder="0"
                                                />
                                            </label>
                                            <label className="flex flex-[1.25] min-w-0 items-center gap-1.5">
                                                <span className="shrink-0 text-xs text-custom-secondary">Cash-out</span>
                                                <input
                                                    type="number"
                                                    inputMode="decimal"
                                                    step="0.01"
                                                    value={player.cashOut || ""}
                                                    onChange={(e) =>
                                                        updatePlayer(
                                                            player.id,
                                                            "cashOut",
                                                            parseFloat(e.target.value) || 0
                                                        )
                                                    }
                                                    disabled={isSubmitting}
                                                    className="w-full bg-custom-surface-alt border border-custom rounded px-1.5 py-1 text-base text-custom-primary focus:outline-none focus:border-custom-primary disabled:opacity-50 disabled:cursor-not-allowed"
                                                    placeholder="0"
                                                />
                                            </label>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Desktop: original table (unchanged from ≥640px) */}
                    <div className={`hidden sm:block bg-custom-background border border-custom rounded-lg overflow-hidden mb-6 ${isSubmitting ? 'opacity-50' : ''}`}>
                        <table className="w-full">
                            <thead className="bg-custom-surface">
                                <tr>
                                    <th className="text-center py-3 px-4 font-medium text-custom-primary">
                                        Player Name
                                    </th>
                                    <th className="text-center py-3 px-4 font-medium text-custom-primary">
                                        Buy-in
                                    </th>
                                    <th className="text-center py-3 px-4 font-medium text-custom-primary">
                                        Cashout
                                    </th>
                                    <th className="text-center py-3 px-4 font-medium text-custom-primary">
                                        Net Gain/Loss
                                    </th>
                                    <th className="text-center py-3 px-4 font-medium text-custom-primary">
                                        Actions
                                    </th>
                                </tr>
                            </thead>

                            <tbody>
                                {players.map((player) => (
                                    <tr key={player.id} className="border-t border-custom">
                                        <td className="py-3 px-4 relative">
                                            <input
                                                type="text"
                                                value={player.name}
                                                onChange={(e) => handleNameInputChange(player.id, e.target.value)}
                                                onFocus={() => {
                                                    if (player.name && getFilteredNames(player.id).length > 0) {
                                                        setDropdownOpen(player.id);
                                                    }
                                                }}
                                                onBlur={() => {
                                                    setTimeout(() => setDropdownOpen((open) => (open === player.id ? null : open)), 150);
                                                }}
                                                disabled={isSubmitting}
                                                className="w-full bg-custom-surface-alt border border-custom rounded px-3 py-2 text-custom-primary placeholder-custom-secondary focus:outline-none focus:border-custom-primary disabled:opacity-50 disabled:cursor-not-allowed"
                                                placeholder="Enter or select name"
                                                id={`player-input-${player.id}`}
                                            />

                                            {dropdownOpen === player.id && getFilteredNames(player.id).length > 0 && !isSubmitting && (
                                                <div className="fixed z-50 bg-custom-surface-alt border border-custom rounded-md shadow-lg max-h-40 overflow-y-auto"
                                                    style={(() => {
                                                        const element = document.getElementById(`player-input-${player.id}`);
                                                        if (!element) return {};
                                                        const rect = element.getBoundingClientRect();
                                                        return {
                                                            top: `${rect.bottom + 4}px`,
                                                            left: `${rect.left}px`,
                                                            width: `${rect.width}px`
                                                        };
                                                    })()}>
                                                    {getFilteredNames(player.id).map((name, index) => (
                                                        <button
                                                            key={index}
                                                            type="button"
                                                            onClick={() => handleNameSelect(player.id, name)}
                                                            className="w-full px-3 py-2 text-left text-custom-primary hover:bg-custom-surface focus:bg-custom-surface focus:outline-none transition-colors cursor-pointer"
                                                        >
                                                            {name}
                                                        </button>
                                                    ))}
                                                </div>
                                            )}
                                        </td>
                                        <td className="py-3 px-4">
                                            <input
                                                type="number"
                                                step="0.01"
                                                value={player.buyIn || ""}
                                                onChange={(e) =>
                                                    updatePlayer(
                                                        player.id,
                                                        "buyIn",
                                                        parseFloat(e.target.value) || 0
                                                    )
                                                }
                                                disabled={isSubmitting}
                                                className="w-full bg-custom-surface-alt border border-custom rounded px-3 py-2 text-custom-primary text-center focus:outline-none focus:border-custom-primary disabled:opacity-50 disabled:cursor-not-allowed"
                                                placeholder="0"
                                            />
                                        </td>
                                        <td className="py-3 px-4">
                                            <input
                                                type="number"
                                                step="0.01"
                                                value={player.cashOut || ""}
                                                onChange={(e) =>
                                                    updatePlayer(
                                                        player.id,
                                                        "cashOut",
                                                        parseFloat(e.target.value) || 0
                                                    )
                                                }
                                                disabled={isSubmitting}
                                                className="w-full bg-custom-surface-alt border border-custom rounded px-3 py-2 text-custom-primary text-center focus:outline-none focus:border-custom-primary disabled:opacity-50 disabled:cursor-not-allowed"
                                                placeholder="0"
                                            />
                                        </td>
                                        <td className="py-3 px-4 text-center">
                                            <span
                                                className={`font-semibold ${
                                                    player.net > 0
                                                        ? "text-green-400"
                                                        : player.net < 0
                                                          ? "text-red-400"
                                                          : "text-gray-400"
                                                }`}
                                            >
                                                ${player.net.toFixed(2)}
                                            </span>
                                        </td>
                                        <td className="py-3 px-4 text-center">
                                            <button
                                                onClick={() => removePlayer(player.id)}
                                                disabled={isSubmitting}
                                                className="text-red-400 hover:text-red-300 hover:bg-red-900/20 p-2 rounded transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                                title="Delete player"
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    <div className={`flex flex-col gap-4 sm:flex-row sm:justify-between sm:items-center mb-6 ${isSubmitting ? 'opacity-50' : ''}`}>
                        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                            <button
                                onClick={addPlayer}
                                disabled={isSubmitting}
                                className="bg-custom-surface hover:bg-custom-border text-custom-primary px-4 py-2 rounded flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                <Plus size={16} />
                                Add Player
                            </button>
                            <button
                                onClick={() => setImportWindow('screenshots')}
                                disabled={!selectedGroupId || groupsLoading || isSubmitting}
                                className="bg-custom-surface hover:bg-custom-border text-custom-primary px-4 py-2 rounded flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                <ImagePlus size={16} />
                                Import screenshots
                            </button>
                            <button
                                onClick={() => setImportWindow('link')}
                                disabled={!selectedGroupId || groupsLoading || isSubmitting}
                                className="bg-custom-surface hover:bg-custom-border text-custom-primary px-4 py-2 rounded flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                <Link2 size={16} />
                                PokerNow link
                            </button>
                            {lastImport && lastImport.groupId === selectedGroupId && (
                                <button
                                    onClick={() => setImportWindow('edit')}
                                    disabled={groupsLoading || isSubmitting}
                                    className="bg-custom-surface hover:bg-custom-border text-custom-primary px-4 py-2 rounded flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    <Pencil size={16} />
                                    Edit import
                                </button>
                            )}
                        </div>

                        <div className="hidden sm:block text-right">
                            <div className="text-lg font-semibold mb-1">
                                Total Net:{" "}
                                <span
                                    className={`${
                                        getTotalNet() > 0
                                            ? "text-red-400"
                                            : getTotalNet() < 0
                                              ? "text-red-400"
                                              : "text-green-400"
                                    }`}
                                >
                                    {formatCurrency(getTotalNet())}
                                </span>
                            </div>
                            <div className="text-sm">{getBalanceMessage()}</div>
                        </div>
                    </div>

                    {lastImport && lastImport.groupId === selectedGroupId && (
                        <div className="mb-6 empty:hidden">
                            <MergeLog entries={listEntries(lastImport.review.rows)} />
                        </div>
                    )}

                    {/* Phones: stays in view, so a long list does not hide the balance */}
                    <div
                        className={`sticky bottom-0 -mx-4 px-4 py-3 flex items-center gap-4 bg-custom-background border-t border-custom sm:static sm:mx-0 sm:p-0 sm:justify-center sm:border-0 ${isSubmitting ? 'opacity-50' : ''}`}
                    >
                        <div className="sm:hidden flex-1 min-w-0 text-sm">
                            {players.length > 0 && (
                                <div className="text-custom-secondary">{players.length} {players.length === 1 ? 'player' : 'players'}</div>
                            )}
                            <div className="font-semibold">{getBalanceMessage()}</div>
                        </div>
                        <button
                            onClick={handleCalculate}
                            disabled={!canCalculate() || isSubmitting}
                            className={`flex items-center justify-center gap-2 px-6 py-2.5 sm:px-8 sm:py-3 rounded-lg font-semibold transition-colors ${
                                canCalculate() && !isSubmitting
                                    ? "bg-custom-primary hover:opacity-80 text-white cursor-pointer"
                                    : "bg-gray-600 text-gray-400 cursor-not-allowed"
                            }`}
                        >
                            <Calculator size={20} />
                            {isSubmitting ? "Processing..." : "Calculate"}
                        </button>
                    </div>

                    {selectedGroup && (
                        <div className="mt-4 text-center text-custom-secondary text-sm">
                            Game will be saved to: <span className="text-custom-primary font-medium">{selectedGroup.name}</span>
                        </div>
                    )}
                </div>
            </main>

            <PayoutSummaryModal
                isOpen={showSummary}
                onClose={() => setShowSummary(false)}
                players={players}
                selectedGroup={selectedGroup}
                gameNumber={nextGameNumber}
                isSubmitting={isSubmitting}
                onSubmit={(gameTitle) => {
                    setPendingGameTitle(gameTitle);
                    setShowPasswordModal(true);
                }}
            />

            <ImportScreenshotsModal
                mode={importWindow}
                groupId={selectedGroupId}
                initialReview={importWindow === 'edit' ? lastImport?.review : undefined}
                onClose={() => setImportWindow(null)}
                onFill={fillFromImport}
            />

            <PasswordModal
                isOpen={showPasswordModal}
                onClose={() => setShowPasswordModal(false)}
                allowDiscord
                onSuccess={async (password, notify) => {
                    setShowPasswordModal(false);
                    try {
                        const result = await saveGameToDatabase(pendingGameTitle, password, notify);
                        setShowSummary(false);
                        const savedNumber = result.game?.gameNumber;
                        const messages = [savedNumber ? `Game #${savedNumber} saved successfully!` : 'Game saved successfully!'];
                        if (savedNumber && nextGameNumber && savedNumber !== nextGameNumber) {
                            messages.push(
                                `Another game was saved first, so this is #${savedNumber} and not #${nextGameNumber}. ` +
                                'If you took a screenshot, take a new one from Game History.'
                            );
                        }
                        if (result.discord) messages.push(result.discord);
                        if (result.aliasesSaved === false) messages.push('The PokerNow names were not remembered.');
                        alert(messages.join('\n\n'));
                        setPlayers([]); // Clear the form
                        setLastImport(null);
                        setPendingGameTitle("");
                    } catch (error) {
                        alert('Save unconfirmed. Check Game History and Discord before retrying.');
                        setShowSummary(true); // Keep summary open on error
                    }
                }}
                title="Confirm Submission"
            />
        </div>
    );
}