import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    getBankingStatus,
    getStripeStatus,
} from '../features/settings/connection-status.ts';

const now = new Date('2026-06-15T12:00:00Z');
const inDays = (days) =>
    new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();

const bankSettings = (overrides = {}) => ({
    hasSecretId: true,
    hasSecretKey: true,
    isEnabled: true,
    lastSyncAt: null,
    ...overrides,
});

const connection = (overrides = {}) => ({
    institutionName: 'Erste',
    status: 'linked',
    agreementExpiresAt: inDays(60),
    accounts: [],
    ...overrides,
});

test('banking without credentials is not set up', () => {
    assert.deepEqual(getBankingStatus(undefined, [], now), {
        kind: 'not-set-up',
    });
    assert.deepEqual(
        getBankingStatus(bankSettings({ hasSecretKey: false }), [], now),
        { kind: 'not-set-up' },
    );
});

test('banking with credentials but no bank is incomplete', () => {
    assert.deepEqual(getBankingStatus(bankSettings(), [], now), {
        kind: 'incomplete',
        detail: 'No bank linked yet',
    });
    assert.equal(
        getBankingStatus(
            bankSettings(),
            [connection({ status: 'pending' })],
            now,
        ).kind,
        'incomplete',
    );
});

test('a linked bank is connected, with the last sync', () => {
    const lastSyncAt = '2026-06-15T10:00:00Z';
    assert.deepEqual(
        getBankingStatus(bankSettings({ lastSyncAt }), [connection()], now),
        { kind: 'connected', lastSyncAt: new Date(lastSyncAt) },
    );
});

test('without a global sync time, the newest account sync is used', () => {
    const status = getBankingStatus(
        bankSettings(),
        [
            connection({
                accounts: [
                    { lastSyncAt: '2026-06-10T00:00:00Z' },
                    { lastSyncAt: '2026-06-14T00:00:00Z' },
                    { lastSyncAt: null },
                ],
            }),
        ],
        now,
    );
    assert.deepEqual(status, {
        kind: 'connected',
        lastSyncAt: new Date('2026-06-14T00:00:00Z'),
    });
});

test('expired or broken connections need attention', () => {
    for (const [status, words] of [
        ['expired', 'access expired'],
        ['revoked', 'access revoked'],
        ['suspended', 'access suspended'],
        ['error', 'connection error'],
    ]) {
        assert.deepEqual(
            getBankingStatus(bankSettings(), [connection({ status })], now),
            { kind: 'attention', detail: `Erste: ${words}` },
        );
    }
});

test('a linked bank past its access date needs attention', () => {
    assert.deepEqual(
        getBankingStatus(
            bankSettings(),
            [connection({ agreementExpiresAt: inDays(-1) })],
            now,
        ),
        { kind: 'attention', detail: 'Erste: access expired' },
    );
});

test('access ending within a week needs attention', () => {
    assert.deepEqual(
        getBankingStatus(
            bankSettings(),
            [connection({ agreementExpiresAt: inDays(3) })],
            now,
        ),
        { kind: 'attention', detail: 'Erste: access ends in 3 days' },
    );
    assert.equal(
        getBankingStatus(
            bankSettings(),
            [connection({ agreementExpiresAt: inDays(8) })],
            now,
        ).kind,
        'connected',
    );
});

test('several problems are counted', () => {
    assert.deepEqual(
        getBankingStatus(
            bankSettings(),
            [
                connection({ status: 'expired' }),
                connection({ institutionName: 'PBZ', status: 'error' }),
                connection(),
            ],
            now,
        ),
        { kind: 'attention', detail: '2 bank connections need reconnecting' },
    );
});

test('problems outrank a turned-off integration', () => {
    assert.equal(
        getBankingStatus(
            bankSettings({ isEnabled: false }),
            [connection({ status: 'expired' })],
            now,
        ).kind,
        'attention',
    );
    assert.deepEqual(
        getBankingStatus(
            bankSettings({ isEnabled: false }),
            [connection()],
            now,
        ),
        { kind: 'off' },
    );
});

test('stripe status follows its key and toggle', () => {
    assert.deepEqual(getStripeStatus(undefined), { kind: 'not-set-up' });
    assert.deepEqual(
        getStripeStatus({
            hasSecretKey: true,
            isEnabled: false,
            lastSyncAt: null,
        }),
        { kind: 'off' },
    );
    assert.deepEqual(
        getStripeStatus({
            hasSecretKey: true,
            isEnabled: true,
            lastSyncAt: '2026-06-15T09:00:00Z',
        }),
        { kind: 'connected', lastSyncAt: new Date('2026-06-15T09:00:00Z') },
    );
});
