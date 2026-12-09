'use client';

import { useEffect, useMemo, useState } from 'react';
import { socialApi } from '@/lib/api';

export interface ConnectNetworkOption {
  value: string;
  label: string;
}

const ALL_OPTIONS: ConnectNetworkOption[] = [
  { value: 'instagram', label: 'Instagram (includes DMs)' },
  { value: 'facebook', label: 'Facebook Page' },
  // Outstand's managed TikTok app; connects personal and business TikTok accounts.
  { value: 'tiktok-business', label: 'TikTok (personal or business)' },
  // Only offered when the organization has added its own TikTok developer app in Outstand.
  { value: 'tiktok', label: 'TikTok (own app)' },
  { value: 'youtube', label: 'YouTube' },
  { value: 'linkedin', label: 'LinkedIn' },
  { value: 'x', label: 'X (Twitter)' },
  { value: 'threads', label: 'Threads' },
  { value: 'pinterest', label: 'Pinterest' },
  { value: 'google_business', label: 'Google Business Profile' },
];

/** Options for a network list: only those configured in Outstand, once that list has loaded. */
export function connectNetworkOptions(configured: string[] | null): ConnectNetworkOption[] {
  if (!configured) return ALL_OPTIONS.filter((o) => o.value !== 'tiktok');
  return ALL_OPTIONS.filter((o) => configured.includes(o.value));
}

/** Networks the user can connect accounts for, based on what is set up in Outstand. */
export function useConnectNetworkOptions(): ConnectNetworkOption[] {
  const [configured, setConfigured] = useState<string[] | null>(null);
  useEffect(() => {
    let alive = true;
    socialApi
      .listNetworks()
      .then((res) => {
        if (alive && Array.isArray(res.configured)) setConfigured(res.configured);
      })
      .catch(() => {
        // Keep the full list; the server still explains an unconfigured network on connect.
      });
    return () => {
      alive = false;
    };
  }, []);
  return useMemo(() => connectNetworkOptions(configured), [configured]);
}
