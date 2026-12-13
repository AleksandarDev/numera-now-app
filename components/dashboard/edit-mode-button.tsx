'use client';

import { Check, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useDashboardStore } from '@/lib/widgets/store';

export function EditModeButton() {
    const { isEditMode, toggleEditMode } = useDashboardStore();

    return (
        <Button
            variant="secondary"
            size="icon"
            onClick={toggleEditMode}
            // Sits above the mobile tab bar
            className="size-12 fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-50 rounded-full shadow-lg lg:bottom-6 lg:right-6"
            aria-label={isEditMode ? 'Exit edit mode' : 'Enter edit mode'}
            title={isEditMode ? 'Exit edit mode' : 'Edit dashboard'}
        >
            {isEditMode ? (
                <Check className="size-6 shrink-0" />
            ) : (
                <Pencil className="size-6 shrink-0" />
            )}
        </Button>
    );
}
