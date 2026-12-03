"""Business contract regressions for the agreed model, without platform writes."""
from copy import deepcopy
import json
from pathlib import Path
import runpy
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
H = runpy.run_path(str(HERE / 'import-company-model.py'))
MODEL = json.loads((HERE.parents[1] / 'ontology/model-packages/company/company-abstract.v0.7.json').read_text(encoding='utf-8'))
OBJECTS = {o['id']: o for o in MODEL['objects']}
RELATIONS = {r['id']: r for r in MODEL['relations']}


class CompanyBusinessTests(unittest.TestCase):
    def test_package_is_consistent_and_uses_business_names(self):
        H['validate'](MODEL)
        self.assertEqual(OBJECTS['OBJ-CO-ORG']['name'], '公司')
        for o in MODEL['objects']:
            self.assertNotIn('记录', o['name'])
            self.assertNotIn('安排', o['name'])
        self.assertNotIn('COMPANY', [v['code'] for a in OBJECTS['OBJ-CO-OTH']['attributes'] for v in a.get('allowedValues', [])])

    def test_actual_provider_and_product_classification_are_independent(self):
        provider = RELATIONS['REL-CO-ORG-offerings']
        classification = RELATIONS['REL-CO-OFF-businessLines']
        self.assertEqual((provider['sourceType'], provider['name'], provider['targetType']), ('OBJ-CO-ORG', '提供', 'OBJ-CO-OFF'))
        self.assertEqual((classification['sourceType'], classification['name'], classification['targetType']), ('OBJ-CO-OFF', '归属', 'OBJ-CO-BUS'))
        self.assertEqual(classification['sourceCardinality'], {'min': 0, 'max': 'N'})
        self.assertFalse(any(r['sourceType'] == 'OBJ-CO-BUS' and r['name'] == '提供' and r['targetType'] == 'OBJ-CO-OFF' for r in RELATIONS.values()))
        # A product can be provided by a subsidiary but classified under a parent
        # company's board; the model must not force provider == board owner.
        self.assertEqual(provider['targetCardinality']['max'], 'N')
        self.assertEqual(RELATIONS['REL-CO-ORG-businessLines']['targetCardinality']['max'], 1)

    def test_same_company_type_can_fill_different_ownership_roles(self):
        holder = RELATIONS['REL-CO-OWN-holder']
        target = RELATIONS['REL-CO-OWN-company']
        self.assertIn('OBJ-CO-ORG', holder['targetType'])
        self.assertEqual(target['targetType'], 'OBJ-CO-ORG')
        self.assertEqual(holder['sourceCardinality'], {'min': 1, 'max': 1})
        self.assertEqual(target['sourceCardinality'], {'min': 1, 'max': 1})
        self.assertNotEqual(holder['name'], target['name'])
        self.assertNotIn('REL-CO-OWN-involvedObjects', RELATIONS)

    def test_legal_roles_are_not_a_single_litigation_template(self):
        for key in ['applicants', 'respondents', 'authorities', 'guarantors', 'debtors', 'creditors', 'pledgors', 'pledgees']:
            self.assertEqual(RELATIONS['REL-CO-LEG-' + key]['sourceCardinality']['min'], 0)
        self.assertNotIn('REL-CO-LEG-participants', RELATIONS)
        self.assertNotIn('ATTR-CO-TXN-counterpartyRole', [a['id'] for a in OBJECTS['OBJ-CO-TXN']['attributes']])

    def test_one_real_incident_can_reference_multiple_companies(self):
        self.assertEqual(RELATIONS['REL-CO-ESG-company']['sourceCardinality'], {'min': 1, 'max': 'N'})

    def test_multirelations_still_reject_duplicate_meanings(self):
        changed = deepcopy(MODEL)
        duplicate = deepcopy(RELATIONS['REL-CO-OWN-holder'])
        duplicate['id'] = 'REL-TEST-DUPLICATE'
        changed['relations'].append(duplicate)
        source = next(o for o in changed['objects'] if o['id'] == duplicate['sourceType'])
        ref = deepcopy(next(a for a in source['attributes'] if a.get('relationRef') == 'REL-CO-OWN-holder'))
        ref.update(id='ATTR-TEST-DUPLICATE', name='重复角色', relationRef=duplicate['id'])
        source['attributes'].append(ref)
        changed['meta']['counts'] = H['counts'](changed)
        with self.assertRaisesRegex(RuntimeError, 'Duplicate relationship meaning'):
            H['validate'](changed)

    def test_reference_targets_and_cardinalities_cannot_drift_from_role(self):
        changed = deepcopy(MODEL)
        source = next(o for o in changed['objects'] if o['id'] == 'OBJ-CO-COM')
        ref = next(a for a in source['attributes'] if a.get('relationRef') == 'REL-CO-COM-company')
        ref['cardinality']['max'] = 'N'
        with self.assertRaisesRegex(RuntimeError, 'Reference/relation mismatch'):
            H['validate'](changed)

    def test_only_model_view_temporary_files_are_outside_business_protection(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            suffix = '.c6660ae8-9a48-45d1-9cb2-627efe2b2363.tmp'
            (root / ('elements.json' + suffix)).write_text('model view', encoding='utf-8')
            (root / ('object-facts.json' + suffix)).write_text('fact data', encoding='utf-8')
            hashes = H['protected_hashes'](root)
            self.assertNotIn('elements.json' + suffix, hashes)
            self.assertIn('object-facts.json' + suffix, hashes)


if __name__ == '__main__':
    unittest.main()
