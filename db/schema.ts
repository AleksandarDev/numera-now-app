import { relations, sql } from 'drizzle-orm';
import {
    boolean,
    check,
    index,
    integer,
    jsonb,
    pgTable,
    text,
    timestamp,
    uniqueIndex,
} from 'drizzle-orm/pg-core';
import { createInsertSchema } from 'drizzle-zod';
import { z } from 'zod';

export const accounts = pgTable(
    'accounts',
    {
        id: text('id').primaryKey(),
        plaidId: text('plaid_id'),
        name: text('name').notNull(),
        userId: text('user_id').notNull(),
        code: text('code'),
        isOpen: boolean('is_open').notNull().default(true),
        isReadOnly: boolean('is_read_only').notNull().default(false),
        accountType: text('account_type', {
            enum: ['credit', 'debit', 'neutral'],
        })
            .notNull()
            .default('neutral'),
        accountClass: text('account_class', {
            enum: ['asset', 'liability', 'equity', 'income', 'expense'],
        }),
        systemRole: text('system_role', {
            enum: ['profit_and_loss', 'retained_earnings'],
        }),
        openingBalance: integer('opening_balance').notNull().default(0),
    },
    (table) => [
        index('accounts_userid_idx').on(table.userId),
        index('accounts_isopen_idx').on(table.isOpen),
        index('accounts_code_idx').on(table.code),
        index('accounts_systemrole_idx').on(table.systemRole),
    ],
);

export const accountsRelations = relations(accounts, ({ many }) => ({
    transactions: many(transactions, {
        relationName: 'transactionsAccounts',
    }),
    creditTransactions: many(transactions, {
        relationName: 'transactionsCreditAccounts',
    }),
    debitTransactions: many(transactions, {
        relationName: 'transactionsDebitAccounts',
    }),
}));

export const insertAccountSchema = createInsertSchema(accounts, {
    accountType: z.enum(['credit', 'debit', 'neutral']).default('neutral'),
    accountClass: z
        .enum(['asset', 'liability', 'equity', 'income', 'expense'])
        .nullable()
        .optional(),
    systemRole: z
        .enum(['profit_and_loss', 'retained_earnings'])
        .nullable()
        .optional(),
    openingBalance: z.number().int().default(0).optional(),
});

// Tags table - flexible multi-select labeling system
export const tags = pgTable(
    'tags',
    {
        id: text('id').primaryKey(),
        name: text('name').notNull(),
        color: text('color'), // Optional hex color for visual distinction
        tagType: text('tag_type', {
            enum: ['general', 'source'],
        })
            .notNull()
            .default('general'),
        userId: text('user_id').notNull(),
        createdAt: timestamp('created_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
    },
    (table) => [
        index('tags_userid_idx').on(table.userId),
        index('tags_name_idx').on(table.name),
        index('tags_tagtype_idx').on(table.tagType),
    ],
);

export const tagsRelations = relations(tags, ({ many }) => ({
    transactionTags: many(transactionTags),
}));

export const insertTagSchema = createInsertSchema(tags, {
    tagType: z.enum(['general', 'source']).default('general').optional(),
});

// Junction table for many-to-many relationship between transactions and tags
export const transactionTags = pgTable(
    'transaction_tags',
    {
        id: text('id').primaryKey(),
        transactionId: text('transaction_id')
            .notNull()
            .references(() => transactions.id, { onDelete: 'cascade' }),
        tagId: text('tag_id')
            .notNull()
            .references(() => tags.id, { onDelete: 'cascade' }),
        createdAt: timestamp('created_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
    },
    (table) => [
        index('transaction_tags_transactionid_idx').on(table.transactionId),
        index('transaction_tags_tagid_idx').on(table.tagId),
    ],
);

export const transactionTagsRelations = relations(
    transactionTags,
    ({ one }) => ({
        transaction: one(transactions, {
            fields: [transactionTags.transactionId],
            references: [transactions.id],
        }),
        tag: one(tags, {
            fields: [transactionTags.tagId],
            references: [tags.id],
        }),
    }),
);

export const insertTransactionTagSchema = createInsertSchema(transactionTags);

export const customers = pgTable(
    'customers',
    {
        id: text('id').primaryKey(),
        name: text('name').notNull(),
        // Optional short/friendly name displayed in the app instead of the full name
        friendlyName: text('friendly_name'),
        website: text('website'),
        avatarImage: text('avatar_image'),
        vatNumber: text('vat_number'),
        address: text('address'),
        contactEmail: text('contact_email'),
        contactTelephone: text('contact_telephone'),
        // ISO 3166-1 alpha-2 country code (e.g. "HR", "DE", "US")
        country: text('country'),
        userId: text('user_id').notNull(),
        isComplete: boolean('is_complete').notNull().default(false),
        // Flag to mark this customer as the user's own firm/company
        isOwnFirm: boolean('is_own_firm').notNull().default(false),
        // Soft-delete lifecycle fields
        isDeleted: boolean('is_deleted').notNull().default(false),
        deletedAt: timestamp('deleted_at', { mode: 'date' }),
        deletedBy: text('deleted_by'),
        deleteReason: text('delete_reason'),
        restoredAt: timestamp('restored_at', { mode: 'date' }),
        restoredBy: text('restored_by'),
        restoreReason: text('restore_reason'),
    },
    (table) => [
        index('customers_userid_idx').on(table.userId),
        index('customers_name_idx').on(table.name),
        index('customers_iscomplete_idx').on(table.isComplete),
        index('customers_isownfirm_idx').on(table.isOwnFirm),
        index('customers_isdeleted_idx').on(table.isDeleted),
        index('customers_deletedat_idx').on(table.deletedAt),
        index('customers_deletedby_idx').on(table.deletedBy),
    ],
);

export const customersRelations = relations(customers, ({ many }) => ({
    transactions: many(transactions),
    ibans: many(customerIbans),
}));

export const insertCustomerSchema = createInsertSchema(customers);

// Customer IBANs table - stores multiple IBANs per customer for matching during import
export const customerIbans = pgTable(
    'customer_ibans',
    {
        id: text('id').primaryKey(),
        customerId: text('customer_id')
            .notNull()
            .references(() => customers.id, {
                onDelete: 'cascade',
            }),
        iban: text('iban').notNull(),
        bankName: text('bank_name'), // Optional bank name for this IBAN
        createdAt: timestamp('created_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
        // Soft-delete lifecycle fields
        isDeleted: boolean('is_deleted').notNull().default(false),
        deletedAt: timestamp('deleted_at', { mode: 'date' }),
        deletedBy: text('deleted_by'),
        deleteReason: text('delete_reason'),
        restoredAt: timestamp('restored_at', { mode: 'date' }),
        restoredBy: text('restored_by'),
        restoreReason: text('restore_reason'),
    },
    (table) => [
        index('customer_ibans_customerid_idx').on(table.customerId),
        index('customer_ibans_iban_idx').on(table.iban),
        index('customer_ibans_isdeleted_idx').on(table.isDeleted),
        index('customer_ibans_deletedat_idx').on(table.deletedAt),
        index('customer_ibans_deletedby_idx').on(table.deletedBy),
    ],
);

export const customerIbansRelations = relations(customerIbans, ({ one }) => ({
    customer: one(customers, {
        fields: [customerIbans.customerId],
        references: [customers.id],
    }),
}));

export const insertCustomerIbanSchema = createInsertSchema(customerIbans);

export const settings = pgTable(
    'settings',
    {
        userId: text('user_id').primaryKey(),
        doubleEntryMode: boolean('double_entry_mode').notNull().default(false),
        autoDraftToPending: boolean('auto_draft_to_pending')
            .notNull()
            .default(false),
        // Reconciliation conditions - JSON array of conditions
        // e.g., ["hasReceipt", "isReviewed", "isApproved"]
        reconciliationConditions: text('reconciliation_conditions')
            .notNull()
            .default('["hasReceipt"]'),
        // Minimum number of required document types that must be attached before reconciling a transaction
        // 0 means all required document types must be attached, 1 or more means at least N
        minRequiredDocuments: integer('min_required_documents')
            .notNull()
            .default(0),
        // List of document type IDs that are required for reconciliation
        // JSON array of document type IDs, e.g., ["doctype1", "doctype2"]
        requiredDocumentTypeIds: text('required_document_type_ids')
            .notNull()
            .default('[]'),
        // Default country code for new customers (ISO 3166-1 alpha-2)
        defaultCustomerCountry: text('default_customer_country'),
        // Send uploaded PDFs and photos to the Claude API to read their
        // fields. Off until the user turns it on.
        aiDocumentExtraction: boolean('ai_document_extraction').default(false),
        // When the user chose single or double entry. Null while the mode is
        // still the default nobody picked.
        bookkeepingModeConfirmedAt: timestamp('bookkeeping_mode_confirmed_at', {
            mode: 'date',
        }),
        // When the user hid the setup checklist on the dashboard.
        onboardingDismissedAt: timestamp('onboarding_dismissed_at', {
            mode: 'date',
        }),
    },
    (table) => [index('settings_userid_idx').on(table.userId)],
);

export const insertSettingsSchema = createInsertSchema(settings);

export const apiKeys = pgTable(
    'api_keys',
    {
        id: text('id').primaryKey(),
        userId: text('user_id').notNull(),
        name: text('name').notNull(),
        keyHash: text('key_hash').notNull(),
        keyPrefix: text('key_prefix').notNull(),
        keySuffix: text('key_suffix').notNull(),
        scopes: jsonb('scopes').$type<string[]>().notNull(),
        expiresAt: timestamp('expires_at', { mode: 'date' }),
        revokedAt: timestamp('revoked_at', { mode: 'date' }),
        lastUsedAt: timestamp('last_used_at', { mode: 'date' }),
        lastUsedIp: text('last_used_ip'),
        lastUsedUserAgent: text('last_used_user_agent'),
        createdAt: timestamp('created_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
        updatedAt: timestamp('updated_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
    },
    (table) => [
        uniqueIndex('api_keys_keyhash_idx').on(table.keyHash),
        index('api_keys_userid_idx').on(table.userId),
        index('api_keys_revokedat_idx').on(table.revokedAt),
        index('api_keys_expiresat_idx').on(table.expiresAt),
    ],
);

export const insertApiKeySchema = createInsertSchema(apiKeys);

export const externalIngestIdempotencyRecords = pgTable(
    'external_ingest_idempotency_records',
    {
        id: text('id').primaryKey(),
        userId: text('user_id').notNull(),
        apiKeyId: text('api_key_id').notNull(),
        idempotencyKey: text('idempotency_key').notNull(),
        method: text('method').notNull(),
        path: text('path').notNull(),
        requestHash: text('request_hash').notNull(),
        sourceSystem: text('source_system'),
        externalId: text('external_id'),
        requestId: text('request_id'),
        status: text('status', {
            enum: ['processing', 'completed', 'failed'],
        })
            .notNull()
            .default('processing'),
        responseStatus: integer('response_status'),
        responseBody: jsonb('response_body'),
        expiresAt: timestamp('expires_at', { mode: 'date' }).notNull(),
        createdAt: timestamp('created_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
        updatedAt: timestamp('updated_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
    },
    (table) => [
        uniqueIndex('external_ingest_idempotency_scope_idx').on(
            table.apiKeyId,
            table.method,
            table.path,
            table.idempotencyKey,
        ),
        uniqueIndex('external_ingest_externalid_idx').on(
            table.userId,
            table.sourceSystem,
            table.externalId,
            table.method,
            table.path,
        ),
        index('external_ingest_userid_idx').on(table.userId),
        index('external_ingest_apikeyid_idx').on(table.apiKeyId),
        index('external_ingest_expiresat_idx').on(table.expiresAt),
        index('external_ingest_requestid_idx').on(table.requestId),
        check(
            'external_ingest_status_check',
            sql`${table.status} in ('processing', 'completed', 'failed')`,
        ),
    ],
);

export const insertExternalIngestIdempotencyRecordSchema = createInsertSchema(
    externalIngestIdempotencyRecords,
);

// Document types table - predefined types for documents
export const documentTypes = pgTable(
    'document_types',
    {
        id: text('id').primaryKey(),
        name: text('name').notNull(), // e.g., "Receipt", "Invoice", "Contract"
        description: text('description'),
        userId: text('user_id').notNull(),
        createdAt: timestamp('created_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
    },
    (table) => [
        index('document_types_userid_idx').on(table.userId),
        index('document_types_name_idx').on(table.name),
    ],
);

export const insertDocumentTypeSchema = createInsertSchema(documentTypes);

// Documents table - stores metadata about uploaded documents
export const documents = pgTable(
    'documents',
    {
        id: text('id').primaryKey(),
        fileName: text('file_name').notNull(),
        fileSize: integer('file_size').notNull(), // in bytes
        mimeType: text('mime_type').notNull(),
        documentTypeId: text('document_type_id')
            .notNull()
            .references(() => documentTypes.id, {
                onDelete: 'restrict',
            }),
        // Primary transaction this document is attached to (nullable for standalone documents)
        transactionId: text('transaction_id').references(
            () => transactions.id,
            {
                onDelete: 'set null',
            },
        ),
        // Azure Blob Storage path
        storagePath: text('storage_path').notNull(),
        sha256: text('sha256'),
        blobEtag: text('blob_etag'),
        // Uploader user ID
        uploadedBy: text('uploaded_by').notNull(),
        uploadedAt: timestamp('uploaded_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
        // For managing document lifecycle
        isDeleted: boolean('is_deleted').notNull().default(false),
        deletedAt: timestamp('deleted_at', { mode: 'date' }),
        deletedBy: text('deleted_by'),
        deleteReason: text('delete_reason'),
        restoredAt: timestamp('restored_at', { mode: 'date' }),
        restoredBy: text('restored_by'),
        restoreReason: text('restore_reason'),
        // What the document says, read from an e-invoice's XML, by AI, or
        // typed in. Used to suggest the transaction it belongs to.
        documentDate: timestamp('document_date', { mode: 'date' }),
        // Total in miliunits, always positive.
        amount: integer('amount'),
        currency: text('currency'),
        issuerName: text('issuer_name'),
        issuerVatNumber: text('issuer_vat_number'),
        issuerIban: text('issuer_iban'),
        invoiceNumber: text('invoice_number'),
        extractionSource: text('extraction_source', {
            enum: ['xml', 'ai', 'manual'],
        }),
        extractedAt: timestamp('extracted_at', { mode: 'date' }),
        // Why the last AI reading failed; cleared when the fields are saved.
        extractionError: text('extraction_error'),
    },
    (table) => [
        index('documents_transactionid_idx').on(table.transactionId),
        index('documents_documenttypeid_idx').on(table.documentTypeId),
        index('documents_uploadedby_idx').on(table.uploadedBy),
        index('documents_owner_digest_idx').on(table.uploadedBy, table.sha256),
        index('documents_owner_page_idx').on(
            table.uploadedBy,
            table.uploadedAt,
            table.id,
        ),
        index('documents_isdeleted_idx').on(table.isDeleted),
        index('documents_deletedat_idx').on(table.deletedAt),
        index('documents_deletedby_idx').on(table.deletedBy),
    ],
);

export const documentTransactionLinks = pgTable(
    'document_transaction_links',
    {
        id: text('id').primaryKey(),
        documentId: text('document_id')
            .notNull()
            .references(() => documents.id, { onDelete: 'cascade' }),
        transactionId: text('transaction_id')
            .notNull()
            .references(() => transactions.id, { onDelete: 'cascade' }),
        createdAt: timestamp('created_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
    },
    (table) => [
        uniqueIndex('document_transaction_links_unique_idx').on(
            table.documentId,
            table.transactionId,
        ),
        index('document_transaction_links_documentid_idx').on(table.documentId),
        index('document_transaction_links_transactionid_idx').on(
            table.transactionId,
        ),
    ],
);

export const documentRelations = relations(documents, ({ one, many }) => ({
    documentType: one(documentTypes, {
        fields: [documents.documentTypeId],
        references: [documentTypes.id],
    }),
    transaction: one(transactions, {
        fields: [documents.transactionId],
        references: [transactions.id],
        relationName: 'documents',
    }),
    transactionLinks: many(documentTransactionLinks),
}));

export const documentTransactionLinksRelations = relations(
    documentTransactionLinks,
    ({ one }) => ({
        document: one(documents, {
            fields: [documentTransactionLinks.documentId],
            references: [documents.id],
        }),
        transaction: one(transactions, {
            fields: [documentTransactionLinks.transactionId],
            references: [transactions.id],
        }),
    }),
);

export const insertDocumentSchema = createInsertSchema(documents).omit({
    sha256: true,
    blobEtag: true,
});

// Keep the reservation after a purge so a delayed retry cannot recreate a file.
export const mcpUploadRequests = pgTable(
    'mcp_upload_requests',
    {
        id: text('id').primaryKey(),
        userId: text('user_id').notNull(),
        keyHash: text('key_hash').notNull(),
        requestHash: text('request_hash').notNull(),
        completedAt: timestamp('completed_at', { mode: 'date' }),
    },
    (table) => [
        uniqueIndex('mcp_upload_requests_owner_key_idx').on(
            table.userId,
            table.keyHash,
        ),
    ],
);

export const transactions = pgTable(
    'transactions',
    {
        id: text('id').primaryKey(),
        amount: integer('amount').notNull(),
        payee: text('payee'), // Made nullable for backward compatibility
        payeeCustomerId: text('payee_customer_id').references(
            () => customers.id,
            {
                onDelete: 'set null',
            },
        ),
        notes: text('notes'),
        date: timestamp('date', { mode: 'date' }).notNull(),
        accountId: text('account_id').references(() => accounts.id, {
            onDelete: 'set null',
        }),
        creditAccountId: text('credit_account_id').references(
            () => accounts.id,
            {
                onDelete: 'set null',
            },
        ),
        debitAccountId: text('debit_account_id').references(() => accounts.id, {
            onDelete: 'set null',
        }),
        // Transaction status fields
        status: text('status').notNull().default('pending'), // draft, pending, completed, reconciled
        statusChangedAt: timestamp('status_changed_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
        statusChangedBy: text('status_changed_by'),
        // Split transaction fields
        splitGroupId: text('split_group_id'), // Groups related split transactions together
        splitType: text('split_type'), // 'parent' or 'child' - parent is the main transaction
        // Stripe integration fields
        stripePaymentId: text('stripe_payment_id'), // Stripe payment intent or charge ID
        stripePaymentUrl: text('stripe_payment_url'), // URL to Stripe dashboard for this payment
        // GoCardless integration fields
        gocardlessTransactionId: text('gocardless_transaction_id'), // GoCardless internal transaction ID
        // Closing period tracking
        closingPeriodId: text('closing_period_id'), // Links closing entries to accounting periods
        // Soft-delete lifecycle fields
        deletedAt: timestamp('deleted_at', { mode: 'date' }),
        deletedBy: text('deleted_by'),
        deleteReason: text('delete_reason'),
        restoredAt: timestamp('restored_at', { mode: 'date' }),
        restoredBy: text('restored_by'),
        restoreReason: text('restore_reason'),
    },
    (table) => [
        index('transactions_accountid_idx').on(table.accountId),
        index('transactions_creditaccountid_idx').on(table.creditAccountId),
        index('transactions_debutaccountid_idx').on(table.debitAccountId),
        index('transactions_payeecustomerid_idx').on(table.payeeCustomerId),
        index('transactions_date_idx').on(table.date),
        index('transactions_status_idx').on(table.status),
        index('transactions_splitgroupid_idx').on(table.splitGroupId),
        index('transactions_splittype_idx').on(table.splitType),
        index('transactions_stripepaymentid_idx').on(table.stripePaymentId),
        index('transactions_gocardlesstransactionid_idx').on(
            table.gocardlessTransactionId,
        ),
        index('transactions_closingperiodid_idx').on(table.closingPeriodId),
        index('transactions_deletedat_idx').on(table.deletedAt),
        index('transactions_deletedby_idx').on(table.deletedBy),
    ],
);

// Update transactions relations to include documents
export const transactionsRelations = relations(
    transactions,
    ({ one, many }) => ({
        account: one(accounts, {
            fields: [transactions.accountId],
            references: [accounts.id],
            relationName: 'transactionsAccounts',
        }),
        creditAccount: one(accounts, {
            fields: [transactions.creditAccountId],
            references: [accounts.id],
            relationName: 'transactionsCreditAccounts',
        }),
        debitAccount: one(accounts, {
            fields: [transactions.debitAccountId],
            references: [accounts.id],
            relationName: 'transactionsDebitAccounts',
        }),
        payeeCustomer: one(customers, {
            fields: [transactions.payeeCustomerId],
            references: [customers.id],
        }),
        documents: many(documents, {
            relationName: 'documents',
        }),
        documentLinks: many(documentTransactionLinks),
        transactionTags: many(transactionTags),
    }),
);

export const insertTransactionSchema = createInsertSchema(transactions, {
    date: z.coerce.date(),
    status: z
        .enum(['draft', 'pending', 'completed', 'reconciled'])
        .default('draft')
        .optional(),
    splitType: z.enum(['parent', 'child']).optional(),
});

export const transactionMutationFieldsSchema = insertTransactionSchema.omit({
    id: true,
    statusChangedAt: true,
    statusChangedBy: true,
    deletedAt: true,
    deletedBy: true,
    deleteReason: true,
    restoredAt: true,
    restoredBy: true,
    restoreReason: true,
});

export const createTransactionSchema = transactionMutationFieldsSchema.refine(
    (data) => {
        // For draft transactions, allow missing fields
        if (data.status === 'draft') {
            return true;
        }
        // For non-draft transactions, ensure at least payee or payeeCustomerId is provided
        return !!data.payee || !!data.payeeCustomerId;
    },
    {
        message:
            'Please select a payee or customer to complete the transaction.',
    },
);

// Transaction status history table
export const transactionStatusHistory = pgTable(
    'transaction_status_history',
    {
        id: text('id').primaryKey(),
        transactionId: text('transaction_id')
            .notNull()
            .references(() => transactions.id, {
                onDelete: 'cascade',
            }),
        fromStatus: text('from_status'),
        toStatus: text('to_status').notNull(),
        changedAt: timestamp('changed_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
        changedBy: text('changed_by').notNull(),
        notes: text('notes'),
    },
    (table) => [
        index('transaction_status_history_transactionid_idx').on(
            table.transactionId,
        ),
        index('transaction_status_history_changedat_idx').on(table.changedAt),
    ],
);

export const transactionStatusHistoryRelations = relations(
    transactionStatusHistory,
    ({ one }) => ({
        transaction: one(transactions, {
            fields: [transactionStatusHistory.transactionId],
            references: [transactions.id],
        }),
    }),
);

export const insertTransactionStatusHistorySchema = createInsertSchema(
    transactionStatusHistory,
);

// Stripe integration settings table - stores per-user Stripe configuration
export const stripeSettings = pgTable(
    'stripe_settings',
    {
        userId: text('user_id').primaryKey(),
        // Stripe account ID (from Connect or just API key usage)
        stripeAccountId: text('stripe_account_id'),
        // Encrypted Stripe secret key (for API access)
        stripeSecretKey: text('stripe_secret_key'),
        // Webhook signing secret for verifying webhook events
        webhookSecret: text('webhook_secret'),
        // Default accounts for Stripe transactions
        defaultCreditAccountId: text('default_credit_account_id').references(
            () => accounts.id,
            { onDelete: 'set null' },
        ),
        defaultDebitAccountId: text('default_debit_account_id').references(
            () => accounts.id,
            { onDelete: 'set null' },
        ),
        // Default tag for Stripe transactions
        defaultTagId: text('default_tag_id').references(() => tags.id, {
            onDelete: 'set null',
        }),
        // Whether the integration is enabled
        isEnabled: boolean('is_enabled').notNull().default(false),
        // Date from which to start syncing payments (for initial import)
        syncFromDate: timestamp('sync_from_date', { mode: 'date' }),
        // Last sync timestamp
        lastSyncAt: timestamp('last_sync_at', { mode: 'date' }),
        createdAt: timestamp('created_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
        updatedAt: timestamp('updated_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
    },
    (table) => [
        index('stripe_settings_userid_idx').on(table.userId),
        index('stripe_settings_stripeaccountid_idx').on(table.stripeAccountId),
    ],
);

export const stripeSettingsRelations = relations(stripeSettings, ({ one }) => ({
    defaultCreditAccount: one(accounts, {
        fields: [stripeSettings.defaultCreditAccountId],
        references: [accounts.id],
        relationName: 'stripeCreditAccount',
    }),
    defaultDebitAccount: one(accounts, {
        fields: [stripeSettings.defaultDebitAccountId],
        references: [accounts.id],
        relationName: 'stripeDebitAccount',
    }),
    defaultTag: one(tags, {
        fields: [stripeSettings.defaultTagId],
        references: [tags.id],
    }),
}));

export const insertStripeSettingsSchema = createInsertSchema(stripeSettings);

// Open Finances settings table - stores per-user configuration for public financial transparency page
export const openFinancesSettings = pgTable(
    'open_finances_settings',
    {
        userId: text('user_id').primaryKey(),
        // Whether the open finances page is enabled for this user
        isEnabled: boolean('is_enabled').notNull().default(false),
        // JSON object containing which metrics to expose and their custom labels
        // e.g., {"revenue": {"enabled": true, "label": "Total Revenue"}, "expenses": {"enabled": false}}
        exposedMetrics: text('exposed_metrics').notNull().default('{}'),
        // Optional custom title for the public page
        pageTitle: text('page_title'),
        // Optional custom description
        pageDescription: text('page_description'),
        // Whether to allow embedding in iframes
        allowEmbedding: boolean('allow_embedding').notNull().default(true),
        createdAt: timestamp('created_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
        updatedAt: timestamp('updated_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
    },
    (table) => [index('open_finances_settings_userid_idx').on(table.userId)],
);

export const insertOpenFinancesSettingsSchema =
    createInsertSchema(openFinancesSettings);

// Dashboard layout table - stores user's customized dashboard widget layout
export const dashboardLayouts = pgTable(
    'dashboard_layouts',
    {
        userId: text('user_id').primaryKey(),
        // JSON string containing the array of widget configurations
        // Each widget has: id, type, and type-specific config (refreshRate, etc.)
        widgetsConfig: text('widgets_config').notNull().default('[]'),
        updatedAt: timestamp('updated_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
    },
    (table) => [index('dashboard_layouts_userid_idx').on(table.userId)],
);

export const insertDashboardLayoutSchema = createInsertSchema(dashboardLayouts);

// Accounting periods table - stores fiscal year/period locks for year closing
export const accountingPeriods = pgTable(
    'accounting_periods',
    {
        id: text('id').primaryKey(),
        userId: text('user_id').notNull(),
        startDate: timestamp('start_date', { mode: 'date' }).notNull(),
        endDate: timestamp('end_date', { mode: 'date' }).notNull(),
        status: text('status', { enum: ['open', 'closed'] })
            .notNull()
            .default('open'),
        closedAt: timestamp('closed_at', { mode: 'date' }),
        closedBy: text('closed_by'),
        notes: text('notes'),
        createdAt: timestamp('created_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
    },
    (table) => [
        index('accounting_periods_userid_idx').on(table.userId),
        index('accounting_periods_status_idx').on(table.status),
        index('accounting_periods_startdate_idx').on(table.startDate),
        index('accounting_periods_enddate_idx').on(table.endDate),
    ],
);

export const accountingPeriodsRelations = relations(
    accountingPeriods,
    ({ many }) => ({
        transactions: many(transactions),
    }),
);

export const insertAccountingPeriodSchema = createInsertSchema(
    accountingPeriods,
    {
        startDate: z.coerce.date(),
        endDate: z.coerce.date(),
        status: z.enum(['open', 'closed']).default('open').optional(),
    },
);

// GoCardless Bank Account Data integration settings table
export const gocardlessSettings = pgTable(
    'gocardless_settings',
    {
        userId: text('user_id').primaryKey(),
        // GoCardless API credentials (encrypted)
        secretId: text('secret_id'),
        secretKey: text('secret_key'),
        // Access token for API calls (encrypted, temporary)
        accessToken: text('access_token'),
        accessTokenExpiresAt: timestamp('access_token_expires_at', {
            mode: 'date',
        }),
        // Refresh token for renewing access (encrypted)
        refreshToken: text('refresh_token'),
        refreshTokenExpiresAt: timestamp('refresh_token_expires_at', {
            mode: 'date',
        }),
        // Default accounts for bank transactions
        defaultCreditAccountId: text('default_credit_account_id').references(
            () => accounts.id,
            { onDelete: 'set null' },
        ),
        defaultDebitAccountId: text('default_debit_account_id').references(
            () => accounts.id,
            { onDelete: 'set null' },
        ),
        // Default tag for bank transactions
        defaultTagId: text('default_tag_id').references(() => tags.id, {
            onDelete: 'set null',
        }),
        // Whether the integration is enabled
        isEnabled: boolean('is_enabled').notNull().default(false),
        // Sync start date for initial transaction import
        syncFromDate: timestamp('sync_from_date', { mode: 'date' }),
        // Last sync timestamp
        lastSyncAt: timestamp('last_sync_at', { mode: 'date' }),
        createdAt: timestamp('created_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
        updatedAt: timestamp('updated_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
    },
    (table) => [index('gocardless_settings_userid_idx').on(table.userId)],
);

export const gocardlessSettingsRelations = relations(
    gocardlessSettings,
    ({ one, many }) => ({
        defaultCreditAccount: one(accounts, {
            fields: [gocardlessSettings.defaultCreditAccountId],
            references: [accounts.id],
            relationName: 'gocardlessCreditAccount',
        }),
        defaultDebitAccount: one(accounts, {
            fields: [gocardlessSettings.defaultDebitAccountId],
            references: [accounts.id],
            relationName: 'gocardlessDebitAccount',
        }),
        defaultTag: one(tags, {
            fields: [gocardlessSettings.defaultTagId],
            references: [tags.id],
        }),
        bankConnections: many(bankConnections),
    }),
);

export const insertGocardlessSettingsSchema =
    createInsertSchema(gocardlessSettings);

// Bank connections table - stores connected bank accounts via GoCardless
export const bankConnections = pgTable(
    'bank_connections',
    {
        id: text('id').primaryKey(),
        userId: text('user_id').notNull(),
        // GoCardless identifiers
        requisitionId: text('requisition_id').notNull(), // The requisition ID from GoCardless
        institutionId: text('institution_id').notNull(), // Bank identifier (e.g., "ZAGREBACKA_ZABAHR2X")
        institutionName: text('institution_name').notNull(), // Display name of the bank
        institutionLogo: text('institution_logo'), // URL to bank logo
        // Agreement details
        agreementId: text('agreement_id'), // End-user agreement ID
        agreementExpiresAt: timestamp('agreement_expires_at', { mode: 'date' }),
        // Connection status
        status: text('status', {
            enum: [
                'pending',
                'linked',
                'expired',
                'revoked',
                'suspended',
                'error',
            ],
        })
            .notNull()
            .default('pending'),
        // Last error message if any
        lastError: text('last_error'),
        // Timestamps
        createdAt: timestamp('created_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
        updatedAt: timestamp('updated_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
    },
    (table) => [
        index('bank_connections_userid_idx').on(table.userId),
        index('bank_connections_requisitionid_idx').on(table.requisitionId),
        index('bank_connections_institutionid_idx').on(table.institutionId),
        index('bank_connections_status_idx').on(table.status),
    ],
);

export const bankConnectionsRelations = relations(
    bankConnections,
    ({ one, many }) => ({
        settings: one(gocardlessSettings, {
            fields: [bankConnections.userId],
            references: [gocardlessSettings.userId],
        }),
        accounts: many(bankAccounts),
    }),
);

export const insertBankConnectionSchema = createInsertSchema(bankConnections, {
    status: z
        .enum(['pending', 'linked', 'expired', 'revoked', 'suspended', 'error'])
        .default('pending')
        .optional(),
});

// Bank accounts table - individual accounts within a bank connection
export const bankAccounts = pgTable(
    'bank_accounts',
    {
        id: text('id').primaryKey(),
        connectionId: text('connection_id')
            .notNull()
            .references(() => bankConnections.id, { onDelete: 'cascade' }),
        userId: text('user_id').notNull(),
        // GoCardless account ID
        gocardlessAccountId: text('gocardless_account_id').notNull(),
        // Account details
        iban: text('iban'),
        name: text('name'), // Account name/label
        ownerName: text('owner_name'),
        currency: text('currency').default('EUR'),
        // Linked local account for auto-mapping transactions
        linkedAccountId: text('linked_account_id').references(
            () => accounts.id,
            { onDelete: 'set null' },
        ),
        // Sync settings
        lastSyncAt: timestamp('last_sync_at', { mode: 'date' }),
        lastTransactionDate: timestamp('last_transaction_date', {
            mode: 'date',
        }),
        // Whether to sync this account
        isActive: boolean('is_active').notNull().default(true),
        createdAt: timestamp('created_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
        updatedAt: timestamp('updated_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
    },
    (table) => [
        index('bank_accounts_connectionid_idx').on(table.connectionId),
        index('bank_accounts_userid_idx').on(table.userId),
        index('bank_accounts_gocardlessaccountid_idx').on(
            table.gocardlessAccountId,
        ),
        index('bank_accounts_linkedaccountid_idx').on(table.linkedAccountId),
        index('bank_accounts_isactive_idx').on(table.isActive),
    ],
);

export const bankAccountsRelations = relations(bankAccounts, ({ one }) => ({
    connection: one(bankConnections, {
        fields: [bankAccounts.connectionId],
        references: [bankConnections.id],
    }),
    linkedAccount: one(accounts, {
        fields: [bankAccounts.linkedAccountId],
        references: [accounts.id],
        relationName: 'linkedBankAccount',
    }),
}));

export const insertBankAccountSchema = createInsertSchema(bankAccounts);

export const auditEvents = pgTable(
    'audit_events',
    {
        id: text('id').primaryKey(),
        userId: text('user_id').notNull(),
        actorUserId: text('actor_user_id'),
        actorType: text('actor_type', {
            enum: ['user', 'system', 'integration'],
        }).notNull(),
        action: text('action').notNull(),
        resourceType: text('resource_type').notNull(),
        resourceId: text('resource_id').notNull(),
        resourceLabel: text('resource_label'),
        before: jsonb('before'),
        after: jsonb('after'),
        fieldDelta: jsonb('field_delta'),
        sourceMetadata: jsonb('source_metadata'),
        requestId: text('request_id'),
        revertedFromEventId: text('reverted_from_event_id'),
        createdAt: timestamp('created_at', { mode: 'date' })
            .notNull()
            .defaultNow(),
    },
    (table) => [
        index('audit_events_userid_idx').on(table.userId),
        index('audit_events_actoruserid_idx').on(table.actorUserId),
        index('audit_events_action_idx').on(table.action),
        index('audit_events_resource_idx').on(
            table.resourceType,
            table.resourceId,
        ),
        index('audit_events_createdat_idx').on(table.createdAt),
        index('audit_events_requestid_idx').on(table.requestId),
        index('audit_events_revertedfromeventid_idx').on(
            table.revertedFromEventId,
        ),
        check(
            'audit_events_actor_type_check',
            sql`${table.actorType} in ('user', 'system', 'integration')`,
        ),
        check(
            'audit_events_action_check',
            sql`${table.action} in ('create', 'update', 'delete', 'restore', 'purge', 'import', 'sync', 'status_change', 'link', 'unlink', 'settings_update', 'integration_event')`,
        ),
    ],
);

export const insertAuditEventSchema = createInsertSchema(auditEvents);
