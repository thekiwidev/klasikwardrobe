import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { put } from '@vercel/blob';

const VALID_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg']);

export function getVercelBlobToken(env = process.env) {
  if (env.PUBLIC_BLOB_READ_WRITE_TOKEN?.trim()) {
    return env.PUBLIC_BLOB_READ_WRITE_TOKEN.trim();
  }
  if (env.BLOB_READ_WRITE_TOKEN?.trim()) {
    return env.BLOB_READ_WRITE_TOKEN.trim();
  }
  const matchingKey = Object.keys(env).find(
    (key) => (key.endsWith('_READ_WRITE_TOKEN') || key.includes('BLOB_READ_WRITE')) && env[key]?.trim()
  );
  return matchingKey ? env[matchingKey].trim() : null;
}

export function getSupabaseStorageConfig(env = process.env) {
  const bucket = env.SUPABASE_STORAGE_BUCKET?.trim() || '';
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim() || '';
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  if (!bucket || !url || !serviceKey) {
    return null;
  }
  if (url.includes('your-project') || serviceKey.includes('your_supabase')) {
    return null;
  }
  return { bucket, url, serviceKey };
}

export function getStorageStatus(env = process.env) {
  const supabaseConfigured = Boolean(getSupabaseStorageConfig(env));
  const vercelBlobConfigured = Boolean(getVercelBlobToken(env));
  const localAllowed =
    env.NODE_ENV !== 'production' ||
    env.ALLOW_LOCAL_IMAGE_STORAGE?.trim() === 'true';

  const provider = supabaseConfigured
    ? 'supabase-storage'
    : vercelBlobConfigured
      ? 'vercel-blob'
      : localAllowed
        ? 'local-fs'
        : 'unconfigured';

  return {
    configured: supabaseConfigured || vercelBlobConfigured || localAllowed,
    provider,
    supabaseConfigured,
    vercelBlobConfigured,
    localAllowed,
  };
}

function sanitizeFilenameParts(originalName = 'product_photo.jpg') {
  const rawExt = (path.extname(originalName) || '.jpg').toLowerCase();
  const safeExt = VALID_EXTENSIONS.has(rawExt) ? rawExt : '.jpg';
  const rawBase = path.basename(originalName, rawExt);
  const sanitizedBase =
    rawBase
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .substring(0, 50) || 'photo';
  const suffix = crypto.randomBytes(4).toString('hex');
  return { safeExt, sanitizedBase, suffix };
}

export async function uploadProductImage(buffer, { fileName = 'product_photo.jpg', contentType = 'image/jpeg' } = {}) {
  const { safeExt, sanitizedBase, suffix } = sanitizeFilenameParts(fileName);
  const safePathname = `products/${Date.now()}-${sanitizedBase}-${suffix}${safeExt}`;

  // 1. Primary: Supabase Storage (platform-agnostic)
  const supabaseConfig = getSupabaseStorageConfig();
  if (supabaseConfig) {
    const supabase = createClient(supabaseConfig.url, supabaseConfig.serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error } = await supabase.storage
      .from(supabaseConfig.bucket)
      .upload(safePathname, buffer, {
        contentType,
        upsert: false,
      });

    if (error) {
      throw new Error(`Supabase Storage upload failed: ${error.message}`);
    }

    const { data } = supabase.storage.from(supabaseConfig.bucket).getPublicUrl(safePathname);
    if (!data?.publicUrl) {
      throw new Error('Supabase Storage upload succeeded but public URL could not be resolved.');
    }

    return {
      url: data.publicUrl,
      fileName: safePathname,
      storage: 'supabase-storage',
    };
  }

  // 2. Fallback: Vercel Blob (optional for existing Vercel Blob stores)
  const blobToken = getVercelBlobToken();
  if (blobToken) {
    try {
      const blob = await put(safePathname, buffer, {
        access: 'public',
        addRandomSuffix: false,
        contentType,
        token: blobToken,
      });

      if (blob?.url) {
        return {
          url: blob.url,
          fileName: safePathname,
          storage: 'vercel-blob',
        };
      }
    } catch (blobErr) {
      if (blobErr.message?.includes('private access') || blobErr.message?.includes('private store')) {
        throw new Error('Blob store is set to Private. Connect a Public store or configure SUPABASE_STORAGE_BUCKET.');
      }
      throw new Error(`Cloud storage upload failed: ${blobErr.message}`);
    }
  }

  // 3. Local filesystem (development or explicit persistent-volume opt-in only)
  const localAllowed =
    process.env.NODE_ENV !== 'production' ||
    process.env.ALLOW_LOCAL_IMAGE_STORAGE?.trim() === 'true';

  if (localAllowed) {
    const uploadDir = path.join(process.cwd(), 'public', 'images');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    const localFileName = `product_${Date.now()}_${sanitizedBase}_${suffix}${safeExt}`;
    const localFilePath = path.join(uploadDir, localFileName);
    fs.writeFileSync(localFilePath, buffer);
    return {
      url: `/images/${localFileName}`,
      fileName: localFileName,
      storage: 'local-fs',
    };
  }

  throw new Error(
    'Cloud image storage is not configured. Set SUPABASE_STORAGE_BUCKET (with NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY) or BLOB_READ_WRITE_TOKEN, or set ALLOW_LOCAL_IMAGE_STORAGE=true on a persistent filesystem.'
  );
}
