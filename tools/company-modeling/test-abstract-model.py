"""Preserve the historical v0.6 pair restriction without connecting to the platform."""
from pathlib import Path
from copy import deepcopy
import json,runpy,unittest

here=Path(__file__).parent
h=runpy.run_path(str(here/'import-company-model.py'))
model=json.loads((here.parents[1]/'ontology/model-packages/company/company-abstract.v0.6.json').read_text(encoding='utf-8'))

class AbstractModelTests(unittest.TestCase):
    def test_historical_v06_model_has_one_abstract_relation_per_pair(self):
        h['validate'](model)
        self.assertEqual(h['counts'](model),{'domains':10,'objects':17,'attributes':250,'relations':24})

    def with_extra_relation(self,source,target):
        changed=deepcopy(model)
        obj=next(obj for obj in changed['objects'] if obj['id']==source)
        relation=deepcopy(changed['relations'][0])
        relation.update(id='REL-TEST-EXTRA',sourceType=source,targetType=target,domainId=obj['domainId'],
            crossDomainDeclared=obj['domainId']!=next(obj for obj in changed['objects'] if obj['id']==target)['domainId'])
        changed['relations'].append(relation)
        obj['attributes'].append({'id':'ATTR-TEST-EXTRA','name':'额外引用','dataType':'Reference','required':relation['sourceCardinality']['min']>0,
            'cardinality':deepcopy(relation['sourceCardinality']),'relationRef':relation['id'],'referenceTarget':[target]})
        changed['meta']['counts']=h['counts'](changed)
        return changed

    def test_role_split_cannot_reintroduce_a_duplicate_under_a_union_target(self):
        with self.assertRaisesRegex(RuntimeError,'Multiple abstract relations'):
            h['validate'](self.with_extra_relation('OBJ-CO-OWN','OBJ-CO-ORG'))

    def test_opposite_direction_cannot_reintroduce_the_same_abstract_pair(self):
        with self.assertRaisesRegex(RuntimeError,'Multiple abstract relations'):
            h['validate'](self.with_extra_relation('OBJ-CO-ORG','OBJ-CO-LEG'))

if __name__=='__main__':unittest.main()
