import { Bell, Settings, Target, Users, Wallet, type LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  shortLabel?: string;
  icon: LucideIcon;
}

export const PRIMARY_NAV: NavItem[] = [
  { to: '/app/money', label: 'My Money', shortLabel: 'Money', icon: Wallet },
  { to: '/app/spaces', label: 'Shared Spaces', shortLabel: 'Spaces', icon: Users },
  { to: '/app/goals', label: 'Goals', icon: Target },
];

export const SECONDARY_NAV: NavItem[] = [
  { to: '/app/notifications', label: 'Notifications', icon: Bell },
  { to: '/app/settings', label: 'Settings', icon: Settings },
];

export const ALL_NAV: NavItem[] = [...PRIMARY_NAV, ...SECONDARY_NAV];
