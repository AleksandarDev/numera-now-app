import { auth, currentUser } from '@clerk/nextjs/server';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { Button } from '@/components/ui/button';
import {
    MCP_FILE_READ_SCOPE,
    MCP_MANAGE_SCOPE,
    MCP_WRITE_SCOPE,
    oauthCallback,
} from '@/lib/mcp/oauth';
import { completeAuthorization, getAuthorization } from '@/lib/mcp/oauth-store';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Connect to Numera' };

type Props = {
    searchParams: Promise<{ request?: string | string[] }>;
};

export default async function AuthorizeMcp({ searchParams }: Props) {
    const requestParam = (await searchParams).request;
    if (typeof requestParam !== 'string') notFound();
    const requestId = requestParam;

    const request = await getAuthorization(requestId);
    if (!request) {
        return (
            <main className="mx-auto max-w-lg px-6 py-20">
                <h1 className="text-2xl font-semibold">
                    Connection link expired
                </h1>
                <p className="mt-3 text-muted-foreground">
                    Start sign-in again from your coding tool.
                </p>
            </main>
        );
    }

    const resourceHost = new URL(request.resource).host;
    if ((await headers()).get('host') !== resourceHost) notFound();

    const consentPath = `/mcp/authorize?request=${encodeURIComponent(requestId)}`;
    const session = await auth();
    if (!session.userId || !session.sessionId) {
        return session.redirectToSignIn({
            returnBackUrl: new URL(consentPath, request.resource).href,
        });
    }
    const { sessionId } = session;
    const email = (await currentUser())?.primaryEmailAddress?.emailAddress;
    const write = request.scopes.includes(MCP_WRITE_SCOPE);
    const manage = request.scopes.includes(MCP_MANAGE_SCOPE);
    const download = request.scopes.includes(MCP_FILE_READ_SCOPE);
    const callbackHost = new URL(request.redirectUri).hostname;

    async function decide(form: FormData) {
        'use server';

        const viewer = await auth();
        if (
            !viewer.userId ||
            viewer.sessionId !== sessionId ||
            (await headers()).get('host') !== resourceHost
        ) {
            redirect(consentPath);
        }
        const decision = form.get('decision');
        if (decision !== 'allow' && decision !== 'deny') {
            redirect(consentPath);
        }
        const result = await completeAuthorization(
            requestId,
            viewer.userId,
            decision === 'allow',
        );
        if (!result) redirect(consentPath);

        redirect(oauthCallback(result.request, result.code));
    }

    return (
        <main className="mx-auto max-w-lg px-6 py-20">
            <section className="space-y-5 rounded-xl border bg-card p-6 text-card-foreground shadow-sm">
                <div className="space-y-2">
                    <h1 className="text-2xl font-semibold">
                        Connect to Numera
                    </h1>
                    <p className="text-muted-foreground">
                        <bdi className="font-medium text-foreground">
                            {request.name}
                        </bdi>{' '}
                        is requesting access to your Numera account.
                    </p>
                    {email && (
                        <p className="break-all text-sm text-muted-foreground">
                            Signed in as {email}
                        </p>
                    )}
                </div>
                <ul className="ml-5 list-disc space-y-2 text-sm">
                    <li>
                        Read your accounts, transactions, customers, document
                        details, tags, audit history, and reports.
                    </li>
                    {download && (
                        <li>Download the contents of your documents.</li>
                    )}
                    {manage && (
                        <li>
                            Create and edit records, import, split and reconcile
                            transactions, create document types, and upload,
                            classify or attach documents.
                        </li>
                    )}
                    {write && (
                        <li>
                            Delete and restore records, including permanently
                            deleting transactions and documents when confirmed.
                        </li>
                    )}
                </ul>
                <p className="break-all text-sm text-muted-foreground">
                    This request will return to <bdi>{callbackHost}</bdi>.
                </p>
                <form action={decide} className="flex flex-wrap gap-3">
                    <Button type="submit" name="decision" value="allow">
                        Allow {write || manage ? 'read and write' : 'read-only'}{' '}
                        access
                    </Button>
                    <Button
                        type="submit"
                        name="decision"
                        value="deny"
                        variant="outline"
                    >
                        Deny
                    </Button>
                </form>
            </section>
        </main>
    );
}
