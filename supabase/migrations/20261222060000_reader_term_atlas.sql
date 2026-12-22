-- Compact private index. Terms use MeSH concept UIs, never label joins.
-- Each document is [PMID, publication year, study type, zero-based term IDs].
CREATE TABLE app_private.term_atlas (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  generated_at timestamptz NOT NULL,
  revision text NOT NULL,
  payload json NOT NULL
);
ALTER TABLE app_private.term_atlas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.term_atlas FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.publish_term_atlas(p_worker_id uuid,p_token text,p_generated_at timestamptz,p_index jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n int; m int; rev text; saved text;
BEGIN
  PERFORM app_private.require_institution_worker(p_worker_id,p_token);
  n := jsonb_array_length(p_index->'docs');
  m := jsonb_array_length(p_index->'terms');
  IF p_generated_at IS NULL OR p_generated_at>now()+interval '5 minutes'
     OR n IS NULL OR m IS NULL OR n NOT BETWEEN 1 AND 300000 OR m NOT BETWEEN 1 AND 100000
     OR p_index - 'docs' - 'terms' <> '{}'::jsonb OR pg_column_size(p_index)>50000000 THEN
    RAISE EXCEPTION 'Invalid index';
  END IF;
  IF EXISTS (SELECT FROM jsonb_array_elements(p_index->'terms') t
     WHERE jsonb_array_length(t)<>3 OR jsonb_typeof(t->0)<>'string'
       OR length(t->>0) NOT BETWEEN 1 AND 160 OR (t->>0) ~ '[[:cntrl:]]'
       OR coalesce(t->>1,'') !~ '^M[0-9]{6,10}$' OR coalesce(t->>2,'!') !~ '^[A-Z]{0,24}$')
     OR m<>(SELECT count(DISTINCT t->>1) FROM jsonb_array_elements(p_index->'terms') t) THEN
    RAISE EXCEPTION 'Invalid vocabulary';
  END IF;
  IF EXISTS (SELECT FROM jsonb_array_elements(p_index->'docs') d
     WHERE jsonb_array_length(d)<>4 OR jsonb_typeof(d->0)<>'string' OR coalesce(d->>0,'') !~ '^[1-9][0-9]{0,9}$'
       OR coalesce(d->>1,'') !~ '^(19|20)[0-9]{2}$' OR coalesce(d->>2,'') !~ '^[a-z_]{1,40}$'
       OR jsonb_typeof(d->3)<>'array' OR jsonb_array_length(d->3)>2048
       OR EXISTS (SELECT FROM jsonb_array_elements(d->3) i
         WHERE jsonb_typeof(i)<>'number' OR (i::text) !~ '^[0-9]{1,6}$' OR i::int>=m))
     OR n<>(SELECT count(DISTINCT d->>0) FROM jsonb_array_elements(p_index->'docs') d) THEN
    RAISE EXCEPTION 'Invalid document index';
  END IF;
  rev := encode(sha256(convert_to(p_index::text,'UTF8')),'hex');
  INSERT INTO app_private.term_atlas AS a (generated_at,revision,payload)
    VALUES (p_generated_at,rev,p_index::json)
  ON CONFLICT(singleton) DO UPDATE SET generated_at=excluded.generated_at,
    revision=excluded.revision,payload=excluded.payload
  WHERE a.generated_at<excluded.generated_at OR
        (a.generated_at=excluded.generated_at AND a.revision=excluded.revision)
  RETURNING revision INTO saved;
  IF saved IS NULL THEN RAISE EXCEPTION 'Superseded snapshot'; END IF;
  RETURN jsonb_build_object('revision',saved,'documents',n,'terms',m);
END; $$;
REVOKE ALL ON FUNCTION public.publish_term_atlas(uuid,text,timestamptz,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.publish_term_atlas(uuid,text,timestamptz,jsonb) TO anon;

CREATE FUNCTION public.reader_term_atlas(p_known text DEFAULT NULL)
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT public.reader_access_allowed() THEN RAISE EXCEPTION 'Approval required' USING ERRCODE='42501'; END IF;
  PERFORM app_private.knowledge_reader();
  RETURN (SELECT json_build_object('revision',revision,'generated_at',generated_at,
    'index',CASE WHEN revision IS DISTINCT FROM p_known THEN payload END)
    FROM app_private.term_atlas);
END; $$;
REVOKE ALL ON FUNCTION public.reader_term_atlas(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.reader_term_atlas(text) TO authenticated;

-- Count AI-extracted concepts independently of the literal term index. A
-- normalized alias can be found by the AI even if the long form never occurs.
CREATE FUNCTION public.reader_term_analysis(p_focus text DEFAULT NULL,p_peer text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a text := left(md5('MeSH:'||p_focus),24); b text := left(md5('MeSH:'||p_peer),24);
BEGIN
  IF NOT public.reader_access_allowed() THEN RAISE EXCEPTION 'Approval required' USING ERRCODE='42501'; END IF;
  PERFORM app_private.knowledge_reader();
  IF p_focus !~ '^M[0-9]{6,10}$' OR p_peer !~ '^M[0-9]{6,10}$' OR p_focus=p_peer
     OR (p_focus IS NULL AND p_peer IS NOT NULL) THEN RAISE EXCEPTION 'Invalid selection'; END IF;
  RETURN (WITH selected AS (
    SELECT paper_id FROM app_private.knowledge_entity_memberships
    WHERE a IS NOT NULL AND entity_id IN (a,b) GROUP BY paper_id
    HAVING count(DISTINCT entity_id)=CASE WHEN b IS NULL THEN 1 ELSE 2 END
  ), eligible AS MATERIALIZED (
    SELECT p.pmid,p.pub_date,coalesce(p.study_type,'other') design,d.updated_at,
      s.paper_id IS NOT NULL structured,a IS NULL OR e.paper_id IS NOT NULL matched
    FROM app_private.knowledge_documents d JOIN public.papers p ON p.id=d.paper_id
    LEFT JOIN app_private.knowledge_science s ON s.paper_id=d.paper_id AND s.content_hash=d.content_hash
    LEFT JOIN selected e ON e.paper_id=d.paper_id
    WHERE p.integrity_status='current' AND p.pub_date>=DATE '2000-01-01'
  ) SELECT jsonb_build_object('focus',a,'peer',b,'indexed',count(*),
    'structured',count(*) FILTER(WHERE structured),'updated_at',max(updated_at),
    'docs',coalesce(jsonb_agg(jsonb_build_array(pmid,extract(year FROM pub_date)::integer,design,structured)
      ORDER BY pub_date DESC,pmid DESC) FILTER(WHERE matched),'[]'::jsonb)) FROM eligible);
END; $$;
REVOKE ALL ON FUNCTION public.reader_term_analysis(text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.reader_term_analysis(text,text) TO authenticated;
