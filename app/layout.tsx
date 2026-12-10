import { ClerkProvider } from '@clerk/nextjs';
import { Inter } from 'next/font/google';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { type PropsWithChildren, Suspense } from 'react';
import { Toaster } from '@/components/ui/sonner';
import { siteConfig } from '@/config';
import QueryProvider from '@/providers/query-provider';
import { SheetProvider } from '@/providers/sheet-provider';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
    ...siteConfig,
    appleWebApp: {
        title: 'Numera',
        statusBarStyle: 'default',
    },
};
export const viewport: Viewport = {
    // Matches the light app canvas (bg-muted/40 over white)
    themeColor: '#f8fafc',
    // Lets the mobile tab bar pad for the home indicator via safe-area insets
    viewportFit: 'cover',
};

export default function RootLayout({ children }: PropsWithChildren) {
    return (
        <ClerkProvider>
            <html lang="en">
                <body className={inter.className}>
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
                </body>
            </html>
        </ClerkProvider>
    );
}
