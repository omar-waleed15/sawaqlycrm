'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { resolveFirstAllowedRouteFromMap } from '@/lib/featureAccess';

export default function HomePage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading) {
      if (user) {
        if (user.role === 'client') {
          router.replace('/client');
          return;
        }
        const landing = resolveFirstAllowedRouteFromMap(user.role, user.features) || '/dashboard';
        router.replace(landing);
      } else {
        router.replace('/login');
      }
    }
  }, [user, loading, router]);

  return (
    <div className="loading-spinner">
      <div className="spinner" />
    </div>
  );
}
