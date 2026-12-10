import { cookies } from 'next/headers';
import { AppSidebar } from '@/components/shell/app-sidebar';
import { MobileTabBar } from '@/components/shell/mobile-tab-bar';
import { SIDEBAR_COLLAPSED_COOKIE } from '@/components/shell/sidebar-cookie';

type Props = {
    children: React.ReactNode;
};

const DashboardLayout = async ({ children }: Props) => {
    const cookieStore = await cookies();
    const sidebarCollapsed =
        cookieStore.get(SIDEBAR_COLLAPSED_COOKIE)?.value === '1';

    return (
        <div className="flex min-h-dvh bg-muted/40">
            <AppSidebar defaultCollapsed={sidebarCollapsed} />
            {/* Bottom padding keeps content clear of the mobile tab bar */}
            <main className="min-w-0 flex-1 pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0">
                {children}
            </main>
            <MobileTabBar />
        </div>
    );
};

export default DashboardLayout;
