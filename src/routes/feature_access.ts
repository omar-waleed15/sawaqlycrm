import { Router, Response } from 'express';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { ownerOnly } from '../middleware/roleCheck';
import { supabaseAdmin } from '../lib/supabase';
import {
  FEATURE_CATALOG,
  GRANTABLE_FEATURE_ROLES,
} from '../lib/featureCatalog';
import {
  createDefaultFeatureAccessPolicy,
  getFeatureAccessPolicy,
  resolveUserFeatures,
  saveFeatureAccessPolicy,
} from '../lib/featureAccess';

const router = Router();

// GET /api/feature-access/me — Effective resolved feature map for logged-in user
router.get('/me', authMiddleware, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const policy = await getFeatureAccessPolicy();
    const features = await resolveUserFeatures(req.user);
    res.json({
      features,
      policyVersion: policy.version,
      updatedAt: policy.updated_at,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to load feature access permissions' });
  }
});

// GET /api/feature-access/policy — Full catalog, roles, policy & staff users (owner only)
router.get('/policy', authMiddleware, ownerOnly, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const [policy, usersResult] = await Promise.all([
      getFeatureAccessPolicy(),
      supabaseAdmin
        .from('profiles')
        .select('id, name, email, role, avatar_url')
        .neq('role', 'client')
        .order('name', { ascending: true }),
    ]);

    if (usersResult.error) {
      res.status(500).json({ error: usersResult.error.message });
      return;
    }

    res.json({
      catalog: FEATURE_CATALOG,
      roles: GRANTABLE_FEATURE_ROLES,
      policy,
      users: (usersResult.data || []).filter((u) => u.role !== 'owner'),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to load feature access policy' });
  }
});

// PUT /api/feature-access/policy — Save updated role baselines and/or user overrides (owner only)
router.put('/policy', authMiddleware, ownerOnly, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const current = await getFeatureAccessPolicy();
    const body = req.body && typeof req.body === 'object' ? req.body : {};

    // Support either full { roles, users } replacement or merged partial update
    const nextInput = {
      ...current,
      roles: body.roles !== undefined ? body.roles : current.roles,
      users: body.users !== undefined ? body.users : current.users,
    };

    const saved = await saveFeatureAccessPolicy(nextInput, req.user?.id, 'update_policy');
    res.json({ policy: saved });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to save feature access policy' });
  }
});

// POST /api/feature-access/reset — Reset all defaults, one role, or clear one user's overrides (owner only)
router.post('/reset', authMiddleware, ownerOnly, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { scope = 'all', role, userId } = req.body || {};
    const defaults = createDefaultFeatureAccessPolicy();
    const current = await getFeatureAccessPolicy();

    let nextPolicy = current;
    let auditAction = 'reset_all';

    if (scope === 'role' && typeof role === 'string' && defaults.roles[role]) {
      nextPolicy = {
        ...current,
        roles: {
          ...current.roles,
          [role]: { ...defaults.roles[role] },
        },
      };
      auditAction = `reset_role:${role}`;
    } else if (scope === 'user' && typeof userId === 'string') {
      const nextUsers = { ...current.users };
      delete nextUsers[userId];
      nextPolicy = {
        ...current,
        users: nextUsers,
      };
      auditAction = `reset_user:${userId}`;
    } else {
      nextPolicy = defaults;
      auditAction = 'reset_all';
    }

    const saved = await saveFeatureAccessPolicy(nextPolicy, req.user?.id, auditAction);
    res.json({ policy: saved });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to reset feature access policy' });
  }
});

export default router;
