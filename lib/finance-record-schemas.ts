import { z } from 'zod';
import {
    insertAccountSchema,
    insertCustomerSchema,
    insertTagSchema,
} from '../db/schema.ts';

export const createAccountPayload = insertAccountSchema.pick({
    name: true,
    code: true,
    isOpen: true,
    isReadOnly: true,
    accountType: true,
    accountClass: true,
    openingBalance: true,
});

export const updateAccountPayload = createAccountPayload.partial().extend({
    accountType: createAccountPayload.shape.accountType
        .removeDefault()
        .optional(),
    openingBalance: createAccountPayload.shape.openingBalance
        .unwrap()
        .removeDefault()
        .optional(),
});

export const createCustomerPayload = insertCustomerSchema
    .pick({
        name: true,
        friendlyName: true,
        website: true,
        vatNumber: true,
        address: true,
        contactEmail: true,
        contactTelephone: true,
        country: true,
        isOwnFirm: true,
    })
    .extend({
        name: z.string().min(1),
        website: z.string().max(2048).nullable().optional(),
    });

export const updateCustomerPayload = createCustomerPayload.partial();

export const createTagPayload = insertTagSchema.pick({
    name: true,
    color: true,
    tagType: true,
});

export const updateTagPayload = createTagPayload.partial().extend({
    tagType: createTagPayload.shape.tagType.unwrap().removeDefault().optional(),
});
