'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

const themes = [
    { value: 'system', label: 'System', icon: Monitor },
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
] as const;

type ThemeValue = (typeof themes)[number]['value'];

/** The theme is only known on the client; render a neutral state until then. */
function useMountedTheme() {
    const { theme, setTheme } = useTheme();
    const [mounted, setMounted] = useState(false);
    useEffect(() => setMounted(true), []);
    const current = (mounted ? theme : undefined) as ThemeValue | undefined;
    return { current, setTheme };
}

/** Segmented System / Light / Dark control. */
export function ThemeToggle({
    className,
    showLabels = false,
}: {
    className?: string;
    showLabels?: boolean;
}) {
    const { current, setTheme } = useMountedTheme();

    return (
        <div
            role="radiogroup"
            aria-label="Theme"
            className={cn(
                'inline-flex items-center gap-0.5 rounded-md border bg-muted/50 p-0.5',
                className,
            )}
        >
            {themes.map(({ value, label, icon: Icon }) => {
                const selected = current === value;
                return (
                    // biome-ignore lint/a11y/useSemanticElements: a styled radio group of icon buttons
                    <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        title={label}
                        onClick={() => setTheme(value)}
                        className={cn(
                            'flex h-7 flex-1 items-center justify-center gap-1.5 rounded px-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground',
                            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            selected &&
                                'bg-background text-foreground shadow-sm',
                        )}
                    >
                        <Icon className="size-3.5" aria-hidden="true" />
                        <span className={showLabels ? undefined : 'sr-only'}>
                            {label}
                        </span>
                    </button>
                );
            })}
        </div>
    );
}

/** Single button that cycles System → Light → Dark, for the collapsed sidebar. */
export function ThemeCycleButton({ className }: { className?: string }) {
    const { current, setTheme } = useMountedTheme();
    const index = themes.findIndex((item) => item.value === current);
    const active = themes[index === -1 ? 0 : index];
    const next = themes[(index + 1) % themes.length];
    const Icon = active.icon;

    return (
        <button
            type="button"
            onClick={() => setTheme(next.value)}
            aria-label={`Theme: ${active.label}. Switch to ${next.label}`}
            title={`Theme: ${active.label}`}
            className={cn(
                'flex h-9 w-full items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                className,
            )}
        >
            <Icon className="size-4" aria-hidden="true" />
        </button>
    );
}
