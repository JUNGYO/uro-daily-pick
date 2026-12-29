-- Append only the number of published results for the current source version.
-- Return each canonical entity once, with distinct PMIDs. No snippets, notes or source text.
CREATE OR REPLACE FUNCTION public.reader_atlas_memberships(p_known text DEFAULT NULL)
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE payload json; rev text;
BEGIN
  IF public.reader_access_allowed() IS NOT TRUE THEN
    RAISE EXCEPTION 'Approval required' USING ERRCODE='42501';
  END IF;
  PERFORM app_private.knowledge_reader();
  WITH eligible AS MATERIALIZED (
    SELECT p.id, p.pmid, p.pub_date, coalesce(p.study_type,'other') design,
      greatest(d.updated_at,s.updated_at) updated_at, s.paper_id IS NOT NULL structured,
      CASE WHEN jsonb_typeof(s.payload->'results')='array'
           THEN jsonb_array_length(s.payload->'results') ELSE 0 END result_count
    FROM app_private.knowledge_documents d JOIN public.papers p ON p.id=d.paper_id
    LEFT JOIN app_private.knowledge_science s ON s.paper_id=d.paper_id AND s.content_hash=d.content_hash
    WHERE p.integrity_status='current' AND p.pub_date>=DATE '2000-01-01'
  ), entities AS (
    SELECT e.entity_id, min(e.concept_ui) FILTER (
        WHERE e.concept_ui ~ '^M[0-9]{6,10}$'
        AND e.entity_id=left(md5('MeSH:'||e.concept_ui),24)
      ) mesh, min(e.label) label, array_agg(DISTINCT p.pmid ORDER BY p.pmid) papers
    FROM app_private.knowledge_entity_memberships e JOIN eligible p ON p.id=e.paper_id
    GROUP BY e.entity_id
  )
  SELECT json_build_object('updated_at',max(updated_at),
    'docs',coalesce(json_agg(json_build_array(pmid,extract(year FROM pub_date)::integer,design,structured,result_count)
      ORDER BY pub_date DESC,pmid DESC),'[]'::json),
    'entities',(SELECT coalesce(json_agg(json_build_array(entity_id,mesh,label,papers)
      ORDER BY entity_id),'[]'::json) FROM entities))
  INTO payload FROM eligible;
  rev := encode(sha256(convert_to(payload::text,'UTF8')),'hex');
  RETURN json_build_object('revision',rev,'index',CASE WHEN rev IS DISTINCT FROM p_known THEN payload END);
END; $$;
REVOKE ALL ON FUNCTION public.reader_atlas_memberships(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.reader_atlas_memberships(text) TO authenticated;
