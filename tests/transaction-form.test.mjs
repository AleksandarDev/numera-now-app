import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    emptySplitEntry,
    formAmountToMiliunits,
    fromNewTransactionDefaults,
    getSplitTotals,
    initialSplitEntries,
    isNonZeroFormAmount,
    parseFormAmount,
    shouldAutoPromoteDraftToPending,
    toCreateTransactionInput,
    toDuplicateDefaults,
    toEditTransactionInput,
    toSplitTransactionData,
} from '../lib/transaction-form.ts';

const DATE = new Date('2026-12-01T00:00:00.000Z');
const TODAY = new Date('2026-12-13T09:00:00.000Z');

const formValues = (overrides = {}) => ({
    date: DATE,
    payeeCustomerId: 'cust_1',
    creditAccountId: 'acc_credit',
    debitAccountId: 'acc_debit',
    amount: '12.50',
    tagIds: ['tag_1'],
    notes: 'Lunch',
    ...overrides,
});

const editContext = (overrides = {}) => ({
    currentStatus: 'draft',
    existingPayee: null,
    autoDraftToPending: false,
    doubleEntryMode: false,
    ...overrides,
});

test('parseFormAmount reads decimal strings and treats junk as zero', () => {
    assert.equal(parseFormAmount('12.50'), 12.5);
    assert.equal(parseFormAmount('-3'), -3);
    assert.equal(parseFormAmount(''), 0);
    assert.equal(parseFormAmount(undefined), 0);
    assert.equal(parseFormAmount(null), 0);
    assert.equal(parseFormAmount('abc'), 0);
});

test('formAmountToMiliunits rounds to whole miliunits', () => {
    assert.equal(formAmountToMiliunits('12.50'), 12500);
    assert.equal(formAmountToMiliunits('0.1'), 100);
    // 1.005 * 1000 is 1004.999…; rounding keeps it at 1005.
    assert.equal(formAmountToMiliunits('1.005'), 1005);
    assert.equal(formAmountToMiliunits(''), 0);
});

test('isNonZeroFormAmount rejects every spelling of zero', () => {
    assert.equal(isNonZeroFormAmount('0'), false);
    assert.equal(isNonZeroFormAmount('0.00'), false);
    assert.equal(isNonZeroFormAmount(''), false);
    assert.equal(isNonZeroFormAmount(undefined), false);
    assert.equal(isNonZeroFormAmount('0.0001'), false);
    assert.equal(isNonZeroFormAmount('0.01'), true);
    assert.equal(isNonZeroFormAmount('-5'), true);
});

test('toCreateTransactionInput builds one credit and one debit entry', () => {
    assert.deepEqual(toCreateTransactionInput(formValues()), {
        date: DATE,
        payeeCustomerId: 'cust_1',
        notes: 'Lunch',
        tagIds: ['tag_1'],
        creditEntries: [
            { accountId: 'acc_credit', amount: '12.50', notes: '' },
        ],
        debitEntries: [{ accountId: 'acc_debit', amount: '12.50', notes: '' }],
    });
});

test('toCreateTransactionInput leaves out empty optional fields', () => {
    const input = toCreateTransactionInput(
        formValues({
            payeeCustomerId: '',
            notes: '',
            tagIds: [],
            creditAccountId: '',
            debitAccountId: null,
        }),
    );

    assert.equal(input.payeeCustomerId, undefined);
    assert.equal(input.notes, undefined);
    assert.equal(input.tagIds, undefined);
    assert.equal(input.creditEntries[0].accountId, '');
    assert.equal(input.debitEntries[0].accountId, '');
});

test('shouldAutoPromoteDraftToPending needs the setting, a draft and a payee', () => {
    const base = {
        autoDraftToPending: true,
        status: 'draft',
        payeeCustomerId: 'cust_1',
    };

    assert.equal(shouldAutoPromoteDraftToPending(base), true);
    assert.equal(
        shouldAutoPromoteDraftToPending({ ...base, payee: 'ACME' }),
        true,
    );
    assert.equal(
        shouldAutoPromoteDraftToPending({ ...base, autoDraftToPending: false }),
        false,
    );
    assert.equal(
        shouldAutoPromoteDraftToPending({ ...base, status: 'pending' }),
        false,
    );
    assert.equal(
        shouldAutoPromoteDraftToPending({ ...base, payeeCustomerId: '' }),
        false,
    );
    assert.equal(
        shouldAutoPromoteDraftToPending({
            ...base,
            payeeCustomerId: null,
            payee: 'Imported payee',
        }),
        true,
    );
});

test('shouldAutoPromoteDraftToPending needs both accounts in double-entry mode', () => {
    const base = {
        autoDraftToPending: true,
        doubleEntryMode: true,
        status: 'draft',
        payeeCustomerId: 'cust_1',
    };

    assert.equal(shouldAutoPromoteDraftToPending(base), false);
    assert.equal(
        shouldAutoPromoteDraftToPending({ ...base, creditAccountId: 'a' }),
        false,
    );
    assert.equal(
        shouldAutoPromoteDraftToPending({
            ...base,
            creditAccountId: 'a',
            debitAccountId: 'b',
        }),
        true,
    );
});

test('toEditTransactionInput converts the amount and keeps the status', () => {
    assert.deepEqual(toEditTransactionInput(formValues(), editContext()), {
        date: DATE,
        creditAccountId: 'acc_credit',
        debitAccountId: 'acc_debit',
        payeeCustomerId: 'cust_1',
        payee: null,
        amount: 12500,
        notes: 'Lunch',
        status: 'draft',
        tagIds: ['tag_1'],
    });
});

test('toEditTransactionInput keeps the imported payee until a customer is picked', () => {
    const withCustomer = toEditTransactionInput(
        formValues(),
        editContext({ existingPayee: 'ACME LTD' }),
    );
    assert.equal(withCustomer.payee, null);

    const withoutCustomer = toEditTransactionInput(
        formValues({ payeeCustomerId: '' }),
        editContext({ existingPayee: 'ACME LTD' }),
    );
    assert.equal(withoutCustomer.payeeCustomerId, null);
    assert.equal(withoutCustomer.payee, 'ACME LTD');
});

test('toEditTransactionInput promotes a draft when the rule allows it', () => {
    const promoted = toEditTransactionInput(
        formValues(),
        editContext({ autoDraftToPending: true, doubleEntryMode: true }),
    );
    assert.equal(promoted.status, 'pending');

    const missingAccount = toEditTransactionInput(
        formValues({ debitAccountId: '' }),
        editContext({ autoDraftToPending: true, doubleEntryMode: true }),
    );
    assert.equal(missingAccount.status, 'draft');

    const completed = toEditTransactionInput(
        formValues(),
        editContext({ autoDraftToPending: true, currentStatus: 'completed' }),
    );
    assert.equal(completed.status, 'completed');
});

test('toEditTransactionInput leaves empty accounts out and sends cleared tags', () => {
    const input = toEditTransactionInput(
        formValues({ creditAccountId: '', debitAccountId: '', tagIds: [] }),
        editContext(),
    );

    assert.equal(input.creditAccountId, undefined);
    assert.equal(input.debitAccountId, undefined);
    assert.deepEqual(input.tagIds, []);
    assert.equal(
        toEditTransactionInput(formValues({ notes: '' }), editContext()).notes,
        null,
    );
});

test('initialSplitEntries starts with the whole amount and an empty part', () => {
    assert.deepEqual(
        initialSplitEntries({
            creditAccountId: 'acc_credit',
            debitAccountId: 'acc_debit',
            amount: '100',
        }),
        [
            {
                creditAccountId: 'acc_credit',
                debitAccountId: 'acc_debit',
                amount: '100',
                notes: '',
            },
            { creditAccountId: '', debitAccountId: '', amount: '0', notes: '' },
        ],
    );
    assert.deepEqual(emptySplitEntry('acc_credit'), {
        creditAccountId: 'acc_credit',
        debitAccountId: '',
        amount: '0',
        notes: '',
    });
});

test('getSplitTotals compares parts in miliunits', () => {
    // 0.1 + 0.2 !== 0.3 in floats; in miliunits it balances.
    assert.deepEqual(
        getSplitTotals('0.3', [{ amount: '0.1' }, { amount: '0.2' }]),
        { original: 0.3, total: 0.3, difference: 0, isBalanced: true },
    );

    const short = getSplitTotals('100', [{ amount: '60' }, { amount: '30' }]);
    assert.equal(short.isBalanced, false);
    assert.equal(short.total, 90);
    assert.equal(short.difference, 10);

    const over = getSplitTotals('100', [{ amount: '60' }, { amount: '50.5' }]);
    assert.equal(over.isBalanced, false);
    assert.equal(over.difference, 10.5);

    // Off by less than a cent is still off: the split endpoint wants equality.
    assert.equal(
        getSplitTotals('10.005', [{ amount: '5' }, { amount: '5' }]).isBalanced,
        false,
    );
    assert.equal(
        getSplitTotals('10', [{ amount: '10' }, { amount: '' }]).isBalanced,
        true,
    );
});

test('toSplitTransactionData sends miliunits and drops empty notes', () => {
    assert.deepEqual(
        toSplitTransactionData([
            {
                creditAccountId: 'c1',
                debitAccountId: 'd1',
                amount: '10.10',
                notes: 'Part one',
            },
            {
                creditAccountId: 'c1',
                debitAccountId: 'd2',
                amount: '0.29',
                notes: '',
            },
        ]),
        {
            splits: [
                {
                    amount: 10100,
                    creditAccountId: 'c1',
                    debitAccountId: 'd1',
                    notes: 'Part one',
                },
                {
                    amount: 290,
                    creditAccountId: 'c1',
                    debitAccountId: 'd2',
                    notes: undefined,
                },
            ],
        },
    );
});

test('toDuplicateDefaults copies the transaction, unsigned and dated today', () => {
    assert.deepEqual(
        toDuplicateDefaults(
            {
                amount: -42.5,
                payeeCustomerId: 'cust_1',
                notes: 'Rent',
                creditAccountId: 'acc_credit',
                debitAccountId: 'acc_debit',
                tags: [{ id: 'tag_1' }, { id: 'tag_2' }],
            },
            TODAY,
        ),
        {
            date: TODAY,
            payeeCustomerId: 'cust_1',
            notes: 'Rent',
            tagIds: ['tag_1', 'tag_2'],
            creditEntries: [
                { accountId: 'acc_credit', amount: '42.5', notes: '' },
            ],
            debitEntries: [
                { accountId: 'acc_debit', amount: '42.5', notes: '' },
            ],
        },
    );
});

test('toDuplicateDefaults keeps the amount when an account is missing', () => {
    const defaults = toDuplicateDefaults(
        { amount: 20, creditAccountId: null, debitAccountId: 'acc_debit' },
        TODAY,
    );

    assert.equal(defaults.payeeCustomerId, '');
    assert.equal(defaults.notes, '');
    assert.deepEqual(defaults.tagIds, []);
    assert.deepEqual(defaults.creditEntries, [
        { accountId: '', amount: '20', notes: '' },
    ]);
    assert.equal(fromNewTransactionDefaults(defaults).amount, '20');
    assert.equal(
        toDuplicateDefaults({ amount: null }, TODAY).creditEntries[0].amount,
        '0',
    );
});

test('fromNewTransactionDefaults reads the first entry of each side', () => {
    assert.deepEqual(
        fromNewTransactionDefaults(
            toDuplicateDefaults(
                {
                    amount: 15,
                    payeeCustomerId: 'cust_1',
                    creditAccountId: 'acc_credit',
                    debitAccountId: 'acc_debit',
                },
                TODAY,
            ),
        ),
        {
            date: TODAY,
            payeeCustomerId: 'cust_1',
            notes: '',
            tagIds: [],
            creditAccountId: 'acc_credit',
            debitAccountId: 'acc_debit',
            amount: '15',
        },
    );

    assert.deepEqual(fromNewTransactionDefaults(undefined), {
        date: undefined,
        payeeCustomerId: undefined,
        notes: undefined,
        tagIds: undefined,
        creditAccountId: '',
        debitAccountId: '',
        amount: '0',
    });
});
