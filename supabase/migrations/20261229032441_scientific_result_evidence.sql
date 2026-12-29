-- Keep worker authentication, original receipts, reader access and v1 payloads intact.
-- Two optional result fields only. A threshold must never become an exact p-value.
DO $migration$
DECLARE
  publisher text := pg_get_functiondef('public.publish_scientific_knowledge(uuid,text,text,jsonb)'::regprocedure);
  shape text := $old$PERFORM app_private.knowledge_shape(x,ARRAY['id','measure','estimate','ci_low','ci_high','ci_level','outcome','population','comparison','timepoint','unit','adjustment','locations']);$old$;
BEGIN
  IF strpos(publisher,shape)=0 THEN RAISE EXCEPTION 'Unexpected science contract'; END IF;
  EXECUTE replace(publisher,shape,$new$
  PERFORM app_private.knowledge_shape(x - 'p_value' - 'origin',ARRAY['id','measure','estimate','ci_low','ci_high','ci_level','outcome','population','comparison','timepoint','unit','adjustment','locations']);
  IF x ? 'origin' AND (jsonb_typeof(x->'origin') IS DISTINCT FROM 'string'
      OR x->>'origin' NOT IN ('results_passage','results_table')) THEN
    RAISE EXCEPTION 'Invalid extraction source';
  END IF;
  IF x ? 'p_value' AND (jsonb_typeof(x->'p_value') IS DISTINCT FROM 'string'
      OR x->>'p_value' !~ '^(=|<=?|>=?|≤|≥)(0(\.[0-9]{1,10})?|1(\.0{1,10})?|\.[0-9]{1,10})$') THEN
    RAISE EXCEPTION 'Invalid reported p-value';
  END IF;
  $new$);
END
$migration$;
