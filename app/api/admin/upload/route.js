import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifyAdminSessionToken } from '../../../../src/lib/auth';
import { uploadProductImage } from '../../../../src/lib/storage';

export const dynamic = 'force-dynamic';

const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB || 4.5);
const MAX_FILE_SIZE = (Number.isFinite(MAX_UPLOAD_MB) && MAX_UPLOAD_MB > 0 ? MAX_UPLOAD_MB : 4.5) * 1024 * 1024;

async function isAdminAuthorized(request) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('admin_auth')?.value;
    if (token && verifyAdminSessionToken(token)) return true;
  } catch (err) {
    console.error('[Upload API] Error inspecting admin auth cookie:', err);
  }

  const authHeader = request?.headers?.get?.('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (verifyAdminSessionToken(bearer)) return true;
  }
  return false;
}

async function processSingleFile(file) {
  const bytes = await file.arrayBuffer();
  const buffer = Buffer.from(bytes);

  return uploadProductImage(buffer, {
    fileName: file.name || 'product_photo.jpg',
    contentType: file.type || 'image/jpeg',
  });
}

export async function POST(request) {
  try {
    const isAuthorized = await isAdminAuthorized(request);
    if (!isAuthorized) {
      console.error('[Upload API] 401 Unauthorized: Admin session token missing or invalid');
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Admin session required. Please log in.' },
        { status: 401 }
      );
    }

    let formData;
    try {
      formData = await request.formData();
    } catch (formErr) {
      console.error('[Upload API] 400 Failed to parse multipart formData:', formErr);
      const isTooLarge = formErr?.message?.toLowerCase().includes('large') || formErr?.message?.toLowerCase().includes('limit');
      return NextResponse.json(
        {
          success: false,
          error: isTooLarge
            ? 'Upload payload exceeds 4.5MB request limit. Please upload smaller or resized images.'
            : `Invalid upload payload: ${formErr.message}`
        },
        { status: isTooLarge ? 413 : 400 }
      );
    }

    const files = [
      ...formData.getAll('files'),
      ...formData.getAll('file'),
    ].filter(Boolean);

    if (files.length === 0) {
      console.error('[Upload API] 400 Bad Request: No files found in formData');
      return NextResponse.json(
        { success: false, error: 'No image file provided in upload request.' },
        { status: 400 }
      );
    }

    for (const file of files) {
      if (!file || typeof file.arrayBuffer !== 'function') {
        console.error('[Upload API] 400 Bad Request: Invalid file object received');
        return NextResponse.json(
          { success: false, error: 'Uploaded item is not a valid file.' },
          { status: 400 }
        );
      }

      if (file.size > MAX_FILE_SIZE) {
        const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
        console.error(`[Upload API] 413 Payload Too Large: "${file.name}" is ${sizeMb}MB (max 4.5MB)`);
        return NextResponse.json(
          {
            success: false,
            error: `File "${file.name || 'image'}" (${sizeMb}MB) exceeds maximum limit of 4.5MB. Please upload images under 4.5MB.`
          },
          { status: 413 }
        );
      }

      const mime = (file.type || '').toLowerCase();
      if (mime && !mime.startsWith('image/')) {
        console.error(`[Upload API] 400 Bad Request: Unsupported mime type "${mime}" for "${file.name}"`);
        return NextResponse.json(
          { success: false, error: `Invalid file format "${mime}". Only image files (JPEG, PNG, WEBP, GIF) are allowed.` },
          { status: 400 }
        );
      }
    }

    const results = [];
    for (const file of files) {
      const res = await processSingleFile(file);
      results.push(res);
    }

    const urls = results.map((r) => r.url);

    return NextResponse.json({
      success: true,
      url: urls[0],
      urls: urls,
      count: urls.length,
      storage: results[0]?.storage,
      fileName: results[0]?.fileName,
    });
  } catch (error) {
    const status = error.status || (error.message?.includes('413') ? 413 : 500);
    console.error(`[Upload API] ${status} Error uploading product image:`, error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'An unexpected error occurred while uploading product image.'
      },
      { status }
    );
  }
}
