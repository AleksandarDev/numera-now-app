import { UTCDate } from '@date-fns/utc';
import { endOfDay, parse, startOfYear } from 'date-fns';
import {
    aliasedTable,
    and,
    desc,
    eq,
    gte,
    ilike,
    inArray,
    isNotNull,
    isNull,
    lt,
    lte,
    max,
    min,
    ne,
    notInArray,
    or,
    sql,
} from 'drizzle-orm';

import { db } from '@/db/drizzle';
import {
    accounts,
    auditEvents,
    customerIbans,
    customers,
    documents,
    documentTransactionLinks,
    documentTypes,
    settings,
    tags,
    transactions,
    transactionTags,
} from '@/db/schema';
import {
    normalizeAuditEventSource,
    resourceTypeFilterValues,
} from '@/lib/audit-query';
import { generateDownloadUrl } from '@/lib/azure-storage';
import { requiredProfileFields } from '@/lib/customer-profile';
import { summarizeCustomerTransactions } from '@/lib/customer-summary';
import { getDocumentRequirement } from '@/lib/document-requirements';
import {
    buildTransactionDocumentCounts,
    type DeletedMode,
    escapeLikePattern,
    normalizeEntityDate,
    normalizeEntityLimit,
    normalizeEntityOffset,
    splitSearchKeywords,
} from '@/lib/services/finance-entity-core';

type Database = typeof db;

export type ServicePageOptions = {
    limit?: number | null;
    /** The most rows `limit` may ask for; `MAX_ENTITY_LIMIT` by default. */
    maxLimit?: number;
    offset?: number | null;
    lookahead?: boolean;
};

export type ListAccountsInput = ServicePageOptions & {
    userId: string;
    search?: string | null;
    accountId?: string | null;
    showClosed?: boolean | null;
};

export type ListAuditEventsInput = ServicePageOptions & {
    userId: string;
    resourceType?: string | null;
    resourceId?: string | null;
    actorUserId?: string | null;
    actorType?: 'user' | 'system' | 'integration' | null;
    action?: string | null;
    from?: string | Date | null;
    to?: string | Date | null;
    source?: string | null;
};

export type ListCustomersInput = ServicePageOptions & {
    incompleteOnly?: boolean;
    includeAvatar?: boolean;
    userId: string;
    search?: string | null;
    deleted?: DeletedMode;
};

export type ListCustomerIbansInput = ServicePageOptions & {
    userId: string;
    customerId: string;
    deleted?: DeletedMode;
    customerDeleted?: DeletedMode;
};

export type ListDocumentsInput = ServicePageOptions & {
    userId: string;
    documentTypeId?: string | null;
    from?: string | Date | null;
    to?: string | Date | null;
    unattached?: boolean | null;
    deleted?: DeletedMode;
    includeDownloadUrl?: boolean;
    transactionIds?: string[];
    payeeCustomerId?: string;
    documentIds?: string[];
    fileName?: string;
    sha256?: string;
    includeSplitGroup?: boolean;
    /** Filter `from`/`to` on the document's own date, else its upload date. */
    filterByDocumentDate?: boolean;
};

export type ListTagsInput = ServicePageOptions & {
    userId: string;
};

export type ListTransactionsInput = ServicePageOptions & {
    userId: string;
    id?: string | null;
    /** These transactions, whatever their date. */
    ids?: string[];
    from?: string | null;
    to?: string | null;
    accountId?: string | null;
    payeeCustomerId?: string | null;
    deleted?: DeletedMode;
};

const applyLimitOffset = <
    T extends { limit: (limit: number) => T; offset: (offset: number) => T },
>(
    query: T,
    options: ServicePageOptions,
) => {
    let current = query;
    if (typeof options.limit === 'number') {
        current = current.limit(
            normalizeEntityLimit(options.limit, {
                maxLimit: options.maxLimit,
            }) + (options.lookahead ? 1 : 0),
        );
    }
    if (typeof options.offset === 'number') {
        current = current.offset(normalizeEntityOffset(options.offset));
    }
    return current;
};

const customerDeletedFilter = (deleted?: DeletedMode) => {
    if (deleted === 'include') {
        return undefined;
    }

    if (deleted === 'only') {
        return eq(customers.isDeleted, true);
    }

    return eq(customers.isDeleted, false);
};

const customerIbanDeletedFilter = (deleted?: DeletedMode) => {
    if (deleted === 'include') {
        return undefined;
    }

    if (deleted === 'only') {
        return eq(customerIbans.isDeleted, true);
    }

    return eq(customerIbans.isDeleted, false);
};

const documentDeletedFilter = (deleted?: DeletedMode) => {
    if (deleted === 'include') {
        return undefined;
    }

    if (deleted === 'only') {
        return eq(documents.isDeleted, true);
    }

    return eq(documents.isDeleted, false);
};

const transactionDeletedFilter = (deleted?: DeletedMode) => {
    if (deleted === 'include') {
        return undefined;
    }

    if (deleted === 'only') {
        return isNotNull(transactions.deletedAt);
    }

    return isNull(transactions.deletedAt);
};

const dateOnly = (value: string | Date | null | undefined) =>
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const nextDay = (date: Date) => new Date(date.getTime() + 86400000);

/**
 * Transactions carry no user id: one is the user's when it touches one of
 * their accounts, or has no account yet and they made it. Join `accounts`
 * and the two aliases by the transaction's account ids.
 */
export const createTransactionAccessFilter = (
    userId: string,
    creditAccounts: ReturnType<typeof aliasedTable<typeof accounts>>,
    debitAccounts: ReturnType<typeof aliasedTable<typeof accounts>>,
) =>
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
    );

export const listAccounts = async (
    input: ListAccountsInput,
    database: Database = db,
) => {
    const keywords = splitSearchKeywords(input.search);
    const searchConditions = keywords.map((keyword) =>
        or(
            ilike(accounts.name, `%${keyword}%`),
            ilike(accounts.code, `%${keyword}%`),
        ),
    );

    const query = database
        .select({
            id: accounts.id,
            name: accounts.name,
            code: accounts.code,
            isOpen: accounts.isOpen,
            isReadOnly: accounts.isReadOnly,
            accountType: accounts.accountType,
            accountClass: accounts.accountClass,
            openingBalance: accounts.openingBalance,
        })
        .from(accounts)
        .where(
            and(
                searchConditions.length > 0
                    ? and(...searchConditions)
                    : undefined,
                eq(accounts.userId, input.userId),
                input.accountId ? eq(accounts.id, input.accountId) : undefined,
                input.showClosed ? undefined : eq(accounts.isOpen, true),
            ),
        )
        .orderBy(accounts.id)
        .$dynamic();

    const data = await applyLimitOffset(query, input);

    return data.map((account) => {
        let hasInvalidConfig = false;

        if (account.isOpen && account.code && account.code.length > 1) {
            const parentCodes: string[] = [];
            for (let i = 1; i < account.code.length; i++) {
                parentCodes.push(account.code.substring(0, i));
            }

            const closedParents = data.filter(
                (candidate) =>
                    candidate.code &&
                    parentCodes.includes(candidate.code) &&
                    !candidate.isOpen,
            );

            hasInvalidConfig = closedParents.length > 0;
        }

        return {
            ...account,
            hasInvalidConfig,
        };
    });
};

export const getAccount = async (
    input: { userId: string; id: string },
    database: Database = db,
) => {
    const [account] = await database
        .select({
            id: accounts.id,
            name: accounts.name,
            code: accounts.code,
            isOpen: accounts.isOpen,
            isReadOnly: accounts.isReadOnly,
            accountType: accounts.accountType,
            accountClass: accounts.accountClass,
            openingBalance: accounts.openingBalance,
        })
        .from(accounts)
        .where(
            and(eq(accounts.userId, input.userId), eq(accounts.id, input.id)),
        );

    return account ?? null;
};

export const listTags = async (
    input: ListTagsInput,
    database: Database = db,
) => {
    const query = database
        .select({
            id: tags.id,
            name: tags.name,
            color: tags.color,
            tagType: tags.tagType,
        })
        .from(tags)
        .where(eq(tags.userId, input.userId))
        .orderBy(tags.id)
        .$dynamic();

    return applyLimitOffset(query, input);
};

export const getTag = async (
    input: { userId: string; id: string },
    database: Database = db,
) => {
    const [tag] = await database
        .select({
            id: tags.id,
            name: tags.name,
            color: tags.color,
            tagType: tags.tagType,
        })
        .from(tags)
        .where(and(eq(tags.userId, input.userId), eq(tags.id, input.id)));

    return tag ?? null;
};

export const getOwnFirmLabel = async (
    userId: string,
    database: Database = db,
) => {
    const [firm] = await database
        .select({ name: customers.name, friendlyName: customers.friendlyName })
        .from(customers)
        .where(
            and(
                eq(customers.userId, userId),
                eq(customers.isOwnFirm, true),
                eq(customers.isDeleted, false),
            ),
        )
        .orderBy(customers.id)
        .limit(1);
    return firm?.friendlyName || firm?.name;
};

export const listCustomers = async (
    input: ListCustomersInput,
    database: Database = db,
) => {
    const escapedSearch = input.search ? escapeLikePattern(input.search) : '';
    const query = database
        .select({
            id: customers.id,
            name: customers.name,
            friendlyName: customers.friendlyName,
            website: customers.website,
            ...(input.includeAvatar === false
                ? {}
                : { avatarImage: customers.avatarImage }),
            vatNumber: customers.vatNumber,
            address: customers.address,
            contactEmail: customers.contactEmail,
            contactTelephone: customers.contactTelephone,
            country: customers.country,
            isComplete: customers.isComplete,
            isOwnFirm: customers.isOwnFirm,
            isDeleted: customers.isDeleted,
            deletedAt: customers.deletedAt,
            deletedBy: customers.deletedBy,
            deleteReason: customers.deleteReason,
            restoredAt: customers.restoredAt,
            restoredBy: customers.restoredBy,
            restoreReason: customers.restoreReason,
            transactionCount: sql<number>`count(${transactions.id})`.as(
                'transaction_count',
            ),
        })
        .from(customers)
        .leftJoin(
            transactions,
            and(
                eq(customers.id, transactions.payeeCustomerId),
                isNull(transactions.deletedAt),
            ),
        )
        .where(
            and(
                eq(customers.userId, input.userId),
                customerDeletedFilter(input.deleted),
                input.incompleteOnly
                    ? or(
                          ...requiredProfileFields.map(
                              (field) =>
                                  sql`nullif(${customers[field]}, '') IS NULL`,
                          ),
                      )
                    : undefined,
                input.search
                    ? or(
                          ilike(customers.name, `%${escapedSearch}%`),
                          ilike(customers.friendlyName, `%${escapedSearch}%`),
                          ilike(customers.website, `%${escapedSearch}%`),
                          ilike(customers.vatNumber, `%${escapedSearch}%`),
                      )
                    : undefined,
            ),
        )
        .groupBy(customers.id)
        .orderBy(desc(customers.name), customers.id)
        .$dynamic();

    return applyLimitOffset(query, input);
};

export const getCustomer = async (
    input: { userId: string; id: string; deleted?: DeletedMode },
    database: Database = db,
) => {
    const [customer] = await database
        .select()
        .from(customers)
        .where(
            and(
                eq(customers.id, input.id),
                eq(customers.userId, input.userId),
                customerDeletedFilter(input.deleted),
            ),
        );

    return customer ?? null;
};

/**
 * Income, expenses and transaction counts for one customer, for the period
 * and all time. The rules are in `lib/customer-summary.ts`.
 */
export const getCustomerSummary = async (
    input: {
        userId: string;
        customerId: string;
        from?: string | null;
        to?: string | null;
    },
    database: Database = db,
) => {
    const creditAccounts = aliasedTable(accounts, 'creditAccounts');
    const debitAccounts = aliasedTable(accounts, 'debitAccounts');

    const rows = await database
        .select({
            date: transactions.date,
            amount: transactions.amount,
            status: transactions.status,
            splitType: transactions.splitType,
            creditAccountId: transactions.creditAccountId,
            debitAccountId: transactions.debitAccountId,
            creditAccountClass: creditAccounts.accountClass,
            debitAccountClass: debitAccounts.accountClass,
            closingPeriodId: transactions.closingPeriodId,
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
                eq(transactions.payeeCustomerId, input.customerId),
                createTransactionAccessFilter(
                    input.userId,
                    creditAccounts,
                    debitAccounts,
                ),
                transactionDeletedFilter(),
            ),
        );

    return summarizeCustomerTransactions(rows, {
        from: input.from,
        to: input.to,
    });
};

export const listCustomerIbans = async (
    input: ListCustomerIbansInput,
    database: Database = db,
) => {
    const customer = await getCustomer(
        {
            id: input.customerId,
            userId: input.userId,
            deleted: input.customerDeleted,
        },
        database,
    );

    if (!customer) {
        return null;
    }

    const query = database
        .select()
        .from(customerIbans)
        .where(
            and(
                eq(customerIbans.customerId, input.customerId),
                customerIbanDeletedFilter(input.deleted),
            ),
        )
        .orderBy(customerIbans.id)
        .$dynamic();

    return applyLimitOffset(query, input);
};

/**
 * The filters of an audit event list. The resource type matches both the
 * singular type the services write and the plural one the middleware writes.
 */
export const buildAuditEventConditions = (input: ListAuditEventsInput) => {
    const from = normalizeEntityDate(input.from);
    const to = normalizeEntityDate(input.to);
    const source = normalizeAuditEventSource(input.source);
    const conditions = [eq(auditEvents.userId, input.userId)];

    if (input.resourceType) {
        conditions.push(
            inArray(
                auditEvents.resourceType,
                resourceTypeFilterValues(input.resourceType),
            ),
        );
    }

    if (input.resourceId) {
        conditions.push(eq(auditEvents.resourceId, input.resourceId));
    }

    if (input.actorUserId) {
        conditions.push(eq(auditEvents.actorUserId, input.actorUserId));
    }

    if (input.actorType) {
        conditions.push(eq(auditEvents.actorType, input.actorType));
    }

    if (input.action) {
        conditions.push(eq(auditEvents.action, input.action));
    }

    if (from) {
        conditions.push(gte(auditEvents.createdAt, from));
    }

    if (to) {
        conditions.push(
            dateOnly(input.to)
                ? lt(auditEvents.createdAt, nextDay(to))
                : lte(auditEvents.createdAt, to),
        );
    }

    if (source) {
        conditions.push(
            sql`${auditEvents.sourceMetadata}->>'source' = ${source}`,
        );
    }

    return conditions;
};

export const listAuditEvents = async (
    input: ListAuditEventsInput,
    database: Database = db,
) => {
    const query = database
        .select()
        .from(auditEvents)
        .where(and(...buildAuditEventConditions(input)))
        .orderBy(desc(auditEvents.createdAt), auditEvents.id)
        .$dynamic();

    return applyLimitOffset(query, {
        ...input,
        limit: input.limit ?? 100,
    });
};

export const listDocuments = async (
    input: ListDocumentsInput,
    database: Database = db,
) => {
    const { userId } = input;
    const credit = aliasedTable(accounts, 'docCredit');
    const debit = aliasedTable(accounts, 'docDebit');
    const visible = database.$with('visible_tx').as(
        database
            .select({
                id: transactions.id,
                date: transactions.date,
                payee: transactions.payee,
                customerId: transactions.payeeCustomerId,
                groupId: transactions.splitGroupId,
            })
            .from(transactions)
            .leftJoin(accounts, eq(transactions.accountId, accounts.id))
            .leftJoin(credit, eq(transactions.creditAccountId, credit.id))
            .leftJoin(debit, eq(transactions.debitAccountId, debit.id))
            .where(
                and(
                    createTransactionAccessFilter(userId, credit, debit),
                    input.deleted ? undefined : isNull(transactions.deletedAt),
                ),
            ),
    );

    // A stored primary link may predate the link table, or also exist in it.
    const refs = database.$with('doc_refs').as(
        database
            .select({
                documentId: sql<string>`${documents.id}`.as('document_id'),
                transactionId: documents.transactionId,
            })
            .from(documents)
            .where(
                and(
                    eq(documents.uploadedBy, userId),
                    isNotNull(documents.transactionId),
                ),
            )
            .union(
                database
                    .select({
                        documentId: documentTransactionLinks.documentId,
                        transactionId: documentTransactionLinks.transactionId,
                    })
                    .from(documentTransactionLinks)
                    .innerJoin(
                        documents,
                        eq(documents.id, documentTransactionLinks.documentId),
                    )
                    .where(eq(documents.uploadedBy, userId)),
            ),
    );
    const conditions = [
        eq(documents.uploadedBy, userId),
        documentDeletedFilter(input.deleted),
    ];
    const from = normalizeEntityDate(input.from);
    const to = normalizeEntityDate(input.to);
    // Raw SQL skips the column's encoder, so bind ISO strings like it would.
    const documentDay = sql`coalesce(${documents.documentDate}, ${documents.uploadedAt})`;
    const compare = (operator: '>=' | '<' | '<=', value: Date) =>
        input.filterByDocumentDate
            ? sql`${documentDay} ${sql.raw(operator)} ${value.toISOString()}`
            : { '>=': gte, '<': lt, '<=': lte }[operator](
                  documents.uploadedAt,
                  value,
              );
    if (from) conditions.push(compare('>=', from));
    if (to)
        conditions.push(
            dateOnly(input.to) ? compare('<', nextDay(to)) : compare('<=', to),
        );
    if (input.documentTypeId)
        conditions.push(eq(documents.documentTypeId, input.documentTypeId));
    if (input.fileName)
        conditions.push(
            ilike(documents.fileName, `%${escapeLikePattern(input.fileName)}%`),
        );
    if (input.documentIds)
        conditions.push(inArray(documents.id, input.documentIds));
    if (input.sha256) conditions.push(eq(documents.sha256, input.sha256));
    const withLinks = database.select({ id: refs.documentId }).from(refs);
    const unattached = notInArray(documents.id, withLinks);
    if (input.unattached) conditions.push(unattached);
    else {
        const match = and(
            input.transactionIds
                ? inArray(visible.id, input.transactionIds)
                : undefined,
            input.payeeCustomerId
                ? eq(visible.customerId, input.payeeCustomerId)
                : undefined,
        );
        const matchingGroups = database
            .select({ groupId: visible.groupId })
            .from(visible)
            .where(and(match, isNotNull(visible.groupId)));
        const linked = database
            .select({ id: refs.documentId })
            .from(refs)
            .innerJoin(visible, eq(refs.transactionId, visible.id))
            .where(
                match && input.includeSplitGroup
                    ? or(match, inArray(visible.groupId, matchingGroups))
                    : match,
            );
        conditions.push(
            match
                ? inArray(documents.id, linked)
                : or(unattached, inArray(documents.id, linked)),
        );
    }
    // Page unique documents before expanding links. Both steps use one database snapshot.
    const query = database
        .select({ id: documents.id })
        .from(documents)
        .where(and(...conditions))
        .orderBy(desc(documents.uploadedAt), documents.id)
        .$dynamic();
    const page = database.$with('doc_page').as(applyLimitOffset(query, input));
    const sibling = database
        .select({ id: visible.id, groupId: visible.groupId })
        .from(visible)
        .as('sibling');
    const rows = await database
        .with(visible, refs, page)
        .select({
            document: documents,
            documentTypeName: documentTypes.name,
            linkedId: visible.id,
            transactionDate: visible.date,
            transactionPayee: visible.payee,
            inheritedId: sibling.id,
        })
        .from(page)
        .innerJoin(documents, eq(page.id, documents.id))
        .leftJoin(
            documentTypes,
            and(
                eq(documentTypes.id, documents.documentTypeId),
                eq(documentTypes.userId, userId),
            ),
        )
        .leftJoin(refs, eq(refs.documentId, page.id))
        .leftJoin(visible, eq(visible.id, refs.transactionId))
        .leftJoin(
            sibling,
            and(
                eq(sibling.groupId, visible.groupId),
                ne(sibling.id, visible.id),
            ),
        )
        .orderBy(desc(documents.uploadedAt), page.id, visible.id, sibling.id);
    const grouped = new Map<string, typeof rows>();
    for (const row of rows) {
        const group = grouped.get(row.document.id);
        if (group) group.push(row);
        else grouped.set(row.document.id, [row]);
    }
    return [...grouped.values()].map((group) => {
        const { document, documentTypeName } = group[0];
        const direct = new Set(
            group.flatMap((row) => (row.linkedId ? [row.linkedId] : [])),
        );
        const inherited = new Set(
            group.flatMap((row) =>
                row.inheritedId && !direct.has(row.inheritedId)
                    ? [row.inheritedId]
                    : [],
            ),
        );
        const primary = group.find(
            (row) => row.linkedId && row.linkedId === document.transactionId,
        );
        return {
            ...document,
            documentTypeName,
            transactionId: primary?.linkedId ?? null,
            transactionDate: primary?.transactionDate ?? null,
            transactionPayee: primary?.transactionPayee ?? null,
            transactionIds: [...direct],
            transactionCount: direct.size,
            inheritedTransactionIds: [...inherited].sort(),
            ...(input.includeDownloadUrl === false
                ? {}
                : { downloadUrl: generateDownloadUrl(document.storagePath) }),
        };
    });
};

export const getDocument = async (
    { id, ...input }: { userId: string; id: string; deleted?: DeletedMode },
    database: Database = db,
) => {
    const [document] = await listDocuments(
        { ...input, documentIds: [id], includeDownloadUrl: false },
        database,
    );
    return document ?? null;
};

const formatTransactionDay = (value: Date | null) =>
    value ? value.toISOString().slice(0, 10) : null;

/**
 * Earliest and latest dates (`yyyy-MM-dd`, UTC like the `from`/`to` filters)
 * of the user's live transactions, ignoring drafts and deleted ones.
 */
export const getTransactionDateRange = async (
    input: { userId: string },
    database: Database = db,
) => {
    const creditAccounts = aliasedTable(accounts, 'creditAccounts');
    const debitAccounts = aliasedTable(accounts, 'debitAccounts');

    const [row] = await database
        .select({
            earliest: min(transactions.date),
            latest: max(transactions.date),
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
                createTransactionAccessFilter(
                    input.userId,
                    creditAccounts,
                    debitAccounts,
                ),
                isNull(transactions.deletedAt),
                ne(transactions.status, 'draft'),
            ),
        );

    return {
        earliest: formatTransactionDay(row?.earliest ?? null),
        latest: formatTransactionDay(row?.latest ?? null),
    };
};

/** The transactions `input` asks for. Join `accounts` and both aliases. */
const transactionListFilter = (
    input: ListTransactionsInput,
    creditAccounts: ReturnType<typeof aliasedTable<typeof accounts>>,
    debitAccounts: ReturnType<typeof aliasedTable<typeof accounts>>,
) => {
    const startDate = input.from
        ? parse(input.from, 'yyyy-MM-dd', new UTCDate())
        : startOfYear(new UTCDate());
    const endDate = input.to
        ? endOfDay(parse(input.to, 'yyyy-MM-dd', new UTCDate()))
        : new UTCDate();
    const anyDate = Boolean(input.id || input.ids);

    return and(
        input.accountId
            ? or(
                  eq(transactions.accountId, input.accountId),
                  eq(transactions.creditAccountId, input.accountId),
                  eq(transactions.debitAccountId, input.accountId),
              )
            : undefined,
        input.id ? eq(transactions.id, input.id) : undefined,
        input.ids ? inArray(transactions.id, input.ids) : undefined,
        input.payeeCustomerId
            ? eq(transactions.payeeCustomerId, input.payeeCustomerId)
            : undefined,
        createTransactionAccessFilter(
            input.userId,
            creditAccounts,
            debitAccounts,
        ),
        anyDate ? undefined : gte(transactions.date, startDate),
        anyDate ? undefined : lte(transactions.date, endDate),
        transactionDeletedFilter(input.deleted),
    );
};

/**
 * The same transactions as `listTransactions`, with only what the list's
 * order, search and status filter read. One small query, however long the
 * period is.
 */
export const listTransactionIndex = async (
    input: ListTransactionsInput,
    database: Database = db,
) => {
    const creditAccounts = aliasedTable(accounts, 'creditAccounts');
    const debitAccounts = aliasedTable(accounts, 'debitAccounts');

    return database
        .select({
            id: transactions.id,
            date: transactions.date,
            amount: transactions.amount,
            status: transactions.status,
            payee: transactions.payee,
            payeeCustomerName:
                sql<string>`coalesce(${customers.friendlyName}, ${customers.name})`.as(
                    'payee_customer_name',
                ),
            splitType: transactions.splitType,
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
        .leftJoin(customers, eq(transactions.payeeCustomerId, customers.id))
        .where(transactionListFilter(input, creditAccounts, debitAccounts));
};

export const listTransactions = async (
    input: ListTransactionsInput,
    database: Database = db,
) => {
    const creditAccounts = aliasedTable(accounts, 'creditAccounts');
    const debitAccounts = aliasedTable(accounts, 'debitAccounts');

    const [userSettings] = await database
        .select({
            minRequiredDocuments: settings.minRequiredDocuments,
            requiredDocumentTypeIds: settings.requiredDocumentTypeIds,
        })
        .from(settings)
        .where(eq(settings.userId, input.userId));

    const minRequiredDocs = userSettings?.minRequiredDocuments ?? 0;
    const requiredDocTypeIds = userSettings?.requiredDocumentTypeIds
        ? JSON.parse(userSettings.requiredDocumentTypeIds)
        : [];

    const query = database
        .select({
            id: transactions.id,
            date: transactions.date,
            payee: transactions.payee,
            payeeCustomerId: transactions.payeeCustomerId,
            payeeCustomerName:
                sql<string>`coalesce(${customers.friendlyName}, ${customers.name})`.as(
                    'payee_customer_name',
                ),
            amount: transactions.amount,
            notes: transactions.notes,
            account: accounts.name,
            accountCode: accounts.code,
            accountId: transactions.accountId,
            accountIsOpen: accounts.isOpen,
            accountClass: accounts.accountClass,
            creditAccount: creditAccounts.name,
            creditAccountCode: creditAccounts.code,
            creditAccountId: transactions.creditAccountId,
            creditAccountIsOpen: creditAccounts.isOpen,
            creditAccountType: creditAccounts.accountType,
            creditAccountClass: creditAccounts.accountClass,
            debitAccount: debitAccounts.name,
            debitAccountCode: debitAccounts.code,
            debitAccountId: transactions.debitAccountId,
            debitAccountIsOpen: debitAccounts.isOpen,
            debitAccountType: debitAccounts.accountType,
            debitAccountClass: debitAccounts.accountClass,
            status: transactions.status,
            statusChangedAt: transactions.statusChangedAt,
            statusChangedBy: transactions.statusChangedBy,
            splitGroupId: transactions.splitGroupId,
            splitType: transactions.splitType,
            closingPeriodId: transactions.closingPeriodId,
            stripePaymentId: transactions.stripePaymentId,
            deletedAt: transactions.deletedAt,
            deletedBy: transactions.deletedBy,
            deleteReason: transactions.deleteReason,
            restoredAt: transactions.restoredAt,
            restoredBy: transactions.restoredBy,
            restoreReason: transactions.restoreReason,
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
        .leftJoin(customers, eq(transactions.payeeCustomerId, customers.id))
        .where(transactionListFilter(input, creditAccounts, debitAccounts))
        .orderBy(desc(transactions.date), transactions.id)
        .$dynamic();

    const data = await applyLimitOffset(query, input);
    const transactionIds = data.map((transaction) => transaction.id);
    const splitGroupIds = [
        ...new Set(
            data
                .map((transaction) => transaction.splitGroupId)
                .filter((id): id is string => Boolean(id)),
        ),
    ];
    let documentCountTargets = data.map((transaction) => ({
        id: transaction.id,
        splitGroupId: transaction.splitGroupId,
    }));
    let documentCounts = buildTransactionDocumentCounts(
        documentCountTargets,
        [],
        requiredDocTypeIds,
    );

    if (transactionIds.length > 0) {
        if (splitGroupIds.length > 0) {
            const memberCreditAccounts = aliasedTable(
                accounts,
                'memberCreditAccounts',
            );
            const memberDebitAccounts = aliasedTable(
                accounts,
                'memberDebitAccounts',
            );
            const splitGroupMembers = await database
                .select({
                    id: transactions.id,
                    splitGroupId: transactions.splitGroupId,
                })
                .from(transactions)
                .leftJoin(accounts, eq(transactions.accountId, accounts.id))
                .leftJoin(
                    memberCreditAccounts,
                    eq(transactions.creditAccountId, memberCreditAccounts.id),
                )
                .leftJoin(
                    memberDebitAccounts,
                    eq(transactions.debitAccountId, memberDebitAccounts.id),
                )
                .where(
                    and(
                        inArray(transactions.splitGroupId, splitGroupIds),
                        createTransactionAccessFilter(
                            input.userId,
                            memberCreditAccounts,
                            memberDebitAccounts,
                        ),
                        transactionDeletedFilter(input.deleted),
                    ),
                );

            documentCountTargets = [
                ...documentCountTargets,
                ...splitGroupMembers,
            ];
        }

        const documentTransactionIds = [
            ...new Set(documentCountTargets.map((target) => target.id)),
        ];
        const docsData = await database
            .select({
                documentId: documents.id,
                transactionId: documents.transactionId,
                documentTypeId: documents.documentTypeId,
            })
            .from(documents)
            .where(
                and(
                    inArray(documents.transactionId, documentTransactionIds),
                    eq(documents.uploadedBy, input.userId),
                    eq(documents.isDeleted, false),
                ),
            );
        const linkedDocsData = await database
            .select({
                documentId: documents.id,
                transactionId: documentTransactionLinks.transactionId,
                documentTypeId: documents.documentTypeId,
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
                        documentTransactionIds,
                    ),
                    eq(documents.uploadedBy, input.userId),
                    eq(documents.isDeleted, false),
                ),
            );

        documentCounts = buildTransactionDocumentCounts(
            documentCountTargets,
            [...docsData, ...linkedDocsData],
            requiredDocTypeIds,
        );
    }

    const transactionTagsMap: Map<
        string,
        Array<{ id: string; name: string; color: string | null }>
    > = new Map();

    if (transactionIds.length > 0) {
        const tagsData = await database
            .select({
                transactionId: transactionTags.transactionId,
                tagId: tags.id,
                tagName: tags.name,
                tagColor: tags.color,
            })
            .from(transactionTags)
            .innerJoin(tags, eq(transactionTags.tagId, tags.id))
            .where(inArray(transactionTags.transactionId, transactionIds));

        for (const tagData of tagsData) {
            const existing =
                transactionTagsMap.get(tagData.transactionId) ?? [];
            existing.push({
                id: tagData.tagId,
                name: tagData.tagName,
                color: tagData.tagColor,
            });
            transactionTagsMap.set(tagData.transactionId, existing);
        }
    }

    return data.map((transaction) => {
        const attachedRequiredCount =
            documentCounts.get(transaction.id)?.requiredTypes.length ?? 0;
        const totalRequiredTypes = requiredDocTypeIds.length;
        const hasAllRequiredDocuments = getDocumentRequirement({
            requiredTypes: totalRequiredTypes,
            minRequired: minRequiredDocs,
            attachedTypes: attachedRequiredCount,
        }).met;

        return {
            ...transaction,
            tags: transactionTagsMap.get(transaction.id) ?? [],
            documentCount: documentCounts.get(transaction.id)?.total ?? 0,
            hasAllRequiredDocuments,
            requiredDocumentTypes: totalRequiredTypes,
            attachedRequiredTypes: attachedRequiredCount,
            minRequiredDocuments: minRequiredDocs,
        };
    });
};

export const getTransaction = async (
    input: { userId: string; id: string; deleted?: DeletedMode },
    database: Database = db,
) => {
    const [transaction] = await listTransactions(
        {
            userId: input.userId,
            id: input.id,
            deleted: input.deleted,
            limit: 1,
        },
        database,
    );

    return transaction ?? null;
};
