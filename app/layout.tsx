import { ClerkProvider } from '@clerk/nextjs';
import { Inter } from 'next/font/google';
// Declares UI SDK's cascade layer before any other styles (see the UI SDK
// styling guide), so the app's own styles always win over it.
import '@ui-sdk/core/layer.css';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { type PropsWithChildren, Suspense } from 'react';
import { Toaster } from '@/components/ui/sonner';
import { siteConfig } from '@/config';
import QueryProvider from '@/providers/query-provider';
import { SheetProvider } from '@/providers/sheet-provider';
import { THEME_COLORS, ThemeProvider } from '@/providers/theme-provider';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
    ...siteConfig,
    appleWebApp: {
        title: 'Numera',
        statusBarStyle: 'default',
    },
};
export const viewport: Viewport = {
    // Matches the app canvas in each colour scheme
    themeColor: [
        { media: '(prefers-color-scheme: light)', color: THEME_COLORS.light },
        { media: '(prefers-color-scheme: dark)', color: THEME_COLORS.dark },
    ],
    // Lets the mobile tab bar pad for the home indicator via safe-area insets
    viewportFit: 'cover',
};

/**
 * Clerk's components read our design tokens, so the user menu and sign-in
 * follow light and dark mode with the rest of the app.
 */
const clerkAppearance = {
    variables: {
        colorPrimary: 'hsl(var(--primary))',
        colorPrimaryForeground: 'hsl(var(--primary-foreground))',
        colorBackground: 'hsl(var(--popover))',
        colorForeground: 'hsl(var(--popover-foreground))',
        colorMuted: 'hsl(var(--muted))',
        colorMutedForeground: 'hsl(var(--muted-foreground))',
        colorNeutral: 'hsl(var(--foreground))',
        colorInput: 'hsl(var(--background))',
        colorInputForeground: 'hsl(var(--foreground))',
        colorBorder: 'hsl(var(--border))',
        colorRing: 'hsl(var(--ring))',
        colorDanger: 'hsl(var(--destructive))',
        colorSuccess: 'hsl(var(--positive))',
        colorWarning: 'hsl(var(--warning))',
    },
};

export default function RootLayout({ children }: PropsWithChildren) {
    return (
        <ClerkProvider appearance={clerkAppearance}>
            {/* next-themes sets the class on <html> before hydration */}
            <html lang="en" suppressHydrationWarning>
                <body className={inter.className}>
                    <ThemeProvider>
                        <QueryProvider>
                            <Suspense>
                                <NuqsAdapter>
                                    <SheetProvider />
                                    <Toaster
                                        // Keep toasts above the mobile tab bar
                                        mobileOffset={{
                                            bottom: 'calc(4rem + env(safe-area-inset-bottom) + 12px)',
                                        }}
                                    />
                                    {children}
                                </NuqsAdapter>
                            </Suspense>
                        </QueryProvider>
                    </ThemeProvider>
                </body>
            </html>
        </ClerkProvider>
    );
}
