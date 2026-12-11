'use client';

import type * as React from 'react';
import { useSyncExternalStore } from 'react';

type PopupContainer = DocumentFragment | Element | null;

const subscribe = () => () => {};

/**
 * Where UI SDK popups mount.
 *
 * UI SDK renders open popups in place, in the browser's top layer. They leave
 * their parent's layout but not its selectors, so a parent's `space-y-*`,
 * `divide-y` or `> *` rules, and any surrounding `<form>`, would still reach
 * them. Mounting them at the end of `<body>`, the way Radix portals did, keeps
 * them clear of all of that. Keyboard order still follows the trigger.
 *
 * Returns null while rendering on the server, so popups render in place there.
 */
export function usePopupContainer(): PopupContainer {
    return useSyncExternalStore(
        subscribe,
        () => document.body,
        () => null,
    );
}

/**
 * Wraps a UI SDK popup root so its popups mount in `usePopupContainer()`
 * unless the caller passes its own `container`. Nested popups follow the
 * root's container.
 */
export function withPopupContainer<P extends { container?: PopupContainer }>(
    Root: React.ComponentType<P>,
) {
    function PopupRoot(props: P) {
        const popupContainer = usePopupContainer();
        return (
            <Root
                {...props}
                container={
                    props.container === undefined
                        ? popupContainer
                        : props.container
                }
            />
        );
    }
    PopupRoot.displayName = `WithPopupContainer(${Root.displayName ?? Root.name ?? 'Root'})`;
    return PopupRoot;
}
