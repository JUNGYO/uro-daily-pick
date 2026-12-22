-- Preserve existing RPC signatures, privileges, source checks and validation.
-- PubMed PubStatus includes the literal hyphenated value pmc-release.
DO $migration$
DECLARE
  publisher text := pg_get_functiondef('public.publish_scientific_knowledge(uuid,text,text,jsonb)'::regprocedure);
  atlas text := pg_get_functiondef('app_private.knowledge_concept_map_core(jsonb,boolean)'::regprocedure);
  date_test text := $old$coalesce(x->>'kind','') !~ '^[a-z_]{1,30}$' OR (x->>'date' IS NOT NULL$old$;
  index_field text := $old$'indexed_documents',(SELECT count(*) FROM all_docs),$old$;
BEGIN
  IF strpos(publisher, date_test) = 0 OR strpos(atlas, index_field) = 0 THEN
    RAISE EXCEPTION 'Unexpected knowledge function version';
  END IF;
  EXECUTE replace(publisher, date_test,
    $new$coalesce(x->>'kind','') !~ '^([a-z_]{1,30}|pmc-release)$' OR (x->>'date' IS NOT NULL$new$);
  -- Both counts cover the same current, full-text-available corpus since 2000,
  -- before the reader's year, search, project or study design filters.
  EXECUTE replace(atlas, index_field, index_field || $coverage$
  'available_originals',(SELECT count(*) FROM public.papers
     WHERE integrity_status='current' AND pub_date>='2000-01-01' AND fulltext_available),
  'indexed_originals',(SELECT count(*) FROM all_docs d JOIN public.papers p ON p.id=d.id
     WHERE p.fulltext_available),
  $coverage$);
END
$migration$;
