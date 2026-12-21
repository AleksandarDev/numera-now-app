import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { OpenFinancesView } from '@/features/open-finances/components/open-finances-view';
import {
    DEFAULT_PAGE_DESCRIPTION,
    pageText,
} from '@/features/open-finances/open-finances';
import { getOpenFinancesPayload } from '@/lib/services/open-finances';

// Values are calculated for each visit, and "as of" is when that happened.
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ userId: string }> };

// The metadata and the page share one lookup per request.
const loadPayload = cache((userId: string) => getOpenFinancesPayload(userId));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { userId } = await params;
    const data = await loadPayload(userId);
    if (!data) {
        return { title: 'Not available', robots: { index: false } };
    }

    const { title, description } = pageText(data);
    const summary = description ?? DEFAULT_PAGE_DESCRIPTION;
    return {
        title,
        description: summary,
        openGraph: {
            type: 'website',
            title,
            description: summary,
            siteName: 'Numera',
            images: [
                {
                    url: '/web-app-manifest-512x512.png',
                    width: 512,
                    height: 512,
                    alt: 'Numera',
                },
            ],
        },
        twitter: { card: 'summary', title, description: summary },
    };
}

export default async function OpenFinancesPage({ params }: Props) {
    const { userId } = await params;
    const data = await loadPayload(userId);
    if (!data) notFound();

    return (
        <main className="min-h-dvh">
            <OpenFinancesView data={data} />
        </main>
    );
}
