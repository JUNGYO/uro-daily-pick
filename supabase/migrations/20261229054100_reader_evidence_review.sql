-- Read the same approved, current AI corpus as reader_atlas_memberships.
-- Only design tags, field presence and the published result fields needed for review.
CREATE OR REPLACE FUNCTION public.reader_evidence_review(p_known text DEFAULT NULL)
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE payload json; rev text;
BEGIN
  IF public.reader_access_allowed() IS NOT TRUE THEN
    RAISE EXCEPTION 'Approval required' USING ERRCODE='42501';
  END IF;
  PERFORM app_private.knowledge_reader();
  WITH studies AS (
    SELECT p.pmid, p.publication_types AS tags, s.payload AS science,
      greatest(d.updated_at,s.updated_at) AS changed
    FROM app_private.knowledge_documents d JOIN public.papers p ON p.id=d.paper_id
    LEFT JOIN app_private.knowledge_science s ON s.paper_id=d.paper_id AND s.content_hash=d.content_hash
    WHERE p.integrity_status='current' AND p.pub_date>=DATE '2000-01-01'
  )
  SELECT json_build_object('updated_at',max(changed),'docs',coalesce(json_agg(
    json_build_array(pmid,
      CASE WHEN tags ?| ARRAY['Retracted Publication','Retraction of Publication','Expression of Concern'] THEN 'flagged'
        WHEN tags ?| ARRAY['Systematic Review','Meta-Analysis'] THEN 'synthesis'
        WHEN tags ? 'Randomized Controlled Trial' THEN 'trial'
        WHEN tags ? 'Controlled Clinical Trial' THEN 'controlled'
        WHEN tags ? 'Observational Study' THEN 'observational'
        WHEN tags ? 'Case Reports' THEN 'case'
        ELSE 'other' END,
      ARRAY(SELECT DISTINCT f->>'field' FROM jsonb_array_elements(science->'facts') f
        WHERE f->>'field' IN ('sample_size','limitation','follow_up','outcome','design','comparator','population','intervention')
        ORDER BY 1),
      CASE WHEN science IS NULL THEN NULL ELSE coalesce((
        SELECT json_agg(json_strip_nulls(json_build_object(
          'id',r->>'id','measure',r->>'measure','estimate',r->>'estimate',
          'ci_low',r->>'ci_low','ci_high',r->>'ci_high','ci_level',r->>'ci_level',
          'population',r->>'population','comparison',r->>'comparison','outcome',r->>'outcome',
          'timepoint',r->>'timepoint','unit',r->>'unit','adjustment',r->>'adjustment'
        )) ORDER BY n) FROM jsonb_array_elements(science->'results') WITH ORDINALITY x(r,n)
      ),'[]'::json) END
    ) ORDER BY pmid),'[]'::json))
  INTO payload FROM studies;
  rev := encode(sha256(convert_to(payload::text,'UTF8')),'hex');
  RETURN json_build_object('revision',rev,'index',CASE WHEN rev IS DISTINCT FROM p_known THEN payload END);
END; $$;
REVOKE ALL ON FUNCTION public.reader_evidence_review(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.reader_evidence_review(text) TO authenticated;
