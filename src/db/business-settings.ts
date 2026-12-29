// src/db/business-settings.ts
export interface BusinessFeatures {
  enable_branches: boolean;
  enable_investors: boolean;
}

export function parseBusinessFeatures(tagsJson: string | null | undefined): BusinessFeatures {
  if (!tagsJson) {
    return { enable_branches: false, enable_investors: false };
  }
  try {
    const parsed = JSON.parse(tagsJson);
    return {
      enable_branches: Boolean(parsed.enable_branches),
      enable_investors: Boolean(parsed.enable_investors),
    };
  } catch {
    return { enable_branches: false, enable_investors: false };
  }
}

export async function updateBusinessFeatures(
  db: D1Database,
  params: { businessId: string; ownerUserId: string; features: BusinessFeatures }
) {
  const row = await db
    .prepare(`SELECT tags FROM businesses WHERE id = ? AND owner_user_id = ?`)
    .bind(params.businessId, params.ownerUserId)
    .first<{ tags: string | null }>();

  if (!row) return;

  let existingTags: Record<string, unknown> = {};
  try {
    if (row.tags) existingTags = JSON.parse(row.tags);
  } catch {}

  const updatedTags = JSON.stringify({
    ...existingTags,
    enable_branches: params.features.enable_branches,
    enable_investors: params.features.enable_investors,
  });

  await db
    .prepare(`UPDATE businesses SET tags = ? WHERE id = ? AND owner_user_id = ?`)
    .bind(updatedTags, params.businessId, params.ownerUserId)
    .run();
}
