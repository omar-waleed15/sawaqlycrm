'use client';

import { useEffect, useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { socialApi } from '@/lib/api';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Loader2, CheckCircle2, AlertCircle } from 'lucide-react';

interface PendingOAuthAccount {
  id: string | number;
  name?: string;
  nickname?: string;
  username?: string;
}

function getErrMsg(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function OAuthCallbackInner() {
  const router = useRouter();
  const sp = useSearchParams();

  const sessionToken =
    sp.get('session') || sp.get('sessionToken') || sp.get('session_token') || sp.get('token');
  const network = sp.get('network') || '';
  const clientId = sp.get('clientId') || '';
  const oauthError = sp.get('error');

  const [loading, setLoading] = useState(!oauthError);
  const [pendingAccounts, setPendingAccounts] = useState<PendingOAuthAccount[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [finalizing, setFinalizing] = useState(false);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(oauthError);

  useEffect(() => {
    if (oauthError) return;

    const handleReturn = async () => {
      try {
        if (sessionToken) {
          const res = await socialApi.getPendingOAuth(sessionToken);
          const list = (
            res?.data?.availablePages ||
            res?.availablePages ||
            res?.accounts ||
            res?.pages ||
            (Array.isArray(res?.data) ? res.data : [])
          ) as PendingOAuthAccount[];
          if (Array.isArray(list) && list.length > 0) {
            setPendingAccounts(list);
            setSelectedIds(list.map((p) => String(p.id)));
            setLoading(false);
            return;
          }
        }
        // Single-account OAuth flow (IG / TikTok / X / etc.): sync accounts & return
        await socialApi.syncAccounts();
        setDoneMessage('Social account connected successfully! Synced with Outstand.');
        setLoading(false);
      } catch (err: unknown) {
        setErrorMessage(getErrMsg(err, 'Failed completing OAuth callback'));
        setLoading(false);
      }
    };

    void handleReturn();
  }, [sessionToken, oauthError]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleFinalize = async () => {
    if (!sessionToken || selectedIds.length === 0) return;
    setFinalizing(true);
    try {
      const res = await socialApi.finalizePendingOAuth(sessionToken, {
        accountIds: selectedIds,
        clientId: clientId || undefined,
        network: network || undefined,
      });
      setDoneMessage(
        res.autoAssigned
          ? 'Connected the page to this client and queued a 30-day post backfill.'
          : `Connected ${selectedIds.length} page(s). Pages are only auto-assigned when you connect one at a time, so assign these to their clients in Social → Accounts.`
      );
    } catch (err: unknown) {
      setErrorMessage(getErrMsg(err, 'Failed finalizing selected pages'));
    } finally {
      setFinalizing(false);
    }
  };

  const backHref = clientId ? `/dashboard/closed-clients/${clientId}?tab=socialHub` : '/dashboard/social';

  return (
    <div className="page-container fade-in max-w-lg py-12">
      <Card className="border border-border shadow-sm">
        <CardContent className="p-6 space-y-4">
          {loading ? (
            <div className="py-8 flex flex-col items-center gap-3 text-center">
              <Loader2 className="size-8 animate-spin text-[#1D61E7]" />
              <p className="text-sm font-medium">Completing social account connection...</p>
            </div>
          ) : errorMessage ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-rose-600 font-semibold">
                <AlertCircle className="size-5" />
                <span>Connection Error</span>
              </div>
              <p className="text-sm text-muted-foreground">{errorMessage}</p>
              <Button className="bg-[#1D61E7] hover:bg-[#1553c7] text-white" onClick={() => router.replace(backHref)}>
                Back to CRM
              </Button>
            </div>
          ) : doneMessage ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-600 font-semibold">
                <CheckCircle2 className="size-5" />
                <span>{doneMessage}</span>
              </div>
              <Button className="bg-[#1D61E7] hover:bg-[#1553c7] text-white" onClick={() => router.replace(backHref)}>
                Return to Client Portal
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              <h2 className="text-lg font-bold">Select Pages / Accounts to Connect</h2>
              <p className="text-xs text-muted-foreground">
                Choose the page(s) belonging to this client so Outstand subscribes webhooks and metrics only for them:
              </p>
              <div className="divide-y divide-border border border-border rounded-xl max-h-72 overflow-y-auto">
                {pendingAccounts.map((acc) => {
                  const id = String(acc.id);
                  const checked = selectedIds.includes(id);
                  return (
                    <label
                      key={id}
                      className="p-3 flex items-center gap-3 cursor-pointer hover:bg-muted/40"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(id)}
                        className="size-4 accent-[#1D61E7] rounded"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">
                          {acc.name || acc.nickname || acc.username || id}
                        </div>
                        {acc.username && (
                          <div className="text-xs text-muted-foreground">@{acc.username}</div>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => router.replace(backHref)}>
                  Cancel
                </Button>
                <Button
                  className="bg-[#1D61E7] hover:bg-[#1553c7] text-white"
                  disabled={finalizing || selectedIds.length === 0}
                  onClick={handleFinalize}
                >
                  {finalizing && <Loader2 className="size-4 animate-spin me-1.5" />}
                  Connect Selected ({selectedIds.length})
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function OutstandOAuthCallbackPage() {
  return (
    <Suspense fallback={<div className="p-10 flex justify-center"><Loader2 className="size-6 animate-spin" /></div>}>
      <OAuthCallbackInner />
    </Suspense>
  );
}
