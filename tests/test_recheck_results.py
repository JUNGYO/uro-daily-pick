import json
from pathlib import Path
import sys
import tempfile
import unittest
from collections import Counter

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from evidence import source_blocks
from knowledge import KnowledgeStore, digest
from scientific_knowledge import accepted, numeric, supplemental_results, valid_references
from recheck_results import recheck, stage_if_current

BODY = 'Results\nOverall survival improved (adjusted HR 0.70, 95% CI 0.50–0.90; p < .001).'
TABLE = 'Results\nOutcome | OR (95% CI) | P value\nRecurrence | 1.43 (1.20-2.30) | 0.019'


def extract(body):
    return list(supplemental_results({b['id']:b['text'] for b in source_blocks(body)},Counter()))


class RecheckTests(unittest.TestCase):
    def test_passage_and_table_are_bound_to_their_own_values(self):
        r, = extract(BODY)
        self.assertEqual((r['measure'],r['p_value'],r['adjustment']),('HR','<.001','adjusted'))
        self.assertIsNone(r['timepoint'])
        self.assertIsNone(r['population'])
        self.assertIsNone(r['comparison'])
        t, = extract(TABLE)
        self.assertEqual((t['origin'],t['outcome'],t['p_value']),('results_table','Recurrence','=0.019'))
        self.assertEqual(len(t['evidence']),2)
        self.assertFalse(extract(TABLE.replace('Outcome','Subgroup')))
        self.assertNotIn('p_value', extract(BODY.replace('p < .001','p < .001 for interaction'))[0])

    def test_citations_missing_labels_and_invalid_intervals_are_skipped(self):
        for s in ['Discussion','Introduction','Results\nReferences','Results\nConclusions']:
            self.assertFalse(extract(BODY.replace('Results',s)))
        for s in ['Smith et al. reported overall survival','Death and overall survival','other']:
            self.assertFalse(extract(BODY.replace('Overall survival',s)))
        for s in ['IQR','range','95% CrI']:
            self.assertFalse(extract(BODY.replace('95% CI',s)))
        self.assertFalse(extract(BODY.replace('0.50','0.75')))
        self.assertFalse(extract(BODY.replace('0.70','-0.70')))

    def test_precision_and_reason_accounting(self):
        numeric('0.80','The reported estimate is 0.80.')
        for s in ('0.801','10.80','-0.80','0.80e-3'):
            with self.assertRaises(ValueError):
                numeric('0.80',s)
        reasons=Counter()
        _, n=accepted({'facts':[{}],'results':[{}]}, {},reasons)
        self.assertEqual(n,2)
        self.assertEqual({key.split(':')[0] for key in reasons},{'facts','results'})
        self.assertEqual(valid_references([{'pmid':'3','doi':'10.bad'},{'pmid':None,'doi':'10.bad'}]),
                         [{'pmid':'3','doi':None}])

    def test_retry_is_bounded_and_validated(self):
        from unittest.mock import patch
        from knowledge_worker import ask_with_results, scientific_fragment
        from scientific_knowledge import schema
        blocks = source_blocks(BODY)
        validate = lambda v: scientific_fragment(v,{b['id']:b['text'] for b in blocks})
        first = validate({'concepts':[], 'findings':[], 'science':{'facts':[],'results':[{}]}})
        good = extract(BODY)[0]
        del good['origin'],good['p_value']
        with patch('knowledge_worker.ask',return_value=first), patch('knowledge_worker.chat',
                return_value=json.dumps({'facts':[], 'results':[good]})) as chat:
            value = ask_with_results('sys','text',{'properties':{'science':schema(blocks)}},
                                     validate,Path('.'),None,cache_directory=Path('.'))
            self.assertEqual(chat.call_count,1)
            self.assertEqual(value['science']['results'],[good])
            self.assertEqual(value['science_retry']['accepted'],1)

    def test_stale_duplicate_and_raw_source_protection(self):
        import hashlib
        with tempfile.TemporaryDirectory() as directory:
            store=KnowledgeStore(Path(directory))
            try:
                doc={'content_text':BODY,'content_hash':hashlib.sha256(BODY.encode()).hexdigest()}
                paper={'pmid':'129','title':'Study'}
                store.observe(paper,doc)
                payload={'results':[], 'coverage':{'results_total':0},'pmid':'129','title':'Study',
                         'content_hash':doc['content_hash'],'provenance':{'review_status':'unreviewed'}}
                with store.db:
                    store.db.execute("UPDATE sources SET state='done'")
                    store.stage('source','129',payload)
                    store.stage('science','129',payload)
                    store.db.execute("UPDATE publications SET pending=0")
                def current():
                    return store.db.execute("SELECT s.*,p.revision,p.payload FROM sources s JOIN publications p ON p.id=s.pmid AND p.kind='science'").fetchone()
                row = current()
                value, changes = recheck(row,doc,Counter())
                self.assertEqual(len(changes),1)
                self.assertNotIn('quote',json.dumps(value))
                self.assertNotIn('evidence',json.dumps(value))
                with self.assertRaises(ValueError):
                    recheck(row,{**doc,'content_text':'other'},Counter())
                rev=stage_if_current(store,row,value)
                self.assertEqual(rev,digest(value))
                self.assertIsNone(stage_if_current(store,row,value))
                store.acknowledge('science','129',rev)
                self.assertFalse(recheck(current(),doc,Counter())[1])
            finally:
                store.close()
