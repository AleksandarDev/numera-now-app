import type { AccountClass } from '../accounting.ts';

/**
 * One account of a template: code, name, class. Codes nest by prefix, and
 * every level adds one character, because the reports add a group up from
 * the codes exactly one character longer than its own.
 */
export type TemplateAccount = {
    code: string;
    name: string;
    accountClass: AccountClass;
    /**
     * `neutral` for every template account. The other two make an account
     * refuse one side of an entry, which blocks refunds, corrections and the
     * year-end closing entries.
     */
    accountType: 'neutral';
    /** Group accounts only carry the sum of the accounts under them. */
    isReadOnly: boolean;
};

export type AccountTemplate = {
    id: 'hr-rrif' | 'generic';
    name: string;
    description: string;
    accounts: TemplateAccount[];
};

/** A group account with the codes under it. */
export type TemplateGroup = {
    code: string;
    name: string;
    accountClass: AccountClass;
    groups: {
        code: string;
        name: string;
        accounts: [code: string, name: string][];
    }[];
};

/** The groups as a flat list, every parent before its children. */
export function flattenTemplate(groups: TemplateGroup[]): TemplateAccount[] {
    return groups.flatMap(({ code, name, accountClass, groups: children }) => {
        const account = (
            accountCode: string,
            accountName: string,
            isReadOnly: boolean,
        ): TemplateAccount => ({
            code: accountCode,
            name: accountName,
            accountClass,
            accountType: 'neutral',
            isReadOnly,
        });

        return [
            account(code, name, true),
            ...children.flatMap((group) => [
                account(group.code, group.name, true),
                ...group.accounts.map(([leafCode, leafName]) =>
                    account(leafCode, leafName, false),
                ),
            ]),
        ];
    });
}
