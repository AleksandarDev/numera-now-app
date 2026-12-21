'use client';

import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
    MCP_FILE_READ_SCOPE,
    MCP_MANAGE_SCOPE,
    MCP_READ_SCOPE,
    MCP_WRITE_SCOPE,
} from '@/lib/mcp/oauth';

// Worded as on the consent screen (app/mcp/authorize/page.tsx), which is what
// the user approves.
const SCOPES = [
    {
        scope: MCP_READ_SCOPE,
        always: true,
        grants: 'Read your accounts, transactions, customers, document details, tags, audit history, and reports.',
    },
    {
        scope: MCP_FILE_READ_SCOPE,
        grants: 'Download the contents of your documents.',
    },
    {
        scope: MCP_MANAGE_SCOPE,
        grants: 'Create and edit records, import, split and reconcile transactions, create document types, and upload, classify or attach documents.',
    },
    {
        scope: MCP_WRITE_SCOPE,
        grants: 'Delete and restore records, including permanently deleting transactions and documents when confirmed.',
    },
];

const ALL_SCOPES = SCOPES.map(({ scope }) => scope).join(',');

function CopyButton({ value, label }: { value: string; label: string }) {
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        if (!copied) return;
        const timeout = setTimeout(() => setCopied(false), 2000);
        return () => clearTimeout(timeout);
    }, [copied]);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
        } catch {
            toast.error('Couldn’t copy. Select the text and copy it instead.');
        }
    };

    return (
        <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={copy}
            aria-label={copied ? 'Copied' : label}
            title={copied ? 'Copied' : label}
        >
            {copied ? (
                <Check className="size-4 text-positive" aria-hidden="true" />
            ) : (
                <Copy className="size-4" aria-hidden="true" />
            )}
        </Button>
    );
}

function CommandLine({ command }: { command: string }) {
    return (
        <div className="flex items-center gap-2 rounded-md border bg-muted/40 py-1 pl-3 pr-1">
            <code className="min-w-0 flex-1 whitespace-pre-wrap break-all py-1 font-mono text-xs">
                {command}
            </code>
            <CopyButton value={command} label="Copy command" />
        </div>
    );
}

function ClientSteps({
    name,
    children,
}: {
    name: string;
    children: React.ReactNode;
}) {
    return (
        <div className="space-y-2">
            <h3 className="text-sm font-medium">{name}</h3>
            {children}
        </div>
    );
}

export function McpSettings({ endpoint }: { endpoint: string }) {
    return (
        <>
            <Card>
                <CardHeader>
                    <CardTitle className="text-lg">Server URL</CardTitle>
                    <p className="text-sm text-muted-foreground">
                        Clients connect over Streamable HTTP. When one connects,
                        Numera opens in your browser so you can sign in and
                        review what it asks for.
                    </p>
                </CardHeader>
                <CardContent>
                    <CommandLine command={endpoint} />
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle className="text-lg">Connect a client</CardTitle>
                </CardHeader>
                <CardContent className="space-y-5">
                    <ClientSteps name="Claude Code">
                        <CommandLine
                            command={`claude mcp add --transport http numera ${endpoint}`}
                        />
                        <p className="text-sm text-muted-foreground">
                            Then run <code className="font-mono">/mcp</code> in
                            Claude Code and sign in.
                        </p>
                    </ClientSteps>
                    <ClientSteps name="Codex">
                        <CommandLine
                            command={`codex mcp add numera --url ${endpoint}`}
                        />
                        <p className="text-sm text-muted-foreground">
                            If sign-in doesn’t start by itself, run:
                        </p>
                        <CommandLine command="codex mcp login numera" />
                    </ClientSteps>
                    <ClientSteps name="Other clients">
                        <p className="text-sm text-muted-foreground">
                            Add the server URL as a remote MCP server, then sign
                            in when the client asks.
                        </p>
                    </ClientSteps>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle className="text-lg">
                        What a client can do
                    </CardTitle>
                    <p className="text-sm text-muted-foreground">
                        A client gets read access unless it asks for more. The
                        consent screen lists everything it asks for before you
                        allow it.
                    </p>
                </CardHeader>
                <CardContent className="space-y-4">
                    <dl className="divide-y rounded-md border">
                        {SCOPES.map(({ scope, always, grants }) => (
                            <div
                                key={scope}
                                className="grid gap-1 px-4 py-3 xl:grid-cols-[11rem_minmax(0,1fr)] xl:gap-4"
                            >
                                <dt className="flex flex-wrap items-center gap-2 self-start">
                                    <code className="font-mono text-xs font-medium">
                                        {scope}
                                    </code>
                                    {always && (
                                        <Badge variant="neutral">Always</Badge>
                                    )}
                                </dt>
                                <dd className="text-sm text-muted-foreground">
                                    {grants}
                                </dd>
                            </div>
                        ))}
                    </dl>
                    <div className="space-y-2">
                        <p className="text-sm text-muted-foreground">
                            To ask for every scope from Codex:
                        </p>
                        <CommandLine
                            command={`codex mcp login numera --scopes ${ALL_SCOPES}`}
                        />
                    </div>
                    <p className="text-sm text-muted-foreground">
                        A connection only reaches your own Numera account. It
                        lasts until the client signs out, or until it goes
                        unused for 30 days, and a year at most.
                    </p>
                </CardContent>
            </Card>
        </>
    );
}
