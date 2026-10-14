import { fail } from "./domain.js";

async function reconcileLegacyModules(db, user) {
  await db.query(
    `INSERT INTO business_category_assignments(user_id,category_key)
     SELECT $1,'retail'
     WHERE NOT EXISTS (
       SELECT 1 FROM business_category_assignments WHERE user_id=$1
     )
     ON CONFLICT(user_id,category_key) DO NOTHING`,
    [user.id],
  );
  await db.query(
    `INSERT INTO business_modules(user_id,module_key,enabled,source)
     SELECT $1,legacy.module_key,true,'legacy'
     FROM unnest($2::text[]) AS legacy(module_key)
     JOIN module_definitions d ON d.module_key=legacy.module_key
     ON CONFLICT(user_id,module_key) DO NOTHING`,
    [user.id, user.module_keys || []],
  );
}

export async function businessFeatures(db, user) {
  await reconcileLegacyModules(db, user);
  const [
    { rows: categories },
    { rows: availableCategories },
    { rows: modules },
    { rows: recommendations },
    { rows: requests },
  ] = await Promise.all([
    db.query(
      `SELECT c.category_key,c.name,c.description
       FROM business_category_assignments a
       JOIN business_categories c ON c.category_key=a.category_key
       WHERE a.user_id=$1 AND c.enabled=true ORDER BY c.name`,
      [user.id],
    ),
    db.query(
      `SELECT category_key,name,description
       FROM business_categories WHERE enabled=true ORDER BY name`,
    ),
    db.query(
      `SELECT d.module_key,d.version,d.name,d.description,d.access_type,
              d.published,d.config_schema,bm.enabled,bm.source,bm.settings,ml.expires_at,
              ARRAY(
                SELECT r.category_key FROM module_category_recommendations r
                WHERE r.module_key=d.module_key ORDER BY r.category_key
              ) AS recommended_for,
              COALESCE(array_agg(dep.requires_module_key)
                FILTER (WHERE dep.requires_module_key IS NOT NULL),ARRAY[]::text[]) AS dependencies
       FROM module_definitions d
       LEFT JOIN business_modules bm ON bm.module_key=d.module_key AND bm.user_id=$1
       LEFT JOIN module_licenses ml ON ml.module=d.module_key AND ml.user_id=$1 AND ml.expires_at>now()
       LEFT JOIN module_dependencies dep ON dep.module_key=d.module_key
       WHERE d.published=true
      GROUP BY d.module_key,bm.enabled,bm.source,bm.settings,ml.expires_at
       ORDER BY d.name`,
      [user.id],
    ),
    db.query(
      `SELECT d.module_key,d.name,d.description,d.access_type,d.published,
              ARRAY(SELECT r.category_key FROM module_category_recommendations r
                    WHERE r.module_key=d.module_key
                      AND NOT (d.module_key='multi_location' AND r.category_key IN ('hotel','travel'))
                    ORDER BY r.category_key) AS recommended_for
       FROM module_definitions d
       WHERE EXISTS (
         SELECT 1 FROM module_category_recommendations r
         JOIN business_category_assignments a ON a.category_key=r.category_key
         WHERE r.module_key=d.module_key AND a.user_id=$1
           AND NOT (d.module_key='multi_location' AND r.category_key IN ('hotel','travel'))
       )
       ORDER BY d.name`,
      [user.id],
    ),
    db.query(
      `SELECT fr.id,fr.module_key,fr.category_key,fr.title,fr.description,
              fr.status,fr.admin_note,fr.created_at,fr.updated_at,d.name AS module_name
       FROM feature_requests fr
       LEFT JOIN module_definitions d ON d.module_key=fr.module_key
       WHERE fr.user_id=$1 ORDER BY fr.created_at DESC`,
      [user.id],
    ),
  ]);
  const features = new Map(
    modules.map((module) => [
      module.module_key,
      {
        ...module,
        configured: module.enabled === true,
        enabled: false,
        entitled:
          module.access_type === "core" ||
          Boolean(module.expires_at) ||
          module.source === "admin",
      },
    ]),
  );
  const isEnabled = (key, visited = new Set()) => {
    const feature = features.get(key);
    if (!feature || !feature.published || visited.has(key)) return false;
    if (!feature.entitled || !feature.configured) return false;
    const next = new Set(visited).add(key);
    return feature.dependencies.every((dependency) =>
      isEnabled(dependency, next),
    );
  };
  for (const [key, feature] of features) feature.enabled = isEnabled(key);
  return {
    categories,
    availableCategories,
    modules: [...features.values()],
    recommendations,
    requests,
  };
}

export async function industryOptions(db) {
  const [categories, recommendations] = await Promise.all([
    db.query(
      "SELECT category_key,name,description FROM business_categories WHERE enabled=true ORDER BY name",
    ),
    db.query(
      `SELECT d.module_key,d.name,d.description,d.access_type,d.published,
              ARRAY(SELECT r.category_key FROM module_category_recommendations r
                    WHERE r.module_key=d.module_key
                      AND NOT (d.module_key='multi_location' AND r.category_key IN ('hotel','travel'))
                    ORDER BY r.category_key) AS recommended_for
       FROM module_definitions d
       WHERE EXISTS (
         SELECT 1 FROM module_category_recommendations r
         WHERE r.module_key=d.module_key
           AND NOT (d.module_key='multi_location' AND r.category_key IN ('hotel','travel'))
       )
       ORDER BY d.name`,
    ),
  ]);
  return { categories: categories.rows, recommendations: recommendations.rows };
}

export function requireFeature(db, moduleKey) {
  return async (req, res, next) => {
    try {
      const { modules } = await businessFeatures(db, req.user);
      if (
        !modules.some(
          (module) => module.module_key === moduleKey && module.enabled,
        )
      )
        fail(403, `The ${moduleKey} feature is not enabled for this business`);
      next();
    } catch (error) {
      next(error);
    }
  };
}
