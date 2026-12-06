import { Response, NextFunction } from 'express';
import { AuthRequest } from './auth';
import { isAnyFeatureEnabledForUser, isFeatureEnabledForUser } from '../lib/featureAccess';

/**
 * Require a specific CRM feature key to be enabled for the authenticated user.
 * Owners bypass automatically inside isFeatureEnabledForUser.
 */
export function requireFeature(featureKey: string) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      if (req.user.role === 'owner') {
        next();
        return;
      }

      const allowed = await isFeatureEnabledForUser(req.user, featureKey);
      if (!allowed) {
        res.status(403).json({
          error: 'This feature is disabled for your account by the administrator.',
          code: 'FEATURE_DISABLED',
          feature: featureKey,
        });
        return;
      }

      next();
    } catch (err) {
      console.error('Feature access check error:', err);
      res.status(500).json({ error: 'Failed to verify feature permissions' });
    }
  };
}

/**
 * Require at least one of the listed CRM feature keys to be enabled for the user.
 */
export function requireAnyFeature(featureKeys: string[]) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      if (req.user.role === 'owner') {
        next();
        return;
      }

      const allowed = await isAnyFeatureEnabledForUser(req.user, featureKeys);
      if (!allowed) {
        res.status(403).json({
          error: 'This feature is disabled for your account by the administrator.',
          code: 'FEATURE_DISABLED',
          features: featureKeys,
        });
        return;
      }

      next();
    } catch (err) {
      console.error('Feature access check error:', err);
      res.status(500).json({ error: 'Failed to verify feature permissions' });
    }
  };
}
