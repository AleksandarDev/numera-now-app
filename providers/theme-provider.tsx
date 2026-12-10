'use client';

import { ThemeProvider as NextThemesProvider, useTheme } from 'next-themes';
import { type PropsWithChildren, useEffect } from 'react';

/** Browser chrome colours; must match --canvas in app/globals.css. */
export const THEME_COLORS = {
    light: '#f8fafc',
    dark: '#020817',
} as const;

/**
 * The theme-color meta tags follow the OS setting by media query. When the
 * user picks a theme that differs from the OS, point both tags at it.
 */
function ThemeColorSync() {
    const { resolvedTheme } = useTheme();

    useEffect(() => {
        if (resolvedTheme !== 'light' && resolvedTheme !== 'dark') return;
        for (const meta of document.querySelectorAll<HTMLMetaElement>(
            'meta[name="theme-color"]',
        )) {
            meta.content = THEME_COLORS[resolvedTheme];
        }
    }, [resolvedTheme]);

    return null;
}

export function ThemeProvider({ children }: PropsWithChildren) {
    return (
        <NextThemesProvider
            attribute="class"
            defaultTheme="system"
            enableSystem
            disableTransitionOnChange
        >
            <ThemeColorSync />
            {children}
        </NextThemesProvider>
    );
}
