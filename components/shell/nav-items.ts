import {
    ArrowLeftRight,
    BarChart3,
    FileText,
    Landmark,
    LayoutDashboard,
    type LucideIcon,
    Settings,
    Users,
} from 'lucide-react';

export type NavBadgeKey = 'incompleteCustomers' | 'unattachedDocuments';

export type NavItem = {
    href: string;
    label: string;
    icon: LucideIcon;
    badge?: NavBadgeKey;
};

export const mainNavItems: NavItem[] = [
    { href: '/', label: 'Overview', icon: LayoutDashboard },
    { href: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
    {
        href: '/documents',
        label: 'Documents',
        icon: FileText,
        badge: 'unattachedDocuments',
    },
    {
        href: '/customers',
        label: 'Customers',
        icon: Users,
        badge: 'incompleteCustomers',
    },
    { href: '/accounts', label: 'Accounts', icon: Landmark },
    { href: '/reports', label: 'Reports', icon: BarChart3 },
];

export const settingsNavItem: NavItem = {
    href: '/settings',
    label: 'Settings',
    icon: Settings,
};

/** Sections shown directly in the mobile tab bar; the rest go under "More". */
export const mobileTabHrefs = ['/', '/transactions', '/documents', '/accounts'];

export { isActiveRoute, preservedQuery } from './nav-routing';
