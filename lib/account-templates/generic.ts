import {
    type AccountTemplate,
    flattenTemplate,
    type TemplateGroup,
} from './types.ts';

/** A small chart of accounts that isn't tied to any country's rules. */
const groups: TemplateGroup[] = [
    {
        code: '1',
        name: 'Assets',
        accountClass: 'asset',
        groups: [
            {
                code: '10',
                name: 'Cash and bank',
                accounts: [
                    ['100', 'Bank account'],
                    ['101', 'Savings account'],
                    ['102', 'Cash'],
                    ['103', 'Payment providers'],
                ],
            },
            {
                code: '11',
                name: 'Receivables',
                accounts: [
                    ['110', 'Accounts receivable'],
                    ['111', 'Other receivables'],
                    ['112', 'Input VAT'],
                ],
            },
            {
                code: '12',
                name: 'Prepayments and inventory',
                accounts: [
                    ['120', 'Prepaid expenses'],
                    ['121', 'Inventory'],
                ],
            },
            {
                code: '15',
                name: 'Fixed assets',
                accounts: [
                    ['150', 'Equipment'],
                    ['151', 'Vehicles'],
                    ['152', 'Software and licences'],
                    ['159', 'Accumulated depreciation'],
                ],
            },
        ],
    },
    {
        code: '2',
        name: 'Liabilities',
        accountClass: 'liability',
        groups: [
            {
                code: '20',
                name: 'Payables',
                accounts: [
                    ['200', 'Accounts payable'],
                    ['201', 'Credit card'],
                    ['202', 'Accrued expenses'],
                    ['203', 'Customer prepayments'],
                ],
            },
            {
                code: '21',
                name: 'Taxes and payroll',
                accounts: [
                    ['210', 'Output VAT'],
                    ['211', 'Income tax payable'],
                    ['212', 'Wages payable'],
                    ['213', 'Payroll taxes payable'],
                ],
            },
            {
                code: '25',
                name: 'Loans',
                accounts: [
                    ['250', 'Bank loans'],
                    ['251', 'Loans from owners'],
                ],
            },
        ],
    },
    {
        code: '3',
        name: 'Equity',
        accountClass: 'equity',
        groups: [
            {
                code: '30',
                name: 'Capital',
                accounts: [
                    ['300', 'Owner capital'],
                    ['301', 'Owner drawings'],
                ],
            },
            {
                code: '31',
                name: 'Results',
                accounts: [
                    ['310', 'Retained earnings'],
                    ['311', 'Profit or loss for the year'],
                ],
            },
        ],
    },
    {
        code: '4',
        name: 'Income',
        accountClass: 'income',
        groups: [
            {
                code: '40',
                name: 'Sales',
                accounts: [
                    ['400', 'Sales of services'],
                    ['401', 'Sales of products'],
                    ['402', 'Discounts and refunds'],
                ],
            },
            {
                code: '49',
                name: 'Other income',
                accounts: [
                    ['490', 'Interest received'],
                    ['491', 'Exchange gains'],
                    ['499', 'Other income'],
                ],
            },
        ],
    },
    {
        code: '5',
        name: 'Cost of sales',
        accountClass: 'expense',
        groups: [
            {
                code: '50',
                name: 'Direct costs',
                accounts: [
                    ['500', 'Cost of goods sold'],
                    ['501', 'Subcontractors'],
                    ['502', 'Materials'],
                    ['503', 'Shipping'],
                ],
            },
        ],
    },
    {
        code: '6',
        name: 'Operating expenses',
        accountClass: 'expense',
        groups: [
            {
                code: '60',
                name: 'People',
                accounts: [
                    ['600', 'Wages and salaries'],
                    ['601', 'Payroll taxes'],
                    ['602', 'Travel'],
                    ['603', 'Training'],
                ],
            },
            {
                code: '61',
                name: 'Office',
                accounts: [
                    ['610', 'Rent'],
                    ['611', 'Utilities'],
                    ['612', 'Office supplies'],
                    ['613', 'Phone and internet'],
                    ['614', 'Software subscriptions'],
                    ['615', 'Repairs and maintenance'],
                ],
            },
            {
                code: '62',
                name: 'Services',
                accounts: [
                    ['620', 'Accounting and legal'],
                    ['621', 'Marketing and advertising'],
                    ['622', 'Insurance'],
                    ['623', 'Bank and payment fees'],
                    ['624', 'Meals and entertainment'],
                ],
            },
            {
                code: '69',
                name: 'Other operating expenses',
                accounts: [
                    ['690', 'Depreciation'],
                    ['691', 'Bad debts'],
                    ['699', 'Other expenses'],
                ],
            },
        ],
    },
    {
        code: '7',
        name: 'Interest and taxes',
        accountClass: 'expense',
        groups: [
            {
                code: '70',
                name: 'Interest and exchange losses',
                accounts: [
                    ['700', 'Interest paid'],
                    ['701', 'Exchange losses'],
                ],
            },
            {
                code: '71',
                name: 'Taxes',
                accounts: [
                    ['710', 'Income tax'],
                    ['711', 'Other taxes and fees'],
                ],
            },
        ],
    },
];

export const genericTemplate: AccountTemplate = {
    id: 'generic',
    name: 'General business plan',
    description:
        'A small set of accounts for any country, for services and products.',
    accounts: flattenTemplate(groups),
};
