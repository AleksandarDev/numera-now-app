/** @type {import('next').NextConfig} */
const nextConfig = {
    experimental: {
        // reactCompiler: true
    },
    async headers() {
        return [
            {
                source: '/mcp/authorize',
                headers: [
                    {
                        key: 'Content-Security-Policy',
                        value: "frame-ancestors 'none'",
                    },
                    { key: 'Referrer-Policy', value: 'no-referrer' },
                    { key: 'X-Frame-Options', value: 'DENY' },
                ],
            },
        ];
    },
    async redirects() {
        return [
            {
                source: '/audit',
                destination: '/settings?section=audit',
                permanent: false,
            },
        ];
    },
    images: {
        remotePatterns: [
            {
                protocol: 'https',
                hostname: 'enablebanking.com',
                pathname: '/brands/**',
            },
        ],
    },
};

export default nextConfig;
