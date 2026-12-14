import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';

// Supply a native tool adapter when the session already exposes Numera. The
// standalone entry point below reuses Codex's project-specific OAuth client.
export async function bookkeepingSession({ catalog, call, expectedUser }) {
    const tools = await catalog();
    if (!Object.hasOwn(tools, 'numera_whoami'))
        throw Error(
            'Missing Numera tools. Check the workspace, server name and OAuth login.',
        );
    const identity = await call('numera_whoami', {});
    if (
        !identity?.userId ||
        identity.source !== 'mcp' ||
        (expectedUser && expectedUser !== identity.userId)
    )
        throw Error('Numera account mismatch.');
    const discovery = new Map();
    return {
        identity,
        tools: Object.keys(tools)
            .filter((name) => name.startsWith('numera_'))
            .sort(),
        async run({ tool, arguments: args = {} }) {
            if (typeof tool !== 'string')
                throw Error('A tool name is required.');
            if (tool === 'stripe_api_search' || tool === 'stripe_api_details') {
                if (!args.stripe_context || typeof args.livemode !== 'boolean')
                    throw Error('Specify Stripe account and mode.');
                // Cache only successful API discovery for this task, never account data.
                const key = JSON.stringify([
                    tool,
                    Object.entries(args).sort(([a], [b]) => a.localeCompare(b)),
                ]);
                if (!discovery.has(key)) {
                    const result = Promise.resolve()
                        .then(() => call(tool, args))
                        .catch((error) => {
                            discovery.delete(key);
                            throw error;
                        });
                    discovery.set(key, result);
                }
                return discovery.get(key);
            }
            if (!tool.startsWith('numera_') || !Object.hasOwn(tools, tool))
                throw Error('Tool unavailable. Check the granted scopes.');
            if (tools[tool].annotations?.readOnlyHint !== true && !expectedUser)
                throw Error(
                    'Set --expect-user to the verified Numera user ID for mutations.',
                );
            return call(tool, args);
        },
    };
}

function rpcTransport(child) {
    const reader = createInterface({ input: child.stdout });
    const pending = new Map();
    let seq = 0;
    const send = (message) =>
        child.stdin.write(
            `${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`,
        );
    const fail = () => {
        for (const respond of pending.values()) respond({ error: true });
    };
    child.once('error', fail);
    child.stdin.on('error', fail);
    reader.once('close', fail);
    reader.on('line', (line) => {
        let message;
        try {
            message = JSON.parse(line);
        } catch {
            return;
        }
        if (message.method) {
            if (message.id !== undefined)
                send({
                    id: message.id,
                    error: {
                        code: -32601,
                        message: 'Interactive request unavailable',
                    },
                });
            return;
        }
        pending.get(message.id)?.(message);
    });
    return async (method, params, notify = false) => {
        if (notify) {
            send({ method, params });
            return;
        }
        const id = ++seq;
        return new Promise((ok, reject) => {
            const timeout = setTimeout(() => {
                pending.delete(id);
                reject(
                    Error(
                        `${method} timed out. Check the outcome before retrying.`,
                    ),
                );
            }, 120000);
            pending.set(id, (message) => {
                pending.delete(id);
                clearTimeout(timeout);
                if (message.error)
                    reject(
                        Error(
                            `${method} failed. Check project configuration and authentication.`,
                        ),
                    );
                else ok(message.result);
            });
            send({ id, method, params });
        });
    };
}

export async function codexSession(rpc, { cwd, server, expectedUser, origin }) {
    await rpc('initialize', {
        clientInfo: { name: 'numera_bookkeeping', version: '1.0' },
        capabilities: { experimentalApi: true },
    });
    await rpc('initialized', {}, true);
    const { thread } = await rpc('thread/start', { ephemeral: true, cwd });
    const threadId = thread.id;
    const status = async (serverName) => {
        const { data } = await rpc('mcpServerStatus/list', {
            threadId,
            serverName,
        });
        const entry = data.find((s) => s.name === serverName);
        if (!entry || entry.toolsError || !entry.tools)
            throw Error(
                'MCP catalog unavailable. Verify the workspace and login.',
            );
        return entry;
    };
    let stripe;
    return bookkeepingSession({
        expectedUser,
        catalog: async () => {
            const entry = await status(server);
            if (entry.httpOrigin !== origin || entry.authStatus !== 'oAuth')
                throw Error('Unexpected Numera origin or authentication mode.');
            return entry.tools;
        },
        call: async (tool, args) => {
            let target = server;
            if (tool.startsWith('stripe_')) {
                target = 'codex_apps';
                stripe ??= await status(target);
                const name = [`stripe.${tool}`, `stripe_${tool}`, tool].find(
                    (key) => Object.hasOwn(stripe.tools, key),
                );
                if (!name)
                    throw Error(
                        'Stripe discovery unavailable in this client. Use the connected Stripe plugin.',
                    );
                tool = name;
            }
            const result = await rpc('mcpServer/tool/call', {
                threadId,
                server: target,
                tool,
                arguments: args,
            });
            if (result.isError)
                throw Error(
                    result.structuredContent?.error ??
                        'Tool failed. Check inputs and permissions.',
                );
            if (result.structuredContent) return result.structuredContent;
            const value = result.content?.[0]?.text;
            if (!value) throw Error('Empty tool result.');
            try {
                return JSON.parse(value);
            } catch {
                return value;
            }
        },
    });
}

async function main() {
    const { values } = parseArgs({
        options: {
            workspace: { type: 'string', default: process.cwd() },
            server: { type: 'string', default: 'numera' },
            origin: { type: 'string', default: 'https://app.numera.now' },
            'expect-user': { type: 'string' },
            check: { type: 'boolean', default: false },
        },
    });
    const cwd = resolve(values.workspace);
    const child = spawn('codex', ['app-server', '--stdio'], {
        cwd,
        stdio: ['pipe', 'pipe', 'ignore'],
    });
    try {
        const session = await codexSession(rpcTransport(child), {
            cwd,
            server: values.server,
            expectedUser: values['expect-user'],
            origin: values.origin,
        });
        console.log(
            JSON.stringify({
                identity: session.identity,
                tools: session.tools,
            }),
        );
        if (values.check) return;
        for await (const line of createInterface({ input: process.stdin })) {
            if (!line.trim()) continue;
            let request;
            try {
                request = JSON.parse(line);
            } catch {
                throw Error('Invalid JSON line.');
            }
            console.log(JSON.stringify(await session.run(request)));
        }
    } finally {
        child.stdin.end();
        child.kill();
    }
}
if (import.meta.main)
    main().catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
    });
