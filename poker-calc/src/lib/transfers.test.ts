import { describe, expect, it } from 'vitest';
import { groupByReceiver } from './transfers';

describe('groupByReceiver', () => {
    it('groups payments by receiver and adds them up', () => {
        const groups = groupByReceiver([
            { from: 'Ann', to: 'Bo', amount: 24.91 },
            { from: 'Cy', to: 'Bo', amount: 161.22 },
            { from: 'Cy', to: 'Di', amount: 13.78 },
        ]);
        expect(groups.map(({ to, total, transfers }) => [to, total, transfers.length])).toEqual([
            ['Bo', 186.13, 2],
            ['Di', 13.78, 1],
        ]);
    });

    it('joins payments to one receiver that are not next to each other', () => {
        const groups = groupByReceiver([
            { from: 'Ann', to: 'Bo', amount: 0.1 },
            { from: 'Ann', to: 'Di', amount: 5 },
            { from: 'Cy', to: 'Bo', amount: 0.2 },
        ]);
        expect(groups.map(({ to, total }) => [to, total])).toEqual([['Bo', 0.3], ['Di', 5]]);
    });
});
