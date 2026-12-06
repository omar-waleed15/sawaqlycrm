import { Router, Response } from 'express';
import { supabaseAdmin } from '../lib/supabase';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { requireAnyFeature } from '../middleware/featureAccess';
import multer from 'multer';
import { submitContentToOutstand } from '../services/socialSyncService';
import { outstandClient, OutstandApiError } from '../services/outstandClient';

const router = Router();
const contentReadAccess = requireAnyFeature(['content', 'closed_clients.content.hub', 'closed_clients.tab.overview', 'calendar']);
const contentWriteAccess = requireAnyFeature(['content', 'closed_clients.content.hub']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB limit (for videos)
});

// GET /api/contents — Fetch all content items
router.get('/', authMiddleware, contentReadAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { client_id } = req.query;

    let query = supabaseAdmin
      .from('contents')
      .select('*, client:clients(id, name, company)');

    if (client_id) {
      query = query.eq('client_id', client_id);
    }

    const { data, error } = await query.order('created_at', { ascending: false });

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ contents: data || [] });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch content items' });
  }
});

// POST /api/contents — Create a new content item & optionally publish/schedule via Outstand
router.post('/', authMiddleware, contentWriteAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const {
    client_id,
    title,
    caption,
    description,
    content_type,
    sound,
    drive_link,
    media_urls,
    platform,
    scheduled_date,
    target_account_ids,
    publish_mode,
    first_comment,
    process_media,
    network_options,
    media_alt_texts,
  } = req.body;

  if (!content_type) {
    res.status(400).json({ error: 'Content type is required' });
    return;
  }

  try {
    const mode = publish_mode || 'crm_only';
    const targetIds: string[] = Array.isArray(target_account_ids) ? target_account_ids : [];

    const { data, error } = await supabaseAdmin
      .from('contents')
      .insert({
        client_id: client_id || null,
        title: title || null,
        caption: caption || null,
        description: description || null,
        content_type,
        sound: sound || null,
        drive_link: drive_link || null,
        media_urls: media_urls || [],
        platform: platform || null,
        scheduled_date: scheduled_date || null,
        target_account_ids: targetIds,
        publish_mode: mode,
        publish_status: mode === 'crm_only' ? 'draft' : mode,
        first_comment: first_comment || null,
        process_media: Boolean(process_media),
        network_options: network_options || {},
        media_alt_texts: media_alt_texts || {},
        created_by: req.user!.id,
      })
      .select('*, client:clients(id, name, company)')
      .single();

    if (error || !data) {
      res.status(500).json({ error: error?.message || 'Failed to insert content item' });
      return;
    }

    let publishWarning: string | null = null;
    if (mode !== 'crm_only' && targetIds.length > 0) {
      try {
        await submitContentToOutstand(data);
      } catch (pubErr: any) {
        await supabaseAdmin
          .from('contents')
          .update({
            publish_status: 'error',
            publish_results: [{ error: pubErr?.message || 'Outstand submit failed' }],
          })
          .eq('id', data.id);

        if (pubErr instanceof OutstandApiError && pubErr.status < 500) {
          const { data: refreshedErr } = await supabaseAdmin
            .from('contents')
            .select('*, client:clients(id, name, company)')
            .eq('id', data.id)
            .single();
          res.status(pubErr.status).json({ error: pubErr.message, content: refreshedErr || data });
          return;
        }
        publishWarning = pubErr?.message || 'Saved in CRM but Outstand publishing failed';
      }
    }

    const { data: latest } = await supabaseAdmin
      .from('contents')
      .select('*, client:clients(id, name, company)')
      .eq('id', data.id)
      .single();

    res.status(201).json({ content: latest || data, ...(publishWarning ? { warning: publishWarning } : {}) });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to create content item' });
  }
});

// PUT /api/contents/:id — Update a content item & sync Outstand schedule/draft if linked
router.put('/:id', authMiddleware, contentWriteAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;
  const {
    client_id,
    title,
    caption,
    description,
    content_type,
    sound,
    drive_link,
    media_urls,
    platform,
    scheduled_date,
    target_account_ids,
    publish_mode,
    first_comment,
    process_media,
    network_options,
    media_alt_texts,
  } = req.body;

  try {
    const { data: prev } = await supabaseAdmin
      .from('contents')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (!prev) {
      res.status(404).json({ error: 'Content item not found' });
      return;
    }

    const updates: Record<string, any> = { updated_at: new Date().toISOString() };
    if (client_id !== undefined) updates.client_id = client_id || null;
    if (title !== undefined) updates.title = title || null;
    if (caption !== undefined) updates.caption = caption || null;
    if (description !== undefined) updates.description = description || null;
    if (content_type !== undefined) updates.content_type = content_type;
    if (sound !== undefined) updates.sound = sound || null;
    if (drive_link !== undefined) updates.drive_link = drive_link || null;
    if (media_urls !== undefined) updates.media_urls = media_urls;
    if (platform !== undefined) updates.platform = platform || null;
    if (scheduled_date !== undefined) updates.scheduled_date = scheduled_date || null;
    if (target_account_ids !== undefined) updates.target_account_ids = target_account_ids;
    if (publish_mode !== undefined) updates.publish_mode = publish_mode;
    if (first_comment !== undefined) updates.first_comment = first_comment || null;
    if (process_media !== undefined) updates.process_media = Boolean(process_media);
    if (network_options !== undefined) updates.network_options = network_options || {};
    if (media_alt_texts !== undefined) updates.media_alt_texts = media_alt_texts || {};

    const { data, error } = await supabaseAdmin
      .from('contents')
      .update(updates)
      .eq('id', id)
      .select('*, client:clients(id, name, company)')
      .single();

    if (error || !data) {
      res.status(500).json({ error: error?.message || 'Failed to update content item' });
      return;
    }

    const targetIds: string[] = Array.isArray(data.target_account_ids) ? data.target_account_ids : [];
    const activeMode = data.publish_mode || 'crm_only';

    if (activeMode === 'crm_only' && prev.outstand_post_id && prev.publish_status !== 'published') {
      await outstandClient.cancelOrDeletePost(prev.outstand_post_id).catch(() => { });
      await supabaseAdmin
        .from('contents')
        .update({ outstand_post_id: null, publish_status: 'draft' })
        .eq('id', data.id);
    } else if (activeMode !== 'crm_only' && targetIds.length > 0 && prev.publish_status !== 'published') {
      try {
        await submitContentToOutstand(data);
      } catch (pubErr: any) {
        await supabaseAdmin
          .from('contents')
          .update({
            publish_status: 'error',
            publish_results: [{ error: pubErr?.message || 'Outstand update failed' }],
          })
          .eq('id', data.id);
        if (pubErr instanceof OutstandApiError) {
          const { data: refreshedErr } = await supabaseAdmin
            .from('contents')
            .select('*, client:clients(id, name, company)')
            .eq('id', data.id)
            .single();
          res.status(pubErr.status).json({ error: pubErr.message, content: refreshedErr || data });
          return;
        }
      }
    }

    const { data: latest } = await supabaseAdmin
      .from('contents')
      .select('*, client:clients(id, name, company)')
      .eq('id', id)
      .single();

    res.json({ content: latest || data });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update content item' });
  }
});

// DELETE /api/contents/:id — Delete a content item (cancelling scheduled Outstand job if active)
router.delete('/:id', authMiddleware, contentWriteAccess, async (req: AuthRequest, res: Response): Promise<void> => {
  const { id } = req.params;

  try {
    const { data: existing } = await supabaseAdmin
      .from('contents')
      .select('id, outstand_post_id, publish_status')
      .eq('id', id)
      .maybeSingle();

    if (
      existing?.outstand_post_id &&
      ['scheduled', 'draft', 'publishing'].includes(existing.publish_status)
    ) {
      await outstandClient.cancelOrDeletePost(existing.outstand_post_id).catch(() => { });
    }

    const { error } = await supabaseAdmin
      .from('contents')
      .delete()
      .eq('id', id);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ message: 'Content item deleted successfully' });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to delete content item' });
  }
});

// POST /api/contents/upload — Upload multiple files to Supabase Storage
router.post('/upload', authMiddleware, contentWriteAccess, upload.array('files', 20), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const files = req.files as Express.Multer.File[];
    if (!files || files.length === 0) {
      res.status(400).json({ error: 'No files provided' });
      return;
    }

    const publicUrls: string[] = [];

    for (const file of files) {
      const sanitizedName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `contents/${Date.now()}_${sanitizedName}`;

      const { error: uploadError } = await supabaseAdmin.storage
        .from('attachments')
        .upload(storagePath, file.buffer, {
          contentType: file.mimetype || 'application/octet-stream',
          upsert: false,
        });

      if (uploadError) {
        res.status(500).json({ error: `Upload error for ${file.originalname}: ${uploadError.message}` });
        return;
      }

      const { data: urlData } = supabaseAdmin.storage
        .from('attachments')
        .getPublicUrl(storagePath);

      publicUrls.push(urlData.publicUrl);
    }

    res.status(201).json({ public_urls: publicUrls });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to upload files' });
  }
});

export default router;
