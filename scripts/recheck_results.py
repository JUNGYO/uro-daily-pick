"""Recheck completed scientific records from local originals. Dry run by default."""
import argparse
from collections import Counter
import json
from pathlib import Path
import time

from evidence import source_blocks
from knowledge import KnowledgeStore, digest, encode, now
from knowledge_worker import load_original
import scientific_knowledge as science


def recheck(row, document, reasons):
    value = json.loads(row['payload'])
    paper = json.loads(row['paper'])
    if (KnowledgeStore.source_identity(paper,document) !=
            (row['pmid'],row['fingerprint'],row['content_hash'])
            or paper.get('integrity_status','current') != 'current'
            or value['pmid'] != row['pmid'] or value['title'] != paper['title']
            or value['content_hash'] != row['content_hash'] or digest(value) != row['revision']
            or value['provenance']['review_status'] != 'unreviewed'):
        raise ValueError('Stale record')
    blocks = {b['id']:b['text'] for b in source_blocks(document['content_text'])}
    before = len(value['results'])
    additions = list(science.supplemental_results(blocks, reasons))
    science.supplement(value,additions)
    return value, value['results'][before:]


def stage_if_current(store, row, value):
    """Lease only a new revision for one send. Existing work is never claimed."""
    with store.db:
        store.db.execute("BEGIN IMMEDIATE")
        if not store.db.execute("""SELECT 1 FROM sources s
            JOIN publications p ON p.kind='science' AND p.id=s.pmid AND p.pending=0
            JOIN publications src ON src.kind='source' AND src.id=s.pmid AND src.pending=0
            WHERE s.pmid=? AND s.state='done' AND s.fingerprint=? AND s.content_hash=?
              AND s.paper=? AND p.revision=?
              AND json_extract(src.payload,'$.content_hash')=s.content_hash
              AND json_extract(src.payload,'$.title')=json_extract(s.paper,'$.title')""",
            tuple(row[k] for k in ('pmid','fingerprint','content_hash','paper','revision'))).fetchone():
            return None
        value['provenance']['extracted_at'] = now()
        revision = store.stage('science',row['pmid'],value)
        store.db.execute("INSERT OR IGNORE INTO scientific_history VALUES (?,?,?,?,?)",
                         (row['pmid'],row['fingerprint'],revision,encode(value),now()))
        store.db.execute("UPDATE publications SET retry_at=? WHERE kind='science' AND id=? AND revision=?",
                         (time.time()+120,row['pmid'],revision))
        return revision


def publish(store, service, row, value):
    revision = stage_if_current(store,row,value)
    if not revision:
        return 'changed_during_scan'
    service.sync_deadline = time.monotonic()+15
    try:
        result = service.request('rpc/publish_scientific_knowledge', {
            'p_worker_id':service.config['id'],'p_token':service.token,
            'p_revision':revision,'p_payload':value})
    except (RuntimeError,OSError,ValueError):
        return 'pending'
    if result != {'id':row['pmid'],'revision':revision}:
        return 'pending'
    store.acknowledge('science',row['pmid'],revision)
    return 'acknowledged'


def run(store, state, service=None, limit=None):
    stats, reasons = Counter(), Counter()
    # Materialize IDs only. A slow scan must not retain a WAL read transaction.
    rows = store.db.execute("""SELECT s.pmid FROM sources s
        JOIN publications p ON s.pmid=p.id AND p.kind='science' AND p.pending=0
        WHERE s.state='done' ORDER BY CASE json_extract(s.paper,'$.study_type')
        WHEN 'rct' THEN 0 WHEN 'meta_analysis' THEN 0 WHEN 'prospective' THEN 1
        WHEN 'retrospective' THEN 1 ELSE 2 END,json_extract(s.paper,'$.pub_date') DESC,s.pmid""").fetchall()
    for pmid, in rows[:limit]:
        row = store.db.execute("""SELECT s.*,p.revision,p.payload FROM sources s
            JOIN publications p ON s.pmid=p.id AND p.kind='science' AND p.pending=0
            WHERE s.state='done' AND s.pmid=?""",(pmid,)).fetchone()
        if not row:
            stats['changed_during_scan']+=1
            continue
        try:
            paper = json.loads(row['paper'])
            value, added = recheck(row,load_original(state,paper),reasons)
            stats['checked'] += 1
            if not added:
                continue
            if service is not None:
                # Recheck identity after parsing and before queuing any publication.
                if load_original(state,paper)['content_hash'] != row['content_hash']:
                    raise ValueError('Original changed')
                status = publish(store,service,row,value)
            else:
                status = 'preview'
            stats[status] += 1
            stats[status+'_first_result'] += len(value['results'])==len(added)
            stats[status+'_estimates'] += len(added)
            stats[status+'_p_values'] += sum('p_value' in r for r in added)
            if stats[status]%20==0:
                print(encode(dict(stats)),flush=True)
        except (OSError, ValueError, TypeError, KeyError) as error:
            stats['skipped_'+type(error).__name__]+=1
    return {'counts':dict(stats),'excluded':dict(reasons)}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--state-dir',required=True,type=Path)
    parser.add_argument('--publish',action='store_true')
    parser.add_argument('--limit',type=int)
    args=parser.parse_args()
    state=args.state_dir.resolve(strict=True)
    target=(state.parent/'knowledge').resolve(strict=True)
    if (not (target/'knowledge.sqlite3').is_file() or target==state or state in target.parents
            or any(s.lower().startswith('onedrive') for s in target.parts)):
        parser.error('Use an existing local knowledge archive')
    from inference_slots import _try_lock, _unlock
    from institution_worker import Service
    with (target/'results-review.lock').open('a+b') as lock:
        if not _try_lock(lock):
            parser.error('Review already active')
        store=KnowledgeStore(target)
        try:
            print(encode(run(store,state,Service(state) if args.publish else None,args.limit)),flush=True)
        finally:
            store.close()
            _unlock(lock)


if __name__ == '__main__':
    main()
