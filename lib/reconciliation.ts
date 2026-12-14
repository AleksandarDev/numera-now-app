import {
    aliasedTable,
    and,
    count,
    eq,
    exists,
    inArray,
    isNull,
    or,
} from 'drizzle-orm';
import { db } from '@/db/drizzle';
import {
    accounts,
    documents,
    documentTransactionLinks,
    settings,
    transactions,
} from '@/db/schema';
import { getDocumentRequirement } from '@/lib/document-requirements';

export type ReconciliationCondition =
    | 'hasReceipt'
    | 'isReviewed'
    | 'isApproved';

/**
 * Conditions the app can check. Settings may still list isReviewed and
 * isApproved, but transactions have no review or approval field yet, so
 * they're skipped rather than blocking reconciliation forever.
 */
const CHECKED_CONDITIONS: readonly ReconciliationCondition[] = ['hasReceipt'];

const parseConditions = (value: string | null | undefined) =>
    (JSON.parse(value || '[]') as ReconciliationCondition[]).filter(
        (condition) => CHECKED_CONDITIONS.includes(condition),
    );

const hasTransactionAccess = async (
    transactionId: string,
    userId: string,
): Promise<boolean> => {
    const creditAccounts = aliasedTable(accounts, 'creditAccounts');
    const debitAccounts = aliasedTable(accounts, 'debitAccounts');
    const [transaction] = await db
        .select({ id: transactions.id })
        .from(transactions)
        .leftJoin(accounts, eq(transactions.accountId, accounts.id))
        .leftJoin(
            creditAccounts,
            eq(transactions.creditAccountId, creditAccounts.id),
        )
        .leftJoin(
            debitAccounts,
            eq(transactions.debitAccountId, debitAccounts.id),
        )
        .where(
            and(
                eq(transactions.id, transactionId),
                or(
                    eq(accounts.userId, userId),
                    eq(creditAccounts.userId, userId),
                    eq(debitAccounts.userId, userId),
                    and(
                        isNull(transactions.accountId),
                        isNull(transactions.creditAccountId),
                        isNull(transactions.debitAccountId),
                        eq(transactions.statusChangedBy, userId),
                    ),
                ),
                isNull(transactions.deletedAt),
            ),
        );

    return Boolean(transaction);
};

const getTransactionDocumentTargetIds = async (
    transactionId: string,
    userId: string,
) => {
    const [transaction] = await db
        .select({
            id: transactions.id,
            splitGroupId: transactions.splitGroupId,
        })
        .from(transactions)
        .where(
            and(
                eq(transactions.id, transactionId),
                isNull(transactions.deletedAt),
            ),
        );

    if (!transaction?.splitGroupId) {
        return [transactionId];
    }

    const creditAccounts = aliasedTable(accounts, 'documentCreditAccounts');
    const debitAccounts = aliasedTable(accounts, 'documentDebitAccounts');

    const splitGroupMembers = await db
        .select({ id: transactions.id })
        .from(transactions)
        .leftJoin(accounts, eq(transactions.accountId, accounts.id))
        .leftJoin(
            creditAccounts,
            eq(transactions.creditAccountId, creditAccounts.id),
        )
        .leftJoin(
            debitAccounts,
            eq(transactions.debitAccountId, debitAccounts.id),
        )
        .where(
            and(
                eq(transactions.splitGroupId, transaction.splitGroupId),
                or(
                    eq(accounts.userId, userId),
                    eq(creditAccounts.userId, userId),
                    eq(debitAccounts.userId, userId),
                    and(
                        isNull(transactions.accountId),
                        isNull(transactions.creditAccountId),
                        isNull(transactions.debitAccountId),
                        eq(transactions.statusChangedBy, userId),
                    ),
                ),
                isNull(transactions.deletedAt),
            ),
        );

    return splitGroupMembers.length > 0
        ? splitGroupMembers.map((member) => member.id)
        : [transaction.id];
};

const hasReceipt = async (transactionId: string, userId: string) => {
    const documentTargetIds = await getTransactionDocumentTargetIds(
        transactionId,
        userId,
    );
    const [docCount] = await db
        .select({ count: count() })
        .from(documents)
        .where(
            and(
                inArray(documents.transactionId, documentTargetIds),
                eq(documents.isDeleted, false),
            ),
        );

    if (docCount.count > 0) return true;

    const [linkedDocCount] = await db
        .select({ count: count() })
        .from(documentTransactionLinks)
        .innerJoin(
            documents,
            eq(documentTransactionLinks.documentId, documents.id),
        )
        .where(
            and(
                inArray(
                    documentTransactionLinks.transactionId,
                    documentTargetIds,
                ),
                eq(documents.isDeleted, false),
            ),
        );

    return linkedDocCount.count > 0;
};

/**
 * Check if a transaction meets the reconciliation conditions
 */
export async function isTransactionReconciled(
    transactionId: string,
    userId: string,
): Promise<boolean> {
    const status = await getReconciliationStatus(transactionId, userId);
    return status.isReconciled;
}

/**
 * Check if all child transactions in a split group are reconciled
 */
export async function areSplitTransactionsReconciled(
    splitGroupId: string,
    userId: string,
): Promise<boolean> {
    // Get all child transactions in the group
    const childTransactions = await db
        .select({ id: transactions.id })
        .from(transactions)
        .where(
            and(
                eq(transactions.splitGroupId, splitGroupId),
                eq(transactions.splitType, 'child'),
                isNull(transactions.deletedAt),
            ),
        );

    // Check if all are reconciled
    for (const tx of childTransactions) {
        const reconciled = await isTransactionReconciled(tx.id, userId);
        if (!reconciled) return false;
    }

    return true;
}

/**
 * Get reconciliation status details for a transaction
 */
export async function getReconciliationStatus(
    transactionId: string,
    userId: string,
): Promise<{
    isReconciled: boolean;
    requiredDocuments?: {
        attachedTypes: number;
        neededTypes: number;
        requiredTypes: number;
        met: boolean;
    };
    conditions: {
        name: ReconciliationCondition;
        met: boolean;
    }[];
}> {
    const canAccess = await hasTransactionAccess(transactionId, userId);

    if (!canAccess) {
        return {
            isReconciled: false,
            conditions: [],
        };
    }

    // No settings row means nothing is required yet.
    const [userSettings] = await db
        .select()
        .from(settings)
        .where(eq(settings.userId, userId));

    const conditionsList = parseConditions(
        userSettings?.reconciliationConditions,
    );

    const requiredTypes = new Set<string>(
        JSON.parse(userSettings?.requiredDocumentTypeIds || '[]'),
    );
    let requiredDocuments: Awaited<
        ReturnType<typeof getReconciliationStatus>
    >['requiredDocuments'];
    if (requiredTypes.size > 0) {
        const targetIds = await getTransactionDocumentTargetIds(
            transactionId,
            userId,
        );
        const attached = await db
            .selectDistinct({ typeId: documents.documentTypeId })
            .from(documents)
            .where(
                and(
                    eq(documents.uploadedBy, userId),
                    eq(documents.isDeleted, false),
                    inArray(documents.documentTypeId, [...requiredTypes]),
                    or(
                        inArray(documents.transactionId, targetIds),
                        exists(
                            db
                                .select({ id: documentTransactionLinks.id })
                                .from(documentTransactionLinks)
                                .where(
                                    and(
                                        eq(
                                            documentTransactionLinks.documentId,
                                            documents.id,
                                        ),
                                        inArray(
                                            documentTransactionLinks.transactionId,
                                            targetIds,
                                        ),
                                    ),
                                ),
                        ),
                    ),
                ),
            );
        const requirement = getDocumentRequirement({
            requiredTypes: requiredTypes.size,
            minRequired: userSettings?.minRequiredDocuments,
            attachedTypes: attached.length,
        });
        requiredDocuments = {
            attachedTypes: requirement.attached,
            neededTypes: requirement.needed,
            requiredTypes: requirement.total,
            met: requirement.met,
        };
    }

    const conditionStatus = await Promise.all(
        conditionsList.map(async (condition) => ({
            name: condition,
            met:
                condition === 'hasReceipt'
                    ? await hasReceipt(transactionId, userId)
                    : true,
        })),
    );

    const isReconciled =
        conditionStatus.every((c) => c.met) && (requiredDocuments?.met ?? true);

    return {
        isReconciled,
        conditions: conditionStatus,
        requiredDocuments,
    };
}
