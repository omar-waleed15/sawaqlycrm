import { Router, Response } from 'express';
import { supabaseAdmin } from '../lib/supabase';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { requireAnyFeature } from '../middleware/featureAccess';

const router = Router();
const projectsAccess = requireAnyFeature([
  'dashboard.sales_panel',
  'finance.tab.overview',
  'finance.tab.contracts',
  'tasks',
]);

function isMissingProjectsTableError(error: any): boolean {
  const code = String(error?.code || '');
  const message = String(error?.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    message.includes('schema cache') ||
    message.includes('does not exist')
  );
}

// GET /api/projects — List all projects (with client details)
router.get('/', authMiddleware, projectsAccess, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { data, error } = await supabaseAdmin
      .from('projects')
      .select(`
        *,
        client:clients(id, name, company, email, phone, status)
      `)
      .order('created_at', { ascending: false });

    if (error) {
      if (isMissingProjectsTableError(error)) {
        res.json({ projects: [] });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ projects: data });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch projects' });
  }
});

// POST /api/projects — Create a new project
router.post('/', authMiddleware, projectsAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { client_id, name, description, status, budget, start_date, end_date } = req.body;

  if (!name || !client_id) {
    res.status(400).json({ error: 'Project name and Client are required' });
    return;
  }

  try {
    const { data, error } = await supabaseAdmin
      .from('projects')
      .insert({
        client_id,
        name,
        description: description || null,
        status: status || 'active',
        budget: budget ? Number(budget) : 0,
        start_date: start_date || null,
        end_date: end_date || null,
      })
      .select()
      .single();

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    // Refetch to include client relation
    const { data: projectWithClient, error: refetchError } = await supabaseAdmin
      .from('projects')
      .select(`
        *,
        client:clients(id, name, company, email, phone, status)
      `)
      .eq('id', data.id)
      .single();

    if (refetchError) {
      res.status(201).json({ project: data });
      return;
    }

    res.status(201).json({ project: projectWithClient });
  } catch (err) {
    res.status(500).json({ error: 'Failed to create project' });
  }
});

// PUT /api/projects/:id — Update a project
router.put('/:id', authMiddleware, projectsAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;
  const { client_id, name, description, status, budget, start_date, end_date } = req.body;

  try {
    const updates: Record<string, any> = {};
    if (client_id !== undefined) updates.client_id = client_id;
    if (name !== undefined) updates.name = name;
    if (description !== undefined) updates.description = description;
    if (status !== undefined) updates.status = status;
    if (budget !== undefined) updates.budget = budget ? Number(budget) : 0;
    if (start_date !== undefined) updates.start_date = start_date || null;
    if (end_date !== undefined) updates.end_date = end_date || null;

    const { data, error } = await supabaseAdmin
      .from('projects')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    // Refetch to include client relation
    const { data: projectWithClient, error: refetchError } = await supabaseAdmin
      .from('projects')
      .select(`
        *,
        client:clients(id, name, company, email, phone, status)
      `)
      .eq('id', data.id)
      .single();

    if (refetchError) {
      res.json({ project: data });
      return;
    }

    res.json({ project: projectWithClient });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update project' });
  }
});

// DELETE /api/projects/:id — Delete a project
router.delete('/:id', authMiddleware, projectsAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;

  try {
    const { error } = await supabaseAdmin
      .from('projects')
      .delete()
      .eq('id', id);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ message: 'Project deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete project' });
  }
});

export default router;
