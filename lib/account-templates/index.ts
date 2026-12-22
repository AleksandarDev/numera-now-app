/**
 * Ready-made charts of accounts, and what happens when one meets the
 * accounts someone already has.
 */

import { genericTemplate } from './generic.ts';
import { hrRrifTemplate } from './hr-rrif.ts';
import type { AccountTemplate, TemplateAccount } from './types.ts';

export type { AccountTemplate, TemplateAccount } from './types.ts';

export const ACCOUNT_TEMPLATES: readonly AccountTemplate[] = [
    hrRrifTemplate,
    genericTemplate,
];

/**
 * The template to offer first: the Croatian plan when new customers default
 * to Croatia, the generic one otherwise.
 */
export function pickAccountTemplate(
    defaultCustomerCountry: string | null | undefined,
): AccountTemplate {
    return defaultCustomerCountry?.trim().toUpperCase() === 'HR'
        ? hrRrifTemplate
        : genericTemplate;
}

export type ExistingAccount = {
    code: string | null;
    name: string;
};

/**
 * Splits a template into the accounts to create and the ones whose code is
 * taken. A taken code is left alone: the account keeps its name, class and
 * entries, and no second account gets the code.
 */
export function planAccountTemplate(
    template: Pick<AccountTemplate, 'accounts'>,
    existing: readonly ExistingAccount[],
): {
    toCreate: TemplateAccount[];
    taken: { account: TemplateAccount; existingName: string }[];
} {
    const nameByCode = new Map<string, string>();
    for (const { code, name } of existing) {
        const key = code?.trim();
        if (key && !nameByCode.has(key)) nameByCode.set(key, name);
    }

    const toCreate: TemplateAccount[] = [];
    const taken: { account: TemplateAccount; existingName: string }[] = [];
    for (const account of template.accounts) {
        const existingName = nameByCode.get(account.code);
        if (existingName === undefined) toCreate.push(account);
        else taken.push({ account, existingName });
    }
    return { toCreate, taken };
}
