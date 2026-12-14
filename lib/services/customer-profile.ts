import type { z } from 'zod';
import type { customers } from '@/db/schema';
import {
    fetchCustomerAvatarImage,
    normalizeCustomerWebsite,
} from '@/lib/customer-favicon';
import type { updateCustomerPayload } from '@/lib/finance-record-schemas';

type CustomerRow = typeof customers.$inferSelect;
type CustomerPatch = z.infer<typeof updateCustomerPayload>;
type CustomerWebsiteFields = {
    website?: string | null;
    avatarImage?: string | null;
};

export const prepareCustomerWriteValues = async <Payload extends CustomerPatch>(
    values: Payload,
    existingCustomer?: CustomerRow | null,
    preview = false,
): Promise<
    | {
          ok: true;
          values: Payload & CustomerWebsiteFields;
      }
    | {
          ok: false;
          error: string;
      }
> => {
    if (existingCustomer && values.website === undefined) {
        return { ok: true, values };
    }

    const submittedWebsite = values.website?.trim() ?? '';
    const website = normalizeCustomerWebsite(submittedWebsite);

    if (submittedWebsite && !website) {
        return {
            ok: false,
            error: 'Website must be a public http or https URL.',
        };
    }

    const shouldFetchAvatar =
        !preview &&
        !!website &&
        (website !== existingCustomer?.website ||
            !existingCustomer.avatarImage);
    const avatarImage = shouldFetchAvatar
        ? await fetchCustomerAvatarImage(website)
        : (existingCustomer?.avatarImage ?? null);

    return {
        ok: true,
        values: {
            ...values,
            website,
            avatarImage: website ? avatarImage : null,
        },
    };
};
