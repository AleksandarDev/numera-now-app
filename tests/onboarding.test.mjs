import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    getOnboardingState,
    missingDocumentTypes,
    ONBOARDING_LAUNCHED_AT,
    ONBOARDING_STEP_IDS,
} from '../lib/onboarding.ts';

const AFTER = new Date(ONBOARDING_LAUNCHED_AT.getTime() + 60_000);
const BEFORE = new Date(ONBOARDING_LAUNCHED_AT.getTime() - 60_000);

const facts = (overrides = {}) => ({
    doubleEntryMode: false,
    bookkeepingModeConfirmedAt: null,
    onboardingDismissedAt: null,
    accountCount: 0,
    transactionCount: 0,
    documentTypeCount: 0,
    hasBankConnection: false,
    hasStripeConnection: false,
    firstActivityAt: null,
    ...overrides,
});

const doneSteps = (overrides) =>
    getOnboardingState(facts(overrides))
        .steps.filter((step) => step.done)
        .map((step) => step.id);

const everything = {
    bookkeepingModeConfirmedAt: AFTER,
    accountCount: 1,
    transactionCount: 1,
    documentTypeCount: 1,
    hasBankConnection: true,
    firstActivityAt: AFTER,
};

test('a new workspace sees all five steps, in order, none done', () => {
    const state = getOnboardingState(facts());
    assert.deepEqual(
        state.steps.map((step) => step.id),
        [...ONBOARDING_STEP_IDS],
    );
    assert.equal(state.doneCount, 0);
    assert.equal(state.isVisible, true);
    assert.equal(state.isEstablished, false);
});

test('each step ticks from its own fact', () => {
    assert.deepEqual(doneSteps({ bookkeepingModeConfirmedAt: AFTER }), [
        'mode',
    ]);
    assert.deepEqual(doneSteps({ accountCount: 3 }), ['accounts']);
    assert.deepEqual(doneSteps({ transactionCount: 1 }), ['transactions']);
    assert.deepEqual(doneSteps({ documentTypeCount: 1 }), ['document-types']);
    assert.deepEqual(doneSteps({ hasBankConnection: true }), ['connection']);
    assert.deepEqual(doneSteps({ hasStripeConnection: true }), ['connection']);
});

test('double entry counts as chosen; the default single entry does not', () => {
    assert.deepEqual(doneSteps({ doubleEntryMode: true }), ['mode']);
    assert.deepEqual(doneSteps({ doubleEntryMode: false }), []);
});

test('the card goes when every step is done, or when dismissed', () => {
    const state = getOnboardingState(facts(everything));
    assert.equal(state.doneCount, 5);
    assert.equal(state.isVisible, false);

    const oneLeft = facts({ ...everything, hasBankConnection: false });
    assert.equal(getOnboardingState(oneLeft).isVisible, true);
    assert.equal(
        getOnboardingState({ ...oneLeft, onboardingDismissedAt: AFTER })
            .isVisible,
        false,
    );
});

test('books kept before the checklist existed never see it', () => {
    const books = { accountCount: 4, transactionCount: 20 };

    const established = getOnboardingState(
        facts({ ...books, firstActivityAt: BEFORE }),
    );
    assert.equal(established.isEstablished, true);
    assert.equal(established.isVisible, false);
    // The steps still say what is so.
    assert.equal(established.doneCount, 2);

    // The same books started afterwards are still being set up.
    for (const firstActivityAt of [ONBOARDING_LAUNCHED_AT, AFTER, null]) {
        const state = getOnboardingState(facts({ ...books, firstActivityAt }));
        assert.equal(state.isEstablished, false);
        assert.equal(state.isVisible, true);
    }
});

test('an old workspace without books still gets the checklist', () => {
    for (const started of [{ accountCount: 4 }, { transactionCount: 2 }, {}]) {
        const state = getOnboardingState(
            facts({ ...started, firstActivityAt: BEFORE }),
        );
        assert.equal(state.isVisible, true);
    }
});

test('missingDocumentTypes skips the ones there, whatever their case', () => {
    assert.deepEqual(missingDocumentTypes([]), [
        'Invoice',
        'Receipt',
        'Contract',
        'Bank statement',
    ]);
    assert.deepEqual(
        missingDocumentTypes([' invoice ', 'BANK STATEMENT', 'Payslip']),
        ['Receipt', 'Contract'],
    );
});
