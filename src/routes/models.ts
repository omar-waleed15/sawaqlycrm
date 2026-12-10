import { Router, Response } from 'express';
import multer from 'multer';
import { supabaseAdmin } from '../lib/supabase';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { requireFeature } from '../middleware/featureAccess';

const router = Router();

const modelsReadAccess = requireFeature('team.tab.models');
const modelsManageAccess = requireFeature('team.tab.models.manage');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15MB per model photo
  fileFilter: (_req, file, cb) => {
    if (file.mimetype && file.mimetype.toLowerCase().startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed for model photos'));
    }
  },
});

function isMissingModelsTable(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    ((msg.includes('team_models') || msg.includes('team_model_photos')) &&
      (msg.includes('schema cache') || msg.includes('does not exist')))
  );
}

const MISSING_SQL_WARNING =
  'Run add_team_models.sql in Supabase SQL Editor to enable the Models directory.';

interface ModelPhotoSortRow {
  is_primary?: boolean;
  sort_order?: number;
  created_at?: string;
  public_url?: string;
}

function sortPhotos<T extends ModelPhotoSortRow>(photos: T[]): T[] {
  return [...photos].sort((a, b) => {
    const pDiff = Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary));
    if (pDiff !== 0) return pDiff;
    const sDiff = Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0);
    if (sDiff !== 0) return sDiff;
    return String(a.created_at || '').localeCompare(String(b.created_at || ''));
  });
}

async function fetchModelWithPhotos(modelId: string) {
  const { data: model, error } = await supabaseAdmin
    .from('team_models')
    .select('*, photos:team_model_photos(*)')
    .eq('id', modelId)
    .single();
  if (error || !model) return { model: null, error };
  const photos = sortPhotos(Array.isArray(model.photos) ? model.photos : []);
  return {
    model: {
      ...model,
      photos,
      cover_photo_url: model.cover_photo_url || photos[0]?.public_url || null,
    },
    error: null,
  };
}

// GET /api/models — List all models with ordered photos
router.get('/', authMiddleware, modelsReadAccess, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { data, error } = await supabaseAdmin
      .from('team_models')
      .select('*, photos:team_model_photos(*)')
      .order('created_at', { ascending: false });

    if (error) {
      if (isMissingModelsTable(error)) {
        res.json({ models: [], warning: MISSING_SQL_WARNING });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    const models = (data || []).map((row: any) => {
      const photos = sortPhotos(Array.isArray(row.photos) ? row.photos : []);
      return {
        ...row,
        photos,
        cover_photo_url: row.cover_photo_url || photos[0]?.public_url || null,
      };
    });

    res.json({ models });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to fetch models' });
  }
});

// POST /api/models — Create a new model contact record
router.post('/', authMiddleware, modelsManageAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const name = String(req.body?.name ?? '').trim();
  const phone = String(req.body?.phone ?? '').trim();
  const notesRaw = req.body?.notes;
  const notes = notesRaw !== undefined && notesRaw !== null && String(notesRaw).trim() !== ''
    ? String(notesRaw).trim()
    : null;

  if (!name || !phone) {
    res.status(400).json({ error: 'Model name and phone number are required' });
    return;
  }

  try {
    const { data, error } = await supabaseAdmin
      .from('team_models')
      .insert({
        name,
        phone,
        notes,
        created_by: req.user?.id || null,
      })
      .select('*')
      .single();

    if (error) {
      if (isMissingModelsTable(error)) {
        res.status(400).json({ error: MISSING_SQL_WARNING });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    res.status(201).json({ model: { ...data, photos: [] } });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to create model' });
  }
});

// PUT /api/models/:id — Update model contact info & optional notes
router.put('/:id', authMiddleware, modelsManageAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const id = String(req.params.id);
  const name = req.body?.name !== undefined ? String(req.body.name).trim() : undefined;
  const phone = req.body?.phone !== undefined ? String(req.body.phone).trim() : undefined;
  const notes = req.body?.notes !== undefined
    ? String(req.body.notes ?? '').trim() || null
    : undefined;

  if ((name !== undefined && !name) || (phone !== undefined && !phone)) {
    res.status(400).json({ error: 'Model name and phone number cannot be empty' });
    return;
  }

  try {
    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (name !== undefined) updates.name = name;
    if (phone !== undefined) updates.phone = phone;
    if (notes !== undefined) updates.notes = notes;

    const { error } = await supabaseAdmin
      .from('team_models')
      .update(updates)
      .eq('id', id);

    if (error) {
      if (isMissingModelsTable(error)) {
        res.status(400).json({ error: MISSING_SQL_WARNING });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    const fetched = await fetchModelWithPhotos(id);
    if (!fetched.model) {
      res.status(404).json({ error: 'Model not found' });
      return;
    }

    res.json({ model: fetched.model });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to update model' });
  }
});

// DELETE /api/models/:id — Delete model and clean up stored photos
router.delete('/:id', authMiddleware, modelsManageAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const id = String(req.params.id);
  try {
    const { data: photos } = await supabaseAdmin
      .from('team_model_photos')
      .select('storage_path')
      .eq('model_id', id);

    const paths = (photos || []).map((p: any) => p.storage_path).filter(Boolean);

    const { error } = await supabaseAdmin
      .from('team_models')
      .delete()
      .eq('id', id);

    if (error) {
      if (isMissingModelsTable(error)) {
        res.status(400).json({ error: MISSING_SQL_WARNING });
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    if (paths.length > 0) {
      await supabaseAdmin.storage.from('attachments').remove(paths).catch(() => undefined);
    }

    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to delete model' });
  }
});

// POST /api/models/:id/photos — Upload one or more photos for a model
router.post(
  '/:id/photos',
  authMiddleware,
  modelsManageAccess,
  (req, res, next) => {
    upload.array('photos', 10)(req, res, (err: any) => {
      if (err) {
        res.status(400).json({ error: err.message || 'Invalid photo upload' });
        return;
      }
      next();
    });
  },
  async (req: AuthRequest, res: Response): Promise<void> => {
    const id = String(req.params.id);
    const files = (req.files as Express.Multer.File[]) || [];
    if (files.length === 0) {
      res.status(400).json({ error: 'No photos provided' });
      return;
    }

    try {
      const { data: modelRow, error: modelErr } = await supabaseAdmin
        .from('team_models')
        .select('id, cover_photo_url')
        .eq('id', id)
        .single();

      if (modelErr || !modelRow) {
        res.status(404).json({ error: 'Model not found' });
        return;
      }

      const { data: existingPhotos } = await supabaseAdmin
        .from('team_model_photos')
        .select('id, is_primary, sort_order')
        .eq('model_id', id);

      const hasExistingPrimary = (existingPhotos || []).some((p: any) => p.is_primary);
      let nextOrder = (existingPhotos || []).reduce(
        (max, p: any) => Math.max(max, Number(p.sort_order ?? 0) + 1),
        0
      );

      const uploadedPaths: string[] = [];
      const insertedRows: any[] = [];
      let coverUrlToSet: string | null = modelRow.cover_photo_url || null;

      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const safeName = (f.originalname || `photo_${i}.jpg`).replace(/[^a-zA-Z0-9._-]/g, '_');
        const storagePath = `models/${id}/${Date.now()}_${i}_${safeName}`;

        const { error: upErr } = await supabaseAdmin.storage
          .from('attachments')
          .upload(storagePath, f.buffer, {
            contentType: f.mimetype || 'image/jpeg',
            upsert: false,
          });

        if (upErr) {
          if (uploadedPaths.length > 0) {
            await supabaseAdmin.storage.from('attachments').remove(uploadedPaths).catch(() => undefined);
          }
          res.status(500).json({ error: upErr.message });
          return;
        }
        uploadedPaths.push(storagePath);

        const { data: urlData } = supabaseAdmin.storage.from('attachments').getPublicUrl(storagePath);
        const makePrimary = !hasExistingPrimary && i === 0;
        if (makePrimary || !coverUrlToSet) {
          coverUrlToSet = urlData.publicUrl;
        }

        const { data: row, error: insErr } = await supabaseAdmin
          .from('team_model_photos')
          .insert({
            model_id: id,
            storage_path: storagePath,
            public_url: urlData.publicUrl,
            is_primary: makePrimary,
            sort_order: nextOrder++,
          })
          .select('*')
          .single();

        if (insErr) {
          if (uploadedPaths.length > 0) {
            await supabaseAdmin.storage.from('attachments').remove(uploadedPaths).catch(() => undefined);
          }
          res.status(500).json({ error: insErr.message });
          return;
        }
        insertedRows.push(row);
      }

      if (coverUrlToSet && coverUrlToSet !== modelRow.cover_photo_url) {
        await supabaseAdmin
          .from('team_models')
          .update({ cover_photo_url: coverUrlToSet, updated_at: new Date().toISOString() })
          .eq('id', id);
      }

      const fetched = await fetchModelWithPhotos(id);
      res.status(201).json({ model: fetched.model, uploaded: insertedRows });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to upload model photos' });
    }
  }
);

// PUT /api/models/:id/photos/:photoId/primary — Set a specific photo as cover image
router.put(
  '/:id/photos/:photoId/primary',
  authMiddleware,
  modelsManageAccess,
  async (req: AuthRequest, res: Response): Promise<void> => {
    const id = String(req.params.id);
    const photoId = String(req.params.photoId);

    try {
      const { data: photo, error: findErr } = await supabaseAdmin
        .from('team_model_photos')
        .select('*')
        .eq('id', photoId)
        .eq('model_id', id)
        .single();

      if (findErr || !photo) {
        res.status(404).json({ error: 'Photo not found' });
        return;
      }

      await supabaseAdmin.from('team_model_photos').update({ is_primary: false }).eq('model_id', id);
      await supabaseAdmin.from('team_model_photos').update({ is_primary: true }).eq('id', photoId);
      await supabaseAdmin
        .from('team_models')
        .update({ cover_photo_url: photo.public_url, updated_at: new Date().toISOString() })
        .eq('id', id);

      const fetched = await fetchModelWithPhotos(id);
      res.json({ model: fetched.model });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to set primary photo' });
    }
  }
);

// DELETE /api/models/:id/photos/:photoId — Delete a specific photo
router.delete(
  '/:id/photos/:photoId',
  authMiddleware,
  modelsManageAccess,
  async (req: AuthRequest, res: Response): Promise<void> => {
    const id = String(req.params.id);
    const photoId = String(req.params.photoId);

    try {
      const { data: photo, error: findErr } = await supabaseAdmin
        .from('team_model_photos')
        .select('*')
        .eq('id', photoId)
        .eq('model_id', id)
        .single();

      if (findErr || !photo) {
        res.status(404).json({ error: 'Photo not found' });
        return;
      }

      await supabaseAdmin.storage.from('attachments').remove([photo.storage_path]).catch(() => undefined);
      await supabaseAdmin.from('team_model_photos').delete().eq('id', photoId);

      const { data: remaining } = await supabaseAdmin
        .from('team_model_photos')
        .select('*')
        .eq('model_id', id)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });

      const nextList = remaining || [];
      let nextCover: string | null = nextList.find((p: any) => p.is_primary)?.public_url || null;

      if (!nextCover && nextList.length > 0) {
        await supabaseAdmin
          .from('team_model_photos')
          .update({ is_primary: true })
          .eq('id', nextList[0].id);
        nextCover = nextList[0].public_url;
      }

      await supabaseAdmin
        .from('team_models')
        .update({ cover_photo_url: nextCover, updated_at: new Date().toISOString() })
        .eq('id', id);

      const fetched = await fetchModelWithPhotos(id);
      res.json({ model: fetched.model });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to delete photo' });
    }
  }
);

export default router;
