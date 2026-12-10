import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    addDays,
    dayToLocalDate,
    describeFallback,
    findMatchingPreset,
    formatDay,
    formatDayLong,
    formatPeriodLabel,
    isPeriodPresetKey,
    localDateToDay,
    normalizeRange,
    PERIOD_PRESETS,
    parseDay,
    resolveDefaultPeriod,
    resolvePreset,
    shiftPeriod,
    startOfWeek,
    todayFrom,
} from '../lib/period.ts';

// Local-time constructor so `todayFrom` reads 10 Dec 2026 in any time zone.
const NOW = new Date(2026, 11, 10, 15, 30);

test('parseDay reads yyyy-MM-dd as UTC midnight and rejects anything else', () => {
    assert.equal(
        parseDay('2026-03-05')?.toISOString(),
        '2026-03-05T00:00:00.000Z',
    );
    assert.equal(
        parseDay('2024-02-29')?.toISOString(),
        '2024-02-29T00:00:00.000Z',
    );
    assert.equal(parseDay('2025-02-29'), null);
    assert.equal(parseDay('2026-13-01'), null);
    assert.equal(parseDay('2026-3-5'), null);
    assert.equal(parseDay('2026-03-05T10:00:00Z'), null);
    assert.equal(parseDay(''), null);
    assert.equal(parseDay(null), null);
    assert.equal(parseDay(undefined), null);
});

test('formatDay writes the UTC calendar day', () => {
    assert.equal(formatDay(new Date(Date.UTC(2026, 0, 9))), '2026-01-09');
    assert.equal(formatDay(new Date('2025-12-31T23:59:59.999Z')), '2025-12-31');
    assert.equal(formatDay(parseDay('2026-07-04')), '2026-07-04');
});

test('todayFrom and the local-date helpers use the local calendar day', () => {
    assert.equal(todayFrom(NOW), '2026-12-10');
    assert.equal(todayFrom(new Date(2026, 0, 1, 0, 0)), '2026-01-01');
    assert.equal(todayFrom(new Date(2025, 11, 31, 23, 59)), '2025-12-31');

    const local = dayToLocalDate('2026-03-29');
    assert.equal(local.getFullYear(), 2026);
    assert.equal(local.getMonth(), 2);
    assert.equal(local.getDate(), 29);
    assert.equal(localDateToDay(local), '2026-03-29');
});

test('addDays crosses month, year and leap-day boundaries', () => {
    assert.equal(addDays('2026-01-31', 1), '2026-02-01');
    assert.equal(addDays('2026-01-01', -1), '2025-12-31');
    assert.equal(addDays('2024-02-28', 1), '2024-02-29');
    assert.equal(addDays('2026-03-28', 2), '2026-03-30');
});

test('startOfWeek starts on Monday', () => {
    assert.equal(startOfWeek('2026-12-10'), '2026-12-07'); // Thursday
    assert.equal(startOfWeek('2026-12-07'), '2026-12-07'); // Monday
    assert.equal(startOfWeek('2026-12-13'), '2026-12-07'); // Sunday
    assert.equal(startOfWeek('2026-01-01'), '2025-12-29');
});

test('presets resolve relative to today', () => {
    const today = todayFrom(NOW);
    const resolved = Object.fromEntries(
        PERIOD_PRESETS.map((preset) => [
            preset.key,
            resolvePreset(preset.key, today),
        ]),
    );

    assert.deepEqual(resolved, {
        'this-week': { from: '2026-12-07', to: '2026-12-10' },
        'this-month': { from: '2026-12-01', to: '2026-12-10' },
        'last-30-days': { from: '2026-11-11', to: '2026-12-10' },
        'last-month': { from: '2026-11-01', to: '2026-11-30' },
        'this-year': { from: '2026-01-01', to: '2026-12-10' },
        'last-365-days': { from: '2025-12-11', to: '2026-12-10' },
        'last-year': { from: '2025-01-01', to: '2025-12-31' },
    });
});

test('last month in January is December of the previous year', () => {
    assert.deepEqual(resolvePreset('last-month', '2026-01-15'), {
        from: '2025-12-01',
        to: '2025-12-31',
    });
    assert.deepEqual(resolvePreset('last-month', '2024-03-31'), {
        from: '2024-02-01',
        to: '2024-02-29',
    });
});

test('preset keys are unique and recognised', () => {
    const keys = PERIOD_PRESETS.map((preset) => preset.key);
    assert.equal(new Set(keys).size, keys.length);
    assert.equal(keys.length, 7);
    for (const key of keys) assert.equal(isPeriodPresetKey(key), true);
    assert.equal(isPeriodPresetKey('all-time'), false);
    assert.equal(isPeriodPresetKey(undefined), false);
});

test('findMatchingPreset finds the preset that resolves to a range today', () => {
    const today = '2026-12-10';
    assert.equal(
        findMatchingPreset({ from: '2025-01-01', to: '2025-12-31' }, today),
        'last-year',
    );
    assert.equal(
        findMatchingPreset({ from: '2026-01-01', to: '2026-12-10' }, today),
        'this-year',
    );
    assert.equal(
        findMatchingPreset({ from: '2026-02-01', to: '2026-02-28' }, today),
        null,
    );
});

test('default period is the current year when it has transactions', () => {
    assert.deepEqual(resolveDefaultPeriod(NOW, '2026-01-01'), {
        from: '2026-01-01',
        to: '2026-12-10',
        reason: 'current-year',
        year: 2026,
        currentYear: 2026,
        latest: '2026-01-01',
    });
    assert.equal(
        resolveDefaultPeriod(NOW, '2026-12-09').reason,
        'current-year',
    );
});

test('default period counts future-dated transactions as current-year activity', () => {
    const period = resolveDefaultPeriod(NOW, '2027-02-01');
    assert.equal(period.reason, 'current-year');
    assert.equal(period.from, '2026-01-01');
    assert.equal(period.to, '2026-12-10');
});

test('default period falls back to the full year of the latest transaction', () => {
    assert.deepEqual(resolveDefaultPeriod(NOW, '2025-12-31'), {
        from: '2025-01-01',
        to: '2025-12-31',
        reason: 'fallback',
        year: 2025,
        currentYear: 2026,
        latest: '2025-12-31',
    });

    const older = resolveDefaultPeriod(NOW, '2023-11-03');
    assert.equal(older.reason, 'fallback');
    assert.equal(older.from, '2023-01-01');
    assert.equal(older.to, '2023-12-31');
});

test('default period is the current year without transactions or with a bad date', () => {
    for (const latest of [null, undefined, '', 'not-a-date']) {
        const period = resolveDefaultPeriod(NOW, latest);
        assert.equal(period.reason, 'current-year');
        assert.equal(period.from, '2026-01-01');
        assert.equal(period.to, '2026-12-10');
        assert.equal(period.latest, null);
    }
});

test('default period follows the local day on 1 January', () => {
    const period = resolveDefaultPeriod(
        new Date(2027, 0, 1, 0, 5),
        '2026-12-31',
    );
    assert.equal(period.reason, 'fallback');
    assert.equal(period.from, '2026-01-01');
    assert.equal(period.to, '2026-12-31');
    assert.equal(period.currentYear, 2027);
});

test('describeFallback writes the note only for a fallback', () => {
    assert.equal(
        describeFallback(resolveDefaultPeriod(NOW, '2025-11-03')),
        'No activity in 2026 · showing 2025 (latest 3 Nov 2025)',
    );
    assert.equal(
        describeFallback(resolveDefaultPeriod(NOW, '2026-03-01')),
        null,
    );
    assert.equal(describeFallback(resolveDefaultPeriod(NOW, null)), null);
});

test('normalizeRange validates both days and orders them', () => {
    assert.deepEqual(normalizeRange('2026-01-01', '2026-02-01'), {
        from: '2026-01-01',
        to: '2026-02-01',
    });
    assert.deepEqual(normalizeRange('2026-02-01', '2026-01-01'), {
        from: '2026-01-01',
        to: '2026-02-01',
    });
    assert.equal(normalizeRange('2026-01-01', null), null);
    assert.equal(normalizeRange(null, '2026-01-01'), null);
    assert.equal(normalizeRange('2026-01-01', '2026-02-30'), null);
});

test('shiftPeriod steps whole months and years by calendar', () => {
    assert.deepEqual(
        shiftPeriod({ from: '2025-01-01', to: '2025-12-31' }, -1),
        {
            from: '2024-01-01',
            to: '2024-12-31',
        },
    );
    assert.deepEqual(shiftPeriod({ from: '2025-01-01', to: '2025-12-31' }, 1), {
        from: '2026-01-01',
        to: '2026-12-31',
    });
    assert.deepEqual(shiftPeriod({ from: '2026-01-01', to: '2026-01-31' }, 1), {
        from: '2026-02-01',
        to: '2026-02-28',
    });
    assert.deepEqual(
        shiftPeriod({ from: '2026-03-01', to: '2026-03-31' }, -1),
        {
            from: '2026-02-01',
            to: '2026-02-28',
        },
    );
    assert.deepEqual(shiftPeriod({ from: '2026-01-01', to: '2026-03-31' }, 1), {
        from: '2026-04-01',
        to: '2026-06-30',
    });
});

test('shiftPeriod steps other ranges by their length in days', () => {
    assert.deepEqual(
        shiftPeriod({ from: '2026-12-07', to: '2026-12-13' }, -1),
        {
            from: '2026-11-30',
            to: '2026-12-06',
        },
    );
    assert.deepEqual(shiftPeriod({ from: '2026-12-07', to: '2026-12-13' }, 1), {
        from: '2026-12-14',
        to: '2026-12-20',
    });
    assert.deepEqual(shiftPeriod({ from: '2026-03-10', to: '2026-03-10' }, 1), {
        from: '2026-03-11',
        to: '2026-03-11',
    });
});

test('formatPeriodLabel shows the year once, or on both ends across years', () => {
    assert.equal(
        formatPeriodLabel({ from: '2025-01-01', to: '2025-12-31' }),
        'Jan 01 – Dec 31, 2025',
    );
    assert.equal(
        formatPeriodLabel({ from: '2025-12-01', to: '2026-01-31' }),
        'Dec 01, 2025 – Jan 31, 2026',
    );
    assert.equal(
        formatPeriodLabel({ from: '2026-03-05', to: '2026-03-05' }),
        'Mar 05, 2026',
    );
});

test('formatDayLong drops the leading zero of the day', () => {
    assert.equal(formatDayLong('2025-11-03'), '3 Nov 2025');
    assert.equal(formatDayLong('2026-12-25'), '25 Dec 2026');
});
