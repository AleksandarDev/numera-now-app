export function AccountName({
    account,
    accountCode,
}: {
    account: string;
    accountCode?: string | null;
}) {
    // Divs, not paragraphs: this renders inside the account picker's trigger
    // button.
    return (
        <div className="flex min-w-0 flex-col">
            <div
                className="line-clamp-1 text-sm text-secondary-foreground"
                title={account}
            >
                {account}
            </div>
            <div className="font-mono text-xs text-foreground opacity-60 leading-none">
                {accountCode}
            </div>
        </div>
    );
}
