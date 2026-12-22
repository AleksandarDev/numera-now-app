import {
    aliasedTable,
    and,
    eq,
    inArray,
    isNull,
    or,
    type SQL,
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

type ReconciliationStatus = {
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
};

/** The user's live transactions that match `filter`. */
const listAccessibleTransactions = async (userId: string, filter: SQL) => {
    const creditAccounts = aliasedTable(accounts, 'creditAccounts');
    const debitAccounts = aliasedTable(accounts, 'debitAccounts');
    return db
        .select({
            id: transactions.id,
            splitGroupId: transactions.splitGroupId,
        })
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
                filter,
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
};

/** Live documents on these transactions, attached directly or linked. */
const listAttachedDocuments = async (transactionIds: string[]) => {
    const columns = {
        documentTypeId: documents.documentTypeId,
        uploadedBy: documents.uploadedBy,
    };
    const [attached, linked] = await Promise.all([
        db
            .select({ ...columns, transactionId: documents.transactionId })
            .from(documents)
            .where(
                and(
                    inArray(documents.transactionId, transactionIds),
                    eq(documents.isDeleted, false),
                ),
            ),
        db
            .select({
                ...columns,
                transactionId: documentTransactionLinks.transactionId,
            })
            .from(documentTransactionLinks)
            .innerJoin(
                documents,
                eq(documentTransactionLinks.documentId, documents.id),
            )
            .where(
                and(
                    inArray(
                        documentTransactionLinks.transactionId,
                        transactionIds,
                    ),
                    eq(documents.isDeleted, false),
                ),
            ),
    ]);
    return [...attached, ...linked];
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
 * Reconciliation status details for many transactions, in a fixed number of
 * queries. Transactions the user can't reach are left out. A split's parts
 * share the documents of the whole split.
 */
export async function getReconciliationStatuses(
    transactionIds: string[],
    userId: string,
): Promise<Map<string, ReconciliationStatus>> {
    const statuses = new Map<string, ReconciliationStatus>();
    if (transactionIds.length === 0) return statuses;

    const [targets, [userSettings]] = await Promise.all([
        listAccessibleTransactions(
            userId,
            inArray(transactions.id, transactionIds),
        ),
        // No settings row means nothing is required yet.
        db.select().from(settings).where(eq(settings.userId, userId)),
    ]);
    if (targets.length === 0) return statuses;

    const conditions = parseConditions(userSettings?.reconciliationConditions);
    const requiredTypes = new Set<string>(
        JSON.parse(userSettings?.requiredDocumentTypeIds || '[]'),
    );

    // Whose documents count for whom: the transaction's own, or its split's.
    const groupOf = new Map(
        targets.map(({ id, splitGroupId }) => [id, splitGroupId ?? id]),
    );
    const documentsByGroup = new Map<
        string,
        Awaited<ReturnType<typeof listAttachedDocuments>>
    >();
    if (conditions.length > 0 || requiredTypes.size > 0) {
        const splitGroupIds = [
            ...new Set(
                targets.flatMap(({ splitGroupId }) =>
                    splitGroupId ? [splitGroupId] : [],
                ),
            ),
        ];
        const members =
            splitGroupIds.length > 0
                ? await listAccessibleTransactions(
                      userId,
                      inArray(transactions.splitGroupId, splitGroupIds),
                  )
                : [];
        for (const { id, splitGroupId } of members) {
            groupOf.set(id, splitGroupId ?? id);
        }
        for (const document of await listAttachedDocuments([
            ...groupOf.keys(),
        ])) {
            const group = groupOf.get(document.transactionId ?? '');
            if (!group) continue;
            const list = documentsByGroup.get(group) ?? [];
            list.push(document);
            documentsByGroup.set(group, list);
        }
    }

    for (const { id, splitGroupId } of targets) {
        const attached = documentsByGroup.get(splitGroupId ?? id) ?? [];
        let requiredDocuments: ReconciliationStatus['requiredDocuments'];
        if (requiredTypes.size > 0) {
            const attachedTypes = new Set(
                attached.flatMap(({ documentTypeId, uploadedBy }) =>
                    uploadedBy === userId &&
                    documentTypeId &&
                    requiredTypes.has(documentTypeId)
                        ? [documentTypeId]
                        : [],
                ),
            );
            const requirement = getDocumentRequirement({
                requiredTypes: requiredTypes.size,
                minRequired: userSettings?.minRequiredDocuments,
                attachedTypes: attachedTypes.size,
            });
            requiredDocuments = {
                attachedTypes: requirement.attached,
                neededTypes: requirement.needed,
                requiredTypes: requirement.total,
                met: requirement.met,
            };
        }
        const conditionStatus = conditions.map((name) => ({
            name,
            met: name === 'hasReceipt' ? attached.length > 0 : true,
        }));
        statuses.set(id, {
            isReconciled:
                conditionStatus.every(({ met }) => met) &&
                (requiredDocuments?.met ?? true),
            conditions: conditionStatus,
            requiredDocuments,
        });
    }
    return statuses;
}

/**
 * Get reconciliation status details for a transaction
 */
export async function getReconciliationStatus(
    transactionId: string,
    userId: string,
): Promise<ReconciliationStatus> {
    const statuses = await getReconciliationStatuses([transactionId], userId);
    return (
        statuses.get(transactionId) ?? { isReconciled: false, conditions: [] }
    );
}
