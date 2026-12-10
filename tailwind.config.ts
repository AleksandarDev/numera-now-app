import { config as signalcoConfig } from '@signalco/ui-themes-minimal-app/config';
import type { Config } from 'tailwindcss';

/** A status colour: text colour, text on a solid fill, and a soft tint. */
const statusColor = (name: string) => ({
    DEFAULT: `hsl(var(--${name}))`,
    foreground: `hsl(var(--${name}-foreground))`,
    soft: `hsl(var(--${name}-soft))`,
});

const config = {
    darkMode: ['class'],
    content: [
        './components/**/*.{ts,tsx}',
        './app/**/*.{ts,tsx}',
        './features/**/*.{ts,tsx}',
        './hooks/**/*.{ts,tsx}',
        './lib/**/*.{ts,tsx}',
        './providers/**/*.{ts,tsx}',
        './node_modules/@signalco/ui-primitives/**/*.{js,ts,jsx,tsx,mdx}',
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
        extend: {
            colors: {
                canvas: 'hsl(var(--canvas))',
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
        },
    },
    // The preset already registers tailwindcss-animate
    presets: [signalcoConfig],
} satisfies Config;

export default config;
