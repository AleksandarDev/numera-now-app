import { redirect } from 'next/navigation';

// New transactions are created in the transaction sheet; this keeps old
// links and bookmarks working.
export default function NewTransactionPage() {
    redirect('/transactions?newTransaction=1');
}
