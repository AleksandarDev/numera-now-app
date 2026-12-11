'use client';

import { bindPersistentLayer } from '@ui-sdk/core';
import { useTheme } from 'next-themes';
import * as React from 'react';
import { Toaster as Sonner } from 'sonner';

type ToasterProps = React.ComponentProps<typeof Sonner>;

/**
 * Keeps an overlay from another package above UI SDK's modals. The wrapper
 * joins the browser's top layer and is bound as a persistent layer, so a modal
 * dialog or sheet neither covers it nor makes it inert, and pressing inside it
 * doesn't dismiss the modal. The classes take the browser's popover box off
 * the wrapper, so the overlay keeps its own fixed position.
 */
function AboveModals({ children }: { children: React.ReactNode }) {
    const ref = React.useRef<HTMLDivElement>(null);

    React.useEffect(() => {
        const wrapper = ref.current;
        if (!wrapper) return;
        wrapper.showPopover();
        const release = bindPersistentLayer(wrapper);
        return () => {
            release();
            wrapper.hidePopover();
        };
    }, []);

    return (
        <div
            ref={ref}
            popover="manual"
            className="inset-auto m-0 h-0 w-0 overflow-visible border-0 bg-transparent p-0 text-inherit"
        >
            {children}
        </div>
    );
}

const Toaster = ({ ...props }: ToasterProps) => {
    const { theme = 'system' } = useTheme();

    return (
        <AboveModals>
            <Sonner
                theme={theme as ToasterProps['theme']}
                className="toaster group"
                toastOptions={{
                    classNames: {
                        toast: 'group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg',
                        description: 'group-[.toast]:text-muted-foreground',
                        actionButton:
                            'group-[.toast]:bg-primary group-[.toast]:text-primary-foreground',
                        cancelButton:
                            'group-[.toast]:bg-muted group-[.toast]:text-muted-foreground',
                    },
                }}
                {...props}
            />
        </AboveModals>
    );
};

export { AboveModals, Toaster };
