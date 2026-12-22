export type PageTextDraft = {
    value: string;
    status: 'editing' | 'saving' | 'failed' | 'saved';
};

// Each field has its own save in progress. Guard the write synchronously,
// even if another blur fires before React has disabled the input.
export function createPageTextEditor(
    onChange: (draft: PageTextDraft | null) => void,
) {
    let draft: PageTextDraft | null = null;
    let awaitingEcho: string | undefined;
    function update(next: PageTextDraft | null) {
        draft = next;
        onChange(next);
    }

    return {
        edit(value: string) {
            if (draft?.status !== 'saving')
                update({ value, status: 'editing' });
        },
        sync(serverValue: string) {
            if (awaitingEcho !== undefined) {
                if (serverValue !== awaitingEcho) return;
                awaitingEcho = undefined;
            }
            if (draft?.value === serverValue && draft.status !== 'saving') {
                update(null);
            }
        },
        async save(
            serverValue: string,
            persist: (value: string) => Promise<unknown>,
            trigger: 'blur' | 'retry',
        ) {
            // Tabbing past a failed field to its Retry button must not
            // submit again. A successful write can also precede its refetch.
            if (draft?.status !== (trigger === 'blur' ? 'editing' : 'failed'))
                return;
            const { value } = draft;
            if (value === (awaitingEcho ?? serverValue)) {
                update(
                    awaitingEcho === undefined
                        ? null
                        : { value, status: 'saved' },
                );
                return;
            }

            update({ value, status: 'saving' });
            try {
                await persist(value);
                awaitingEcho = value;
                update({ value, status: 'saved' });
            } catch {
                update({ value, status: 'failed' });
            }
        },
    };
}
