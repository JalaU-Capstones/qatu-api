/**
 * Integration tests for SupabaseStorageService with real Supabase CLI.
 *
 * Requires a running local Supabase stack (`npx supabase start`).
 * If the stack is not available or healthy, the entire suite is skipped.
 */
import { execSync } from 'node:child_process';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../../app.js';
import { sequelize } from '../../config/sequelize.js';
import { SupabaseStorageService } from '../SupabaseStorageService.js';

const SELLER_ID = '00000000-0000-4000-8000-000000000002';

function isSupabaseRunning() {
  try {
    const status = execSync('npx supabase status --output json', {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const parsed = JSON.parse(status);
    return Boolean(parsed.API_URL && parsed.DB_URL);
  } catch {
    return false;
  }
}

async function getStorageTestReadiness() {
  if (!isSupabaseRunning()) {
    return { ready: false };
  }

  try {
    await sequelize.authenticate();

    const [relations] = await sequelize.query(`
      SELECT
        to_regclass('public.audit_logs') IS NOT NULL AS has_audit_logs,
        to_regclass('public.profiles') IS NOT NULL AS has_profiles,
        to_regclass('public.roles') IS NOT NULL AS has_roles,
        to_regclass('public.user_roles') IS NOT NULL AS has_user_roles,
        to_regclass('auth.users') IS NOT NULL AS has_auth_users,
        to_regclass('storage.objects') IS NOT NULL AS has_storage_objects,
        to_regclass('storage.buckets') IS NOT NULL AS has_storage_buckets
    `);
    if (Object.values(relations[0]).some((exists) => !exists)) {
      return { ready: false };
    }

    const [seedState] = await sequelize.query(
      `
        SELECT
          EXISTS (
            SELECT 1
            FROM auth.users
            WHERE id = :sellerId
              AND email = 'seller@example.qatu.pe'
          )
          AND EXISTS (
            SELECT 1 FROM public.profiles WHERE id = :sellerId
          )
          AND EXISTS (
            SELECT 1
            FROM public.user_roles ur
            JOIN public.roles r ON r.id = ur.role_id
            WHERE ur.profile_id = :sellerId
              AND r.name = 'seller'
          ) AS has_seeded_seller,
          (
            SELECT count(*) = 2
            FROM storage.buckets
            WHERE id IN ('avatars', 'product-images')
          ) AS has_required_buckets
      `,
      { replacements: { sellerId: SELLER_ID } }
    );
    if (!seedState[0].has_seeded_seller || !seedState[0].has_required_buckets) {
      return { ready: false };
    }

    const loginRes = await request(app)
      .post('/v1/auth/login')
      .send({ email: 'seller@example.qatu.pe', password: 'Seller123!' });
    const rawCookie = loginRes.headers['set-cookie']?.find((cookie) =>
      cookie.startsWith('access_token=')
    );
    if (loginRes.status !== 200 || !rawCookie) {
      return { ready: false };
    }

    return {
      ready: true,
      accessToken: rawCookie.split(';')[0].replace('access_token=', ''),
    };
  } catch {
    return { ready: false };
  }
}

const storageTestReadiness = await getStorageTestReadiness();
if (!storageTestReadiness.ready) {
  await sequelize.close();
}

describe.skipIf(!storageTestReadiness.ready)(
  'SupabaseStorageService (integration, real Supabase CLI)',
  () => {
    let storageService;
    let sellerAccessToken;
    const sellerId = SELLER_ID;

    beforeAll(async () => {
      storageService = new SupabaseStorageService();
      sellerAccessToken = storageTestReadiness.accessToken;
    });

    afterAll(async () => {
      await sequelize.close();
    });

    it('uploads avatar with user-scoped JWT and sets owner = userId in storage.objects', async () => {
      const sampleBuffer = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x00, 0x00]);
      const result = await storageService.uploadAvatar({
        userId: sellerId,
        buffer: sampleBuffer,
        mimeType: 'image/webp',
        extension: 'webp',
        originalName: 'avatar.webp',
        size: sampleBuffer.length,
        accessToken: sellerAccessToken,
      });

      expect(result.path).toContain(`avatars/${sellerId}/`);
      expect(result.publicUrl).toContain(`/avatars/${sellerId}/`);

      const filename = result.path.split('/').pop();
      const objectName = `${sellerId}/${filename}`;

      const [rows] = await sequelize.query(
        `SELECT bucket_id, owner, name FROM storage.objects WHERE bucket_id = 'avatars' AND name = :name LIMIT 1`,
        { replacements: { name: objectName } }
      );

      expect(rows.length).toBe(1);
      expect(rows[0].bucket_id).toBe('avatars');
      expect(rows[0].owner).toBe(sellerId);
    });

    it('uploads product image with user-scoped JWT and sets owner = sellerId in storage.objects', async () => {
      const sampleBuffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
      const productId = '550e8400-e29b-41d4-a716-446655440000';

      const result = await storageService.uploadProductImage({
        productId,
        buffer: sampleBuffer,
        mimeType: 'image/png',
        extension: 'png',
        originalName: 'prod.png',
        size: sampleBuffer.length,
        accessToken: sellerAccessToken,
      });

      expect(result.bucket).toBe('product-images');
      expect(result.path).toContain(`product-images/${productId}/`);

      const filename = result.path.split('/').pop();
      const objectName = `${productId}/${filename}`;

      const [rows] = await sequelize.query(
        `SELECT bucket_id, owner, name FROM storage.objects WHERE bucket_id = 'product-images' AND name = :name LIMIT 1`,
        { replacements: { name: objectName } }
      );

      expect(rows.length).toBe(1);
      expect(rows[0].bucket_id).toBe('product-images');
      expect(rows[0].owner).toBe(sellerId);
    });
  }
);
