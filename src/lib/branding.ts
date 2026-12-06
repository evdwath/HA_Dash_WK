import crypto from 'node:crypto';
import { getDb, type BrandingRow } from './db';

const DEFAULT_BRANDING: Omit<BrandingRow, 'id' | 'updated_at'> = {
  company_name: 'AquaGuard Water Systems',
  tagline: 'Backup Water Plant Telemetry & Automated Reporting',
  logo_data_url: null,
  accent_color: '#0284c7',
  phone: '',
  email: '',
  website: '',
  address: '',
  report_footer: 'Generated automatically from verified site telemetry.',
};

export async function getBranding(): Promise<BrandingRow> {
  try {
    const db = getDb();
    const row = await db.queryOne<BrandingRow>(`SELECT * FROM branding_settings LIMIT 1`);
    if (row) return row;
  } catch (err) {
    console.error('[getBranding] Falling back to default branding:', err);
  }
  return {
    id: 'default',
    ...DEFAULT_BRANDING,
    updated_at: Date.now(),
  };
}

export async function updateBranding(patch: Partial<Omit<BrandingRow, 'id' | 'updated_at'>>): Promise<BrandingRow> {
  const db = getDb();
  const existing = await db.queryOne<BrandingRow>(`SELECT * FROM branding_settings LIMIT 1`);
  const now = Date.now();
  const merged = {
    company_name: patch.company_name ?? existing?.company_name ?? DEFAULT_BRANDING.company_name,
    tagline: patch.tagline ?? existing?.tagline ?? DEFAULT_BRANDING.tagline,
    logo_data_url: patch.logo_data_url !== undefined ? patch.logo_data_url : (existing?.logo_data_url ?? null),
    accent_color: patch.accent_color ?? existing?.accent_color ?? DEFAULT_BRANDING.accent_color,
    phone: patch.phone ?? existing?.phone ?? DEFAULT_BRANDING.phone,
    email: patch.email ?? existing?.email ?? DEFAULT_BRANDING.email,
    website: patch.website ?? existing?.website ?? DEFAULT_BRANDING.website,
    address: patch.address ?? existing?.address ?? DEFAULT_BRANDING.address,
    report_footer: patch.report_footer !== undefined ? patch.report_footer : (existing?.report_footer ?? DEFAULT_BRANDING.report_footer),
  };

  if (existing) {
    await db.execute(
      `UPDATE branding_settings
       SET company_name = ?, tagline = ?, logo_data_url = ?, accent_color = ?,
           phone = ?, email = ?, website = ?, address = ?, report_footer = ?, updated_at = ?
       WHERE id = ?`,
      [
        merged.company_name,
        merged.tagline,
        merged.logo_data_url,
        merged.accent_color,
        merged.phone,
        merged.email,
        merged.website,
        merged.address,
        merged.report_footer,
        now,
        existing.id,
      ]
    );
    return { id: existing.id, ...merged, updated_at: now };
  }

  const newId = crypto.randomUUID();
  await db.execute(
    `INSERT INTO branding_settings
      (id, company_name, tagline, logo_data_url, accent_color, phone, email, website, address, report_footer, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newId,
      merged.company_name,
      merged.tagline,
      merged.logo_data_url,
      merged.accent_color,
      merged.phone,
      merged.email,
      merged.website,
      merged.address,
      merged.report_footer,
      now,
    ]
  );
  return { id: newId, ...merged, updated_at: now };
}
