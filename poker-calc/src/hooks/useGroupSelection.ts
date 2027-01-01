// src/hooks/useGroupSelection.ts
import { useState, useEffect } from 'react';
import { Group } from '@/types/player';

interface UseGroupSelectionReturn {
    groups: Group[];
    selectedGroupId: string | null;
    selectedGroup: Group | null;
    setSelectedGroupId: (groupId: string | null) => void;
    loading: boolean;
    error: string | null;
    refreshGroups: () => Promise<void>;
}

export function useGroupSelection(): UseGroupSelectionReturn {
    const [groups, setGroups] = useState<Group[]>([]);
    const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    // Fetch groups
    const fetchGroups = async () => {
        try {
            setLoading(true);
            setError(null);
            
            const response = await fetch('/api/groups?includeStats=true');
            if (!response.ok) {
                throw new Error('Failed to fetch groups');
            }
            
            const data = await response.json();
            const fetchedGroups = data.groups || [];
            setGroups(fetchedGroups);
            
            setSelectedGroupId(current => current ?? fetchedGroups[0]?._id ?? null);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'An error occurred');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchGroups();
    }, []);

    // Find selected group object
    const selectedGroup = selectedGroupId ? groups.find(g => g._id === selectedGroupId) || null : null;

    return {
        groups,
        selectedGroupId,
        selectedGroup,
        setSelectedGroupId,
        loading,
        error,
        refreshGroups: fetchGroups
    };
}