import { describe, expect, it } from 'vitest';
import { numberGames } from './gameNumbers';

const game = (_id: string, day: number, gameNumber?: number) => ({
    _id,
    gameNumber,
    createdAt: new Date(2026, 0, day),
});

describe('numberGames', () => {
    it('starts at 1', () => {
        expect(numberGames([]).next).toBe(1);
    });

    it('numbers older games by date, whatever order they come in', () => {
        const { numbers, next } = numberGames([game('c', 3), game('a', 1), game('b', 2)]);
        expect(Object.fromEntries(numbers)).toEqual({ a: 1, b: 2, c: 3 });
        expect(next).toBe(4);
    });

    it('keeps saved numbers and leaves a gap where a game was deleted', () => {
        const { numbers, next } = numberGames([game('a', 1, 1), game('c', 3, 3)]);
        expect(Object.fromEntries(numbers)).toEqual({ a: 1, c: 3 });
        expect(next).toBe(4);
    });

    it('never gives an unnumbered game a number that is already saved', () => {
        const { numbers, next } = numberGames([game('old', 1), game('a', 2, 1), game('b', 3, 2)]);
        expect(Object.fromEntries(numbers)).toEqual({ old: 3, a: 1, b: 2 });
        expect(next).toBe(4);
    });
});
