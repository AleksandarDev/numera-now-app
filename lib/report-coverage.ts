export type CoverageAccount = {
    id: string;
    code: string | null;
    accountClass: string | null;
    isOpen: boolean;
    isReadOnly: boolean;
};

export type ReportExclusionReason = 'no-class' | 'no-group';

/**
 * Financial reports only add up top-level (one-character code) read-only
 * group accounts that are open, and each group only sums its direct
 * children. A postable account therefore reaches the report totals only if
 * every shorter prefix of its code is a read-only group in the report.
 */
export function isRolledIntoReportTotals(
    account: Pick<CoverageAccount, 'code'>,
    groupsByCode: ReadonlyMap<string, Pick<CoverageAccount, 'isOpen'>>,
): boolean {
    const code = account.code;
    if (!code || code.length < 2) return false;

    for (let length = code.length - 1; length >= 1; length--) {
        const group = groupsByCode.get(code.slice(0, length));
        if (!group) return false;
        if (length === 1 && !group.isOpen) return false;
    }

    return true;
}

/**
 * Postable accounts that a report silently leaves out: accounts without a
 * class (no report can place them) and accounts of the report's classes
 * that are not under a top-level group account.
 */
export function findAccountsOutsideReport<T extends CoverageAccount>(
    accounts: readonly T[],
    reportClasses: readonly string[],
): { account: T; reason: ReportExclusionReason }[] {
    const groupsByCode = new Map<string, T>();
    for (const account of accounts) {
        if (
            account.isReadOnly &&
            account.code &&
            account.accountClass &&
            reportClasses.includes(account.accountClass)
        ) {
            groupsByCode.set(account.code, account);
        }
    }

    const excluded: { account: T; reason: ReportExclusionReason }[] = [];
    for (const account of accounts) {
        if (account.isReadOnly) continue;

        if (!account.accountClass) {
            excluded.push({ account, reason: 'no-class' });
        } else if (
            reportClasses.includes(account.accountClass) &&
            !isRolledIntoReportTotals(account, groupsByCode)
        ) {
            excluded.push({ account, reason: 'no-group' });
        }
    }

    return excluded;
}
