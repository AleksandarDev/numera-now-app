/**
 * The setup checklist on the dashboard: which steps are done, worked out
 * from the books themselves, and whether the card shows at all. Pure, with
 * no `@/` imports, so `node --test` can load it.
 */

export const ONBOARDING_STEP_IDS = [
    'mode',
    'accounts',
    'transactions',
    'document-types',
    'connection',
] as const;

export type OnboardingStepId = (typeof ONBOARDING_STEP_IDS)[number];

/**
 * When the checklist arrived. A workspace that already had books by then was
 * set up without it, so it never sees the card.
 */
export const ONBOARDING_LAUNCHED_AT = new Date('2026-12-23T00:00:00Z');

/** The document types most businesses keep, in the order they're added. */
export const USUAL_DOCUMENT_TYPES = [
    'Invoice',
    'Receipt',
    'Contract',
    'Bank statement',
] as const;

export type OnboardingFacts = {
    doubleEntryMode: boolean;
    bookkeepingModeConfirmedAt: Date | null;
    onboardingDismissedAt: Date | null;
    /** Accounts the user made or imported, without system accounts. */
    accountCount: number;
    /** Transactions that aren't deleted. */
    transactionCount: number;
    documentTypeCount: number;
    /** A bank that was linked at least once, also when access has ended. */
    hasBankConnection: boolean;
    hasStripeConnection: boolean;
    /** The earliest sign of anyone keeping books here. */
    firstActivityAt: Date | null;
};

export type OnboardingState = {
    steps: { id: OnboardingStepId; done: boolean }[];
    doneCount: number;
    /** Had accounts and transactions before the checklist existed. */
    isEstablished: boolean;
    /** Whether the dashboard shows the card. */
    isVisible: boolean;
};

export function getOnboardingState(facts: OnboardingFacts): OnboardingState {
    const done: Record<OnboardingStepId, boolean> = {
        // Double entry is off by default, so having it on is a choice made.
        mode:
            facts.bookkeepingModeConfirmedAt !== null || facts.doubleEntryMode,
        accounts: facts.accountCount > 0,
        transactions: facts.transactionCount > 0,
        'document-types': facts.documentTypeCount > 0,
        connection: facts.hasBankConnection || facts.hasStripeConnection,
    };
    const steps = ONBOARDING_STEP_IDS.map((id) => ({ id, done: done[id] }));
    const doneCount = steps.filter((step) => step.done).length;

    const isEstablished =
        done.accounts &&
        done.transactions &&
        facts.firstActivityAt !== null &&
        facts.firstActivityAt < ONBOARDING_LAUNCHED_AT;

    return {
        steps,
        doneCount,
        isEstablished,
        isVisible:
            facts.onboardingDismissedAt === null &&
            doneCount < steps.length &&
            !isEstablished,
    };
}

/** The usual document types that aren't there yet, whatever their case. */
export function missingDocumentTypes(existing: readonly string[]): string[] {
    const names = new Set(existing.map((name) => name.trim().toLowerCase()));
    return USUAL_DOCUMENT_TYPES.filter(
        (name) => !names.has(name.toLowerCase()),
    );
}
