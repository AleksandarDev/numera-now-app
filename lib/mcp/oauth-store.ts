import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Redis } from '@upstash/redis';

import {
    type AuthorizationRequest,
    MCP_OAUTH_ACCESS_TOKEN_PREFIX,
    type McpScope,
    type OAuthClient,
    type OAuthTokens,
} from './oauth.ts';

const REFRESH_TOKEN_PREFIX = 'numera_rt_';
const CODE_PREFIX = 'numera_code_';

const HOUR = 60 * 60;
const DAY = 24 * HOUR;
const ACCESS_LIFETIME = HOUR;
const GRANT_IDLE_LIFETIME = 30 * DAY;
const GRANT_LIFETIME = 365 * DAY;
const CLIENT_LIFETIME = GRANT_LIFETIME;
const AUTHORIZATION_LIFETIME = 10 * 60;
const CODE_LIFETIME = 60;
const REFRESH_REPLAY_GRACE = 30;
const SPENT_REFRESH_HISTORY_SIZE = 5;

type StoredGrant = {
    userId: string;
    clientId: string;
    resource: string;
    scopes: McpScope[];
    accessHash: string;
    refreshHash: string;
    expiresAt: number;
    accessExpiresAt: number;
};

const namespace = `numera:mcp:oauth:{${process.env.VERCEL_ENV ?? 'local'}}`;
const redisUrl =
    process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
const redisToken =
    process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
const redis =
    redisUrl && redisToken
        ? new Redis({
              url: redisUrl,
              token: redisToken,
              automaticDeserialization: false,
          })
        : null;

const getRedis = () => {
    if (!redis) {
        throw new Error('Numera MCP OAuth storage is unavailable.');
    }

    return redis;
};

const hash = (value: string) =>
    createHash('sha256').update(value).digest('hex');
const newId = () => randomBytes(18).toString('base64url');
const idPattern = /^[A-Za-z0-9_-]{24}$/;
const secretPattern = /^[A-Za-z0-9_-]{43}$/;
const nowSeconds = () => Math.floor(Date.now() / 1000);

const clientKey = (id: string, resource: string) =>
    `${namespace}:client:${hash(resource)}:${hash(id)}`;
const requestKey = (id: string) => `${namespace}:request:${id}`;
const codeKey = (id: string) => `${namespace}:code:${id}`;
const grantKey = (id: string) => `${namespace}:grant:${id}`;

const createSecret = (prefix: string, id: string) => {
    const secret = randomBytes(32).toString('base64url');
    return { value: `${prefix}${id}.${secret}`, hash: hash(secret) };
};

const parseSecret = (value: string, prefix: string) => {
    if (value.length !== prefix.length + 68 || !value.startsWith(prefix)) {
        return null;
    }
    const [id, secret] = value.slice(prefix.length).split('.');
    return idPattern.test(id) && secretPattern.test(secret)
        ? { id, hash: hash(secret) }
        : null;
};

const parseStored = <T>(value: unknown): T | null =>
    typeof value === 'string' ? (JSON.parse(value) as T) : null;

// Upstash directs EVAL to the primary. Replica reads could miss a newly written
// request or accept an access token after another instance revoked it.
const getStored = async <T>(key: string) =>
    parseStored<T>(
        await getRedis().eval("return redis.call('GET', KEYS[1])", [key], []),
    );

export const createClient = async (client: OAuthClient, resource: string) => {
    const store = getRedis();
    await store.set(
        clientKey(client.clientId, resource),
        JSON.stringify(client),
        { ex: CLIENT_LIFETIME },
    );
};

export const getClient = (clientId: string, resource: string) =>
    getStored<OAuthClient>(clientKey(clientId, resource));

export const storeAuthorization = async (request: AuthorizationRequest) => {
    const requestId = newId();
    await getRedis().set(requestKey(requestId), JSON.stringify(request), {
        ex: AUTHORIZATION_LIFETIME,
    });
    return requestId;
};

export const getAuthorization = async (requestId: string) =>
    idPattern.test(requestId)
        ? getStored<AuthorizationRequest>(requestKey(requestId))
        : null;

// Consuming the browser request and issuing the code must happen in one write.
const completeAuthorizationScript = `
local request = redis.call('GET', KEYS[1])
if not request then return false end
if ARGV[1] == 'yes' then
    local code = cjson.encode({
        request = cjson.decode(request),
        userId = ARGV[2],
        hash = ARGV[3]
    })
    redis.call('SET', KEYS[2], code, 'EX', ARGV[4])
end
redis.call('DEL', KEYS[1])
return request
`;

export const completeAuthorization = async (
    requestId: string,
    userId: string,
    approve: boolean,
) => {
    if (!idPattern.test(requestId)) {
        return null;
    }
    const codeId = newId();
    const code = createSecret(CODE_PREFIX, codeId);
    const raw = await getRedis().eval(
        completeAuthorizationScript,
        [requestKey(requestId), codeKey(codeId)],
        [approve ? 'yes' : 'no', userId, code.hash, CODE_LIFETIME],
    );
    const request = parseStored<AuthorizationRequest>(raw);
    return request ? { request, code: approve ? code.value : null } : null;
};

// A failed verifier or mismatched client/resource leaves the real request usable.
const exchangeAuthorizationCodeScript = `
local raw = redis.call('GET', KEYS[1])
if not raw then return false end
local code = cjson.decode(raw)
local request = code.request
if code.hash ~= ARGV[1] or request.clientId ~= ARGV[2]
    or request.redirectUri ~= ARGV[3] or request.resource ~= ARGV[4]
    or request.codeChallenge ~= ARGV[5] then return false end

if code.used then
    redis.call('DEL', KEYS[2])
    return false
end

local grant = {
    userId = code.userId,
    clientId = request.clientId,
    resource = request.resource,
    scopes = request.scopes,
    accessHash = ARGV[6],
    refreshHash = ARGV[7],
    accessExpiresAt = tonumber(ARGV[8]),
    expiresAt = tonumber(ARGV[9])
}
local grantJson = cjson.encode(grant)
code.used = true
redis.call('SET', KEYS[1], cjson.encode(code), 'KEEPTTL')
redis.call('SET', KEYS[2], grantJson, 'EX', ARGV[10])
return grantJson
`;

const toTokens = (
    raw: unknown,
    accessToken: string,
    refreshToken: string,
    now: number,
): OAuthTokens | null => {
    const grant = parseStored<StoredGrant>(raw);
    return grant
        ? {
              accessToken,
              refreshToken,
              expiresIn: grant.accessExpiresAt - now,
              scopes: grant.scopes,
          }
        : null;
};

export const exchangeAuthorizationCode = async ({
    code,
    clientId,
    redirectUri,
    resource,
    codeChallenge,
}: {
    code: string;
    clientId: string;
    redirectUri: string;
    resource: string;
    codeChallenge: string;
}) => {
    const parsed = parseSecret(code, CODE_PREFIX);
    if (!parsed) {
        return null;
    }
    const access = createSecret(MCP_OAUTH_ACCESS_TOKEN_PREFIX, parsed.id);
    const refresh = createSecret(REFRESH_TOKEN_PREFIX, parsed.id);
    const now = nowSeconds();
    const raw = await getRedis().eval(
        exchangeAuthorizationCodeScript,
        [codeKey(parsed.id), grantKey(parsed.id)],
        [
            parsed.hash,
            clientId,
            redirectUri,
            resource,
            codeChallenge,
            access.hash,
            refresh.hash,
            now + ACCESS_LIFETIME,
            now + GRANT_LIFETIME,
            GRANT_IDLE_LIFETIME,
        ],
    );
    return toTokens(raw, access.value, refresh.value, now);
};

// A concurrent retry during the grace period fails without disrupting the
// successful rotation. Later replay of a recognized token revokes the grant.
const refreshAccessTokenScript = `
local raw = redis.call('GET', KEYS[1])
if not raw then return false end
local grant = cjson.decode(raw)
local now = tonumber(ARGV[4])
if grant.clientId ~= ARGV[2] or grant.resource ~= ARGV[3]
    or grant.expiresAt <= now then return false end

local spent = grant.spentRefresh or {}
if grant.refreshHash ~= ARGV[1] then
    for _, token in ipairs(spent) do
        if token.hash == ARGV[1] then
            if token.rotatedAt + tonumber(ARGV[10]) <= now then
                redis.call('DEL', KEYS[1])
            end
            return false
        end
    end
    return false
end

if ARGV[5] ~= '' then
    local requested = cjson.decode(ARGV[5])
    local permitted = {}
    for _, scope in ipairs(grant.scopes) do permitted[scope] = true end
    for _, scope in ipairs(requested) do
        if not permitted[scope] then return false end
    end
    grant.scopes = requested
end

table.insert(spent, { hash = grant.refreshHash, rotatedAt = now })
if #spent > tonumber(ARGV[11]) then table.remove(spent, 1) end
grant.spentRefresh = spent
grant.accessHash = ARGV[6]
grant.refreshHash = ARGV[7]
grant.accessExpiresAt = math.min(now + tonumber(ARGV[8]), grant.expiresAt)
local ttl = math.min(grant.expiresAt - now, tonumber(ARGV[9]))
local updated = cjson.encode(grant)
redis.call('SET', KEYS[1], updated, 'EX', ttl)
return updated
`;

export const refreshAccessToken = async ({
    refreshToken,
    clientId,
    resource,
    scopes,
}: {
    refreshToken: string;
    clientId: string;
    resource: string;
    scopes?: McpScope[];
}) => {
    const parsed = parseSecret(refreshToken, REFRESH_TOKEN_PREFIX);
    if (!parsed) {
        return null;
    }
    const access = createSecret(MCP_OAUTH_ACCESS_TOKEN_PREFIX, parsed.id);
    const refresh = createSecret(REFRESH_TOKEN_PREFIX, parsed.id);
    const now = nowSeconds();
    const raw = await getRedis().eval(
        refreshAccessTokenScript,
        [grantKey(parsed.id)],
        [
            parsed.hash,
            clientId,
            resource,
            now,
            scopes ? JSON.stringify(scopes) : '',
            access.hash,
            refresh.hash,
            ACCESS_LIFETIME,
            GRANT_IDLE_LIFETIME,
            REFRESH_REPLAY_GRACE,
            SPENT_REFRESH_HISTORY_SIZE,
        ],
    );
    return toTokens(raw, access.value, refresh.value, now);
};

const revokeTokenScript = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local grant = cjson.decode(raw)
if grant.clientId ~= ARGV[1] or grant.resource ~= ARGV[2]
    or grant[ARGV[3]] ~= ARGV[4] then return 0 end
return redis.call('DEL', KEYS[1])
`;

export const revokeToken = async ({
    token,
    clientId,
    resource,
}: {
    token: string;
    clientId: string;
    resource: string;
}) => {
    const access = parseSecret(token, MCP_OAUTH_ACCESS_TOKEN_PREFIX);
    const parsed = access ?? parseSecret(token, REFRESH_TOKEN_PREFIX);
    if (!parsed) {
        return;
    }
    await getRedis().eval(
        revokeTokenScript,
        [grantKey(parsed.id)],
        [
            clientId,
            resource,
            access ? 'accessHash' : 'refreshHash',
            parsed.hash,
        ],
    );
};

export const verifyAccessToken = async (token: string, resource: string) => {
    const parsed = parseSecret(token, MCP_OAUTH_ACCESS_TOKEN_PREFIX);
    if (!parsed) {
        return null;
    }
    const grant = await getStored<StoredGrant>(grantKey(parsed.id));
    if (
        !grant ||
        grant.resource !== resource ||
        grant.accessExpiresAt <= nowSeconds() ||
        !timingSafeEqual(
            Buffer.from(grant.accessHash, 'hex'),
            Buffer.from(parsed.hash, 'hex'),
        )
    ) {
        return null;
    }
    return {
        clientId: grant.clientId,
        userId: grant.userId,
        scopes: grant.scopes,
        expiresAt: grant.accessExpiresAt,
    };
};

const limitRequestScript = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return count
`;

export const limitOAuthRequest = async (key: string, limit: number) => {
    const hour = Math.floor(nowSeconds() / HOUR);
    const count = await getRedis().eval(
        limitRequestScript,
        [`${namespace}:limit:${hour}:${hash(key)}`],
        [HOUR],
    );
    return Number(count) <= limit;
};
