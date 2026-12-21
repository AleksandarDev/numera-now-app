// What a Connections tile says about an integration. Plain functions over the
// settings and connection responses, so the tests can import them directly.

type DateLike = string | Date | null | undefined;

export type ConnectionStatus =
    /** No credentials saved. */
    | { kind: 'not-set-up' }
    /** Credentials saved, but nothing to sync from yet. */
    | { kind: 'incomplete'; detail: string }
    /** Set up, with syncing turned off. */
    | { kind: 'off' }
    /** Something the user has to fix, like an expired bank connection. */
    | { kind: 'attention'; detail: string }
    | { kind: 'connected'; lastSyncAt: Date | null };

export type BankingSettingsLike = {
    hasSecretId: boolean;
    hasSecretKey: boolean;
    isEnabled: boolean;
    lastSyncAt: DateLike;
};

export type BankConnectionLike = {
    institutionName: string;
    status: string;
    agreementExpiresAt: DateLike;
    accounts: Array<{ lastSyncAt: DateLike }>;
};

export type StripeSettingsLike = {
    hasSecretKey: boolean;
    isEnabled: boolean;
    lastSyncAt: DateLike;
};

const PROBLEM_STATUSES = new Set(['expired', 'revoked', 'suspended', 'error']);
const PROBLEM_LABELS: Record<string, string> = {
    expired: 'access expired',
    revoked: 'access revoked',
    suspended: 'access suspended',
    error: 'connection error',
};

/** Bank access this close to its end date counts as needing attention. */
export const BANK_ACCESS_WARNING_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

const toDate = (value: DateLike) => {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
};

const latest = (dates: Array<Date | null>) =>
    dates.reduce<Date | null>(
        (max, date) => (date && (!max || date > max) ? date : max),
        null,
    );

function bankProblem(connection: BankConnectionLike, now: Date) {
    if (PROBLEM_STATUSES.has(connection.status)) {
        return PROBLEM_LABELS[connection.status];
    }
    if (connection.status !== 'linked') return null;

    const endsAt = toDate(connection.agreementExpiresAt);
    if (!endsAt) return null;
    const daysLeft = Math.ceil((endsAt.getTime() - now.getTime()) / DAY_MS);
    if (daysLeft <= 0) return PROBLEM_LABELS.expired;
    if (daysLeft <= BANK_ACCESS_WARNING_DAYS) {
        return `access ends in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`;
    }
    return null;
}

export function getBankingStatus(
    settings: BankingSettingsLike | null | undefined,
    connections: BankConnectionLike[],
    now: Date = new Date(),
): ConnectionStatus {
    if (!settings?.hasSecretId || !settings.hasSecretKey) {
        return { kind: 'not-set-up' };
    }

    const problems = connections.flatMap((connection) => {
        const problem = bankProblem(connection, now);
        return problem ? [{ name: connection.institutionName, problem }] : [];
    });
    if (problems.length === 1) {
        const [{ name, problem }] = problems;
        return { kind: 'attention', detail: `${name}: ${problem}` };
    }
    if (problems.length > 1) {
        return {
            kind: 'attention',
            detail: `${problems.length} bank connections need reconnecting`,
        };
    }

    if (!settings.isEnabled) return { kind: 'off' };

    const linked = connections.filter((c) => c.status === 'linked');
    if (linked.length === 0) {
        return { kind: 'incomplete', detail: 'No bank linked yet' };
    }

    return {
        kind: 'connected',
        lastSyncAt:
            toDate(settings.lastSyncAt) ??
            latest(
                linked.flatMap((c) =>
                    c.accounts.map((a) => toDate(a.lastSyncAt)),
                ),
            ),
    };
}

export function getStripeStatus(
    settings: StripeSettingsLike | null | undefined,
): ConnectionStatus {
    if (!settings?.hasSecretKey) return { kind: 'not-set-up' };
    if (!settings.isEnabled) return { kind: 'off' };
    return { kind: 'connected', lastSyncAt: toDate(settings.lastSyncAt) };
}
