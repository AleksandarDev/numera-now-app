import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    getPeriodBounds,
    getPeriodDays,
    isInPeriod,
    periodsOverlap,
    toPeriodDate,
} from '../lib/accounting-period-days.ts';

const period = (startDate, endDate) => ({
    startDate: new Date(startDate),
    endDate: new Date(endDate),
});

for (const [zone, date] of [
    ['UTC', '2025-07-01T00:00:00.000Z'],
    ['Zagreb, summer time', '2025-06-30T22:00:00.000Z'],
    ['Zagreb, standard time', '2025-06-30T23:00:00.000Z'],
    ['Kolkata, a half-hour offset', '2025-06-30T18:30:00.000Z'],
    ['Auckland, standard time', '2025-06-30T12:00:00.000Z'],
    ['New York', '2025-07-01T04:00:00.000Z'],
    ['Honolulu', '2025-07-01T10:00:00.000Z'],
]) {
    test(`midnight in ${zone} stands for its own day`, () => {
        assert.equal(
            toPeriodDate(new Date(date)).toISOString(),
            '2025-07-01T00:00:00.000Z',
        );
    });
}

test('a period from winter to summer time keeps both its days', () => {
    // 1 January to 30 June, picked in Zagreb.
    const half = period('2024-12-31T23:00:00.000Z', '2025-06-29T22:00:00.000Z');
    assert.deepEqual(getPeriodDays(half), {
        from: '2025-01-01',
        to: '2025-06-30',
    });
    const { start, before } = getPeriodBounds(half);
    assert.equal(start.toISOString(), '2025-01-01T00:00:00.000Z');
    assert.equal(before.toISOString(), '2025-07-01T00:00:00.000Z');
});

test('a period of one day covers that day', () => {
    const day = period('2025-12-31', '2025-12-31');
    assert.ok(isInPeriod(new Date('2025-12-31T00:00:00.000Z'), day));
    assert.ok(isInPeriod(new Date('2025-12-31T23:59:59.999Z'), day));
    assert.ok(!isInPeriod(new Date('2025-12-30T23:59:59.999Z'), day));
    assert.ok(!isInPeriod(new Date('2026-01-01T00:00:00.000Z'), day));
});

test('periods overlap when they share a day, however each is stored', () => {
    const stored = period(
        '2024-12-31T23:00:00.000Z',
        '2025-12-30T23:00:00.000Z',
    );
    for (const [other, overlaps] of [
        [period('2026-01-01', '2026-12-31'), false],
        [period('2024-01-01', '2024-12-31'), false],
        [period('2025-12-31', '2026-12-31'), true],
        [period('2024-01-01', '2025-01-01'), true],
        [period('2025-05-01', '2025-05-31'), true],
        [period('2024-01-01', '2026-12-31'), true],
    ]) {
        assert.equal(periodsOverlap(stored, other), overlaps);
        assert.equal(periodsOverlap(other, stored), overlaps);
    }
});
