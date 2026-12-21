import { Loader2 } from 'lucide-react';

export default function SettingsLoading() {
    return (
        <div role="status" className="flex h-40 items-center justify-center">
            <Loader2
                className="size-6 animate-spin text-muted-foreground"
                aria-hidden="true"
            />
            <span className="sr-only">Loading settings</span>
        </div>
    );
}
