-- Project, saved-library and corpus requests have very different cardinalities.
-- Keep the planning and sort changes local to this function. Preserve the
-- reader checks, the response contract, and the existing statement deadline.
ALTER FUNCTION app_private.knowledge_concept_map_core(jsonb,boolean)
  SET plan_cache_mode = 'force_custom_plan';
ALTER FUNCTION app_private.knowledge_concept_map_core(jsonb,boolean)
  SET work_mem = '16MB';
