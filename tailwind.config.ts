import type { Config } from 'tailwindcss';
import animate from 'tailwindcss-animate';

/** A status colour: text colour, text on a solid fill, and a soft tint. */
const statusColor = (name: string) => ({
    DEFAULT: `hsl(var(--${name}))`,
    foreground: `hsl(var(--${name}-foreground))`,
    soft: `hsl(var(--${name}-soft))`,
});

/** A token colour with its foreground pair. */
const tokenColor = (name: string) => ({
    DEFAULT: `hsl(var(--${name}))`,
    foreground: `hsl(var(--${name}-foreground))`,
});

/**
 * The type scale: Tailwind's default sizes at 87.5%, so `text-base` is 14px.
 * Line heights scale with them, and from 5xl up they stay at 1.
 */
const scale = 0.875;
const size = (rem: number, lineHeight: number | '1') =>
    [
        `${rem * scale}rem`,
        { lineHeight: lineHeight === '1' ? '1' : `${lineHeight * scale}rem` },
    ] as [string, { lineHeight: string }];

const config = {
    darkMode: ['class'],
    content: [
        './components/**/*.{ts,tsx}',
        './app/**/*.{ts,tsx}',
        './features/**/*.{ts,tsx}',
        './hooks/**/*.{ts,tsx}',
        './lib/**/*.{ts,tsx}',
        './providers/**/*.{ts,tsx}',
    ],
    prefix: '',
    theme: {
        container: {
            center: true,
            padding: '2rem',
            screens: {
                '2xl': '1400px',
            },
        },
        fontSize: {
            xs: size(0.75, 1),
            sm: size(0.875, 1.25),
            base: size(1, 1.5),
            lg: size(1.125, 1.75),
            xl: size(1.25, 1.75),
            '2xl': size(1.5, 2),
            '3xl': size(1.875, 2.25),
            '4xl': size(2.25, 2.5),
            '5xl': size(3, '1'),
            '6xl': size(3.75, '1'),
            '7xl': size(4.5, '1'),
            '8xl': size(6, '1'),
            '9xl': size(8, '1'),
        },
        extend: {
            colors: {
                border: 'hsl(var(--border))',
                input: 'hsl(var(--input))',
                ring: 'hsl(var(--ring))',
                background: 'hsl(var(--background))',
                foreground: 'hsl(var(--foreground))',
                canvas: 'hsl(var(--canvas))',
                primary: tokenColor('primary'),
                secondary: tokenColor('secondary'),
                tertiary: tokenColor('tertiary'),
                destructive: tokenColor('destructive'),
                muted: tokenColor('muted'),
                accent: tokenColor('accent'),
                popover: tokenColor('popover'),
                card: {
                    ...tokenColor('card'),
                    transparent: 'hsl(var(--card-transparent))',
                },
                positive: statusColor('positive'),
                negative: statusColor('negative'),
                warning: statusColor('warning'),
                info: statusColor('info'),
                chart: {
                    1: 'hsl(var(--chart-1))',
                    2: 'hsl(var(--chart-2))',
                    3: 'hsl(var(--chart-3))',
                    4: 'hsl(var(--chart-4))',
                    5: 'hsl(var(--chart-5))',
                },
            },
            borderRadius: {
                lg: 'var(--radius)',
                md: 'calc(var(--radius) - 2px)',
                sm: 'calc(var(--radius) - 4px)',
            },
        },
    },
    plugins: [animate],
} satisfies Config;

export default config;
