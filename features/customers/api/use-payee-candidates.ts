import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InferResponseType } from 'hono';
import { toast } from 'sonner';

import { countLabel } from '@/hooks/use-undoable-delete';
import { throwIfNotOk } from '@/lib/api-response';
import { client } from '@/lib/hono';

type PayeeCandidate = InferResponseType<
    (typeof client.api.customers)['payee-candidates']['$get'],
    200
>['data'][number];

/** Payees in the transactions that aren't a customer yet. */
export const useGetPayeeCandidates = () =>
    useQuery<PayeeCandidate[]>({
        queryKey: ['payee-candidates'],
        queryFn: async () => {
            const response =
                await client.api.customers['payee-candidates'].$get();

            if (!response.ok) {
                throw new Error('Failed to fetch payees');
            }

            const { data } = await response.json();
            return data;
        },
        // Importing, linking or editing transactions elsewhere changes them.
        staleTime: 0,
    });

/** Makes a customer of each payee and links its transactions. */
export const useCreateCustomersFromPayees = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: async (payees: string[]) => {
            const response = await client.api.customers['from-payees'].$post({
                json: { payees },
            });
            await throwIfNotOk(response, 'Couldn’t create the customers');
            const body = await response.json();
            if (!('data' in body)) {
                throw new Error('Couldn’t create the customers');
            }
            return body.data;
        },
        onSuccess: ({ customers, linkedTransactionCount }) => {
            toast.success(
                `${countLabel(customers.length, 'customer')} created, ${countLabel(linkedTransactionCount, 'transaction')} linked`,
            );
        },
        onError: (error) => {
            toast.error(error.message);
        },
        // After a failure too: "these payees have changed" needs a new list.
        onSettled: () => {
            for (const queryKey of [
                ['payee-candidates'],
                ['customers'],
                ['transactions'],
                ['transaction'],
                ['summary'],
            ]) {
                queryClient.invalidateQueries({ queryKey });
            }
        },
    });
};
