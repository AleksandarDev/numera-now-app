import { clerkMiddleware, getAuth } from '@hono/clerk-auth';
import { Hono } from 'hono';

import { getOnboardingState } from '@/lib/onboarding';
import { getOnboardingFacts } from '@/lib/services/onboarding';

const app = new Hono()
    // The setup checklist. Nothing is stored per step: each one is done when
    // the books say so, wherever the work was done.
    .get('/', clerkMiddleware(), async (ctx) => {
        const auth = getAuth(ctx);

        if (!auth?.userId) {
            return ctx.json({ error: 'Unauthorized.' }, 401);
        }

        const facts = await getOnboardingFacts(auth.userId);

        return ctx.json({
            data: {
                ...getOnboardingState(facts),
                doubleEntryMode: facts.doubleEntryMode,
                accountCount: facts.accountCount,
                transactionCount: facts.transactionCount,
                documentTypeCount: facts.documentTypeCount,
                hasBankConnection: facts.hasBankConnection,
                hasStripeConnection: facts.hasStripeConnection,
            },
        });
    });

export default app;
