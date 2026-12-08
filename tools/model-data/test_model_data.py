"""Generic engine regressions; example model definitions themselves live in JSON."""
from copy import deepcopy
from pathlib import Path
import unittest
import json
import tempfile
from model_data import Model, check_rules, load_package, read, run_cases


class ModelDataTests(unittest.TestCase):
    def setUp(self):
        _, self.model, self.rules, self.cases = load_package(Path(__file__).with_name('fixtures') / 'manifest.json')

    def test_independent_domain_uses_identical_engine(self):
        self.assertEqual(run_cases(self.model, self.rules, self.cases), len(self.cases['cases']))
        self.assertGreater(len(self.model.effective(list(self.model.objects)[-1])), 1)

    def test_definition_changes_are_read_from_data(self):
        rules = deepcopy(self.rules)
        rule = next(r for r in rules['rules'] if r['kind'] == 'numeric_range')
        rule['max'] = 100
        case = deepcopy(next(c for c in self.cases['cases'] if c.get('mustInclude') == [rule['id']]))
        case['expectClean'] = True
        case['mustInclude'] = []
        self.assertEqual(run_cases(self.model, rules, {'cases': [case]}), 1)

    def test_invalid_references_and_executable_operators_fail_closed(self):
        rules = deepcopy(self.rules)
        rules['rules'][0]['fieldRef'] = 'missing'
        with self.assertRaisesRegex(ValueError, 'constraint field'):
            check_rules(self.model, rules)
        rules['rules'][0]['kind'] = 'python_expression'
        with self.assertRaisesRegex(ValueError, 'Unsupported declarative rule'):
            check_rules(self.model, rules)

    def test_inheritance_cycle_is_rejected(self):
        model = deepcopy(self.model.data)
        obj = model['objects'][-1]
        obj['parentTypeId'] = obj['id']
        with self.assertRaises(ValueError):
            Model(model)

    def test_package_paths_cannot_load_code_or_escape_the_package(self):
        manifest = read(Path(__file__).with_name('fixtures') / 'manifest.json')
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'manifest.json'
            for value in ['../outside.json', 'executable.py']:
                manifest['modelFile'] = value
                path.write_text(json.dumps(manifest), encoding='utf-8')
                with self.assertRaisesRegex(ValueError, 'entries must be JSON'):
                    load_package(path)


if __name__ == '__main__':
    unittest.main()
