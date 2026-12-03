"""Upgrade the reviewed, instance-free v0.6 model through guarded platform APIs.

Without --apply this only prints a plan. This is a version-specific migration,
not an overwriting replacement for the additive importer.
"""
import argparse
from copy import deepcopy
import json
from pathlib import Path
import runpy
import traceback
from urllib.parse import quote

HERE = Path(__file__).resolve().parent
PLATFORM = HERE.parents[1]
ROOT = PLATFORM.parent
H = runpy.run_path(str(HERE / 'import-company-model.py'))


def contract(obj):
    return {k: v for k, v in obj.items() if k != 'graph'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base-url', default='http://127.0.0.1:8080')
    parser.add_argument('--workspace-dir', type=Path, default=PLATFORM / 'services/workspace-data/workspaces/ENV-OM-001')
    parser.add_argument('--output-dir', type=Path)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    packages = PLATFORM / 'ontology/model-packages/company'
    package = json.loads((packages / 'company-abstract.v0.7.json').read_text(encoding='utf-8'))
    prior_package = json.loads((packages / 'company-abstract.v0.6.json').read_text(encoding='utf-8'))
    H['validate'](package)
    api = H['Api'](args.base_url)
    before = api.call('GET', '/api/v1/object-model/export')
    workspace_id = before['workspace']['id']
    H['require'](workspace_id == 'ENV-OM-001', 'Unexpected workspace identity')
    workspace = args.workspace_dir.resolve()
    pointer = json.loads((workspace / '.store/current.json').read_bytes())
    persisted = json.loads((workspace / '.store/commits' / pointer['commitId'] / 'object-model.json').read_bytes())
    H['require'](H['comparable'](before) == H['comparable'](persisted), 'API does not match selected workspace directory')
    catalog_route = f'/api/v1/workspaces/{quote(workspace_id)}/terminology'
    catalog = api.call('GET', catalog_route)
    prior = H['resolve_model_domains'](prior_package, catalog)
    model = H['resolve_model_domains'](package, catalog)
    # resolve_model_domains projects current directory descriptions. Keep the intended updates.
    for d, wanted in zip(model['domains'], package['domains']):
        d['description'] = wanted['description']
    already_current = all(set(H['definitions'](before, k)) == set(H['definitions'](model, k)) and
                          all(H['matches'](H['definitions'](before, k)[o['id']], contract(o)) for o in model[k])
                          for k in ['objects', 'relations'])
    if already_current:
        H['require'](not H['plan_terminology_domains'](model, catalog), 'Model is current but terminology descriptions differ')
        print(json.dumps({'status': 'ALREADY_CURRENT', 'writes': 0, 'counts': H['counts'](before)}))
        return
    for kind in ['objects', 'relations']:
        actual = H['definitions'](before, kind)
        H['require'](set(actual) == set(H['definitions'](prior, kind)), f'Unexpected {kind} identities; refusing migration')
        for obj in prior[kind]:
            H['require'](H['matches'](actual[obj['id']], contract(obj)), 'Live v0.6 definition differs: ' + obj['id'])
    facts = api.call('GET', '/api/v1/facts/graph?limit=1')
    H['require'](facts['instanceCount'] == 0 and facts['relationCount'] == 0, 'Business instances exist; explicit data migration is required')
    old_relations = H['definitions'](before, 'relations')
    new_relations = H['definitions'](model, 'relations')
    plan = {'from': 'v0.6', 'to': 'v0.7', 'beforeCounts': H['counts'](before), 'afterCounts': H['counts'](model),
            'createObjects': sorted(set(H['definitions'](model, 'objects')) - set(H['definitions'](before, 'objects'))),
            'removeRelations': sorted(set(old_relations) - set(new_relations)),
            'createRelations': sorted(set(new_relations) - set(old_relations)),
            'updateRelations': sorted(set(new_relations) & set(old_relations)),
            'updateDomainDescriptions': True, 'factsRequiredEmpty': True}
    print(json.dumps(plan, ensure_ascii=False), flush=True)
    if not args.apply:
        return
    H['require'](args.output_dir is not None, '--output-dir is required when applying')
    output = args.output_dir.resolve()
    output.mkdir(parents=True, exist_ok=False)
    api.log = output / 'requests.jsonl'
    try:
        saved_before = H['backup_model'](api, workspace, output, workspace_id)
        H['require'](H['comparable'](saved_before) == H['comparable'](before), 'Model changed after preflight')
        H['backup_terminology'](api, workspace, workspace_id, output, catalog)
        protected = H['protected_hashes'](workspace)
        H['save'](output / 'protected-files-before.json', protected)
        H['save'](output / 'plan.json', plan)
        H['save'](output / 'package.json', model)
        old_elements = json.loads((workspace / 'elements.json').read_bytes())
        # One authoritative update per existing object unbinds old references and
        # revises business names/scalars, preserving its stable internal identity.
        current_objects = H['definitions'](before, 'objects')
        for obj in model['objects']:
            scalar = deepcopy(obj)
            scalar['attributes'] = [a for a in obj['attributes'] if a['dataType'] != 'Reference']
            scalar.pop('graph', None)
            scalar['changeReason'] = 'v0.7：明确公司主体、业务命名和对象边界；解绑旧概括引用'
            if obj['id'] in current_objects:
                api.call('PATCH', '/api/v1/object-types/' + quote(obj['id']), scalar, current_objects[obj['id']]['revision'])
            else:
                api.call('POST', '/api/v1/object-types', scalar)
        for rid in plan['removeRelations']:
            api.call('DELETE', '/api/v1/relationships/' + quote(rid))
        for r in model['relations']:
            body = dict(r, inverse=None, changeReason='v0.7：区分必要角色，明确公司提供与产品板块归属')
            if r['id'] in old_relations:
                api.call('PATCH', '/api/v1/relationships/' + quote(r['id']), body, old_relations[r['id']]['revision'])
            else:
                api.call('POST', '/api/v1/relationships', body)
        for obj in model['objects']:
            route = '/api/v1/object-types/' + quote(obj['id'])
            latest = api.call('GET', route)
            api.call('PATCH', route, {'attributes': obj['attributes'], 'changeReason': 'v0.7：绑定完整业务角色与关系引用'}, latest['revision'])
        for wanted in model['domains']:
            current = next(d for d in catalog['domains'] if d['id'] == wanted['domainId'])
            if current['description'] != wanted['description']:
                catalog = api.call('PUT', catalog_route + '/domains/' + quote(current['id']),
                                   {'name': current['name'], 'code': current['code'], 'description': wanted['description']}, catalog['revision'])
        positions = {
            'OWN': (100, 120), 'BUS': (900, 120), 'UNIT': (500, 120), 'COM': (1300, 120),
            'PER': (100, 370), 'PRJ': (500, 370), 'ORG': (900, 370), 'OFF': (1300, 370), 'OTH': (1700, 370),
            'CTL': (100, 620), 'APT': (500, 620), 'FIN': (900, 620), 'SEC': (1300, 620), 'TRD': (1700, 620),
            'ESG': (100, 870), 'LEG': (500, 870), 'AGR': (900, 870), 'TXN': (1300, 870),
        }
        graph = api.call('GET', '/api/v1/object-model/graph')
        api.call('PUT', '/api/v1/object-model/layout', {'positions': {'OBJ-CO-' + code: {'x': xy[0], 'y': xy[1]} for code, xy in positions.items()}}, graph['layoutRevision'])
        expected_before = deepcopy(before)
        expected_before['relations'] = [r for r in before['relations'] if r['id'] in new_relations]
        result = H['verify'](api, model, expected_before, workspace, output, protected, catalog)
        after = api.call('GET', '/api/v1/object-model/export')
        H['require'](H['counts'](after) == model['meta']['counts'], 'Unexpected final definition counts')
        H['require'](set(H['definitions'](after, 'relations')) == set(new_relations), 'Superseded relationships remain')
        H['require'](api.call('GET', '/api/v1/facts/graph?limit=1') == facts, 'Fact data changed')
        check = deepcopy(after)
        check['meta'] = package['meta']
        H['validate'](check)
        new_elements = json.loads((workspace / 'elements.json').read_bytes())
        def keys(elements):
            entries = elements if isinstance(elements, list) else elements.get('elements', [])
            return {e['id']: e['elementKey'] for e in entries if e.get('kind') == 'OBJECT' or e.get('elementType') == 'OBJECT_TYPE'}
        old_keys, new_keys = keys(old_elements), keys(new_elements)
        H['require'](len(old_keys) == len(prior['objects']), 'Internal object identity snapshot is incomplete')
        H['require'](all(new_keys.get(k) == v for k, v in old_keys.items()), 'Existing object internal identity changed')
        original_catalog = json.loads((output / 'before-terminology.json').read_text(encoding='utf-8'))
        H['require'](all(catalog[k] == original_catalog[k] for k in ['terms', 'vocabularies']), 'Terminology terms or vocabularies changed')
        H['require']({d['id'] for d in catalog['domains']} == {d['id'] for d in original_catalog['domains']}, 'Domain identities changed')
        result.update(apiWriteCount=api.writes, factsUnchanged=True, previousObjectKeysPreserved=True,
                      multipleRelationsAllowed=True, removedRelations=plan['removeRelations'],
                      businessConstraints='declared-for-business-review; not an automatic rule engine')
        H['save'](output / 'verification.json', result)
        print(json.dumps(result, ensure_ascii=False, indent=2), flush=True)
    except Exception as error:
        H['save'](output / 'failure.json', {'error': str(error), 'apiWrites': api.writes, 'traceback': traceback.format_exc()})
        raise


if __name__ == '__main__':
    main()
