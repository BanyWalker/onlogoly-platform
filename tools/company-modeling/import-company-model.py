"""Import abstract company definitions through the active platform API.

Uses only the Python standard library. Existing differing definitions are rejected;
matching definitions are skipped. No facts or business instances are written.
"""
from pathlib import Path
from datetime import datetime, timezone, timedelta
from collections import Counter
from copy import deepcopy
import argparse
import hashlib
import json
import re
import sys
import time
import urllib.request
import urllib.error
import urllib.parse
import uuid
import unicodedata

PLATFORM = Path(__file__).resolve().parents[2]
ROOT = PLATFORM.parent
LOCAL_TIME = timezone(timedelta(hours=8))


def sha(content):
    return hashlib.sha256(content).hexdigest()


def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def now():
    return datetime.now(LOCAL_TIME).isoformat(timespec='seconds')


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def matches(current, expected):
    """Compare the specified contract, allowing server-owned extra metadata."""
    if isinstance(expected, dict):
        return isinstance(current, dict) and all(k in current and matches(current[k], v) for k, v in expected.items())
    if isinstance(expected, list):
        return isinstance(current, list) and len(current) == len(expected) and all(matches(a, b) for a, b in zip(current, expected))
    return current == expected


def counts(model):
    return {'domains': len(model['domains']), 'objects': len(model['objects']),
            'attributes': sum(len(o['attributes']) for o in model['objects']),
            'relations': len(model['relations'])}


def validate(model):
    require(model.get('kind') == 'object-model' and model.get('schemaVersion') == '1.0', 'Invalid model package')
    require(counts(model) == model['meta']['counts'], 'Package counts do not match definitions')
    source = (ROOT / model['meta']['sourceDocument']).resolve()
    require(source.is_relative_to(ROOT) and source.is_file(), 'Source document is not in this workspace')
    require(sha(source.read_bytes()) == model['meta']['sourceSha256'], 'Source document changed; regenerate the package first')
    if 'reviewDocument' in model['meta']:
        review = (ROOT / model['meta']['reviewDocument']).resolve()
        require(review.is_relative_to(ROOT) and review.is_file(), 'Review document is not in this workspace')
        require(sha(review.read_bytes()) == model['meta'].get('reviewSha256'), 'Review document changed; regenerate the package first')
    domains = {d['domainId']: d for d in model['domains']}
    objects = {o['id']: o for o in model['objects']}
    relations = {r['id']: r for r in model['relations']}
    ids = list(domains) + list(objects) + list(relations)
    ids += [a['id'] for o in objects.values() for a in o['attributes']]
    require(len(ids) == len(set(ids)), 'Duplicate model element or attribute ID')
    for id_ in ids:
        require(bool(re.fullmatch(r'[A-Za-z][A-Za-z0-9_-]*', id_)), f'Invalid ID: {id_}')
    linked = Counter()
    for o in objects.values():
        require(o['domainId'] in domains and o['name'] and o['definition'], f'Invalid object: {o["id"]}')
        require(o['completeness'] == 'draft', 'The abstract model must remain a review draft')
        attrs = {a['id']: a for a in o['attributes']}
        require(len({a['name'] for a in attrs.values()}) == len(attrs), f'Duplicate attribute names: {o["id"]}')
        require(set(o['identitySpec']['attributes']) <= set(attrs), f'Missing identity attribute: {o["id"]}')
        for a in attrs.values():
            require(a['dataType'] in {'String', 'Integer', 'Decimal', 'Boolean', 'DateTime', 'Reference', 'Enumeration'}, f'Invalid type: {a["id"]}')
            c = a['cardinality']
            require(isinstance(c['min'], int) and c['min'] >= 0 and (c['max'] == 'N' or isinstance(c['max'], int) and c['max'] >= c['min']), f'Invalid cardinality: {a["id"]}')
            require(a['required'] == (c['min'] > 0), f'Required/cardinality mismatch: {a["id"]}')
            if a['dataType'] == 'Enumeration':
                codes = [v['code'] for v in a['allowedValues']]
                require(codes and len(codes) == len(set(codes)), f'Invalid enum: {a["id"]}')
            if a['dataType'] == 'Reference':
                require(set(a['referenceTarget']) <= set(objects), f'Unknown reference target: {a["id"]}')
                require(a['relationRef'] in relations, f'Unknown reference relation: {a["id"]}')
                r = relations[a['relationRef']]
                targets = r['targetType'] if isinstance(r['targetType'], list) else [r['targetType']]
                require(r['sourceType'] == o['id'] and a['referenceTarget'] == targets and a['cardinality'] == r['sourceCardinality'], f'Reference/relation mismatch: {a["id"]}')
                linked[r['id']] += 1
    require(set(linked) == set(relations) and all(v == 1 for v in linked.values()), 'Every relation must have exactly one matching Reference attribute')
    object_pairs = {}
    semantic_edges = set()
    for r in relations.values():
        if model['meta'].get('forwardOnly'):
            require(r.get('inverse') is None, f'Forward-only package contains an inverse name: {r["id"]}')
        targets = r['targetType'] if isinstance(r['targetType'], list) else [r['targetType']]
        require(r['sourceType'] in objects and targets and set(targets) <= set(objects), f'Invalid relation endpoints: {r["id"]}')
        require(r['domainId'] == objects[r['sourceType']]['domainId'], f'Invalid relation domain: {r["id"]}')
        cross = any(objects[t]['domainId'] != r['domainId'] for t in targets)
        require(r['crossDomainDeclared'] == cross, f'Invalid cross-domain declaration: {r["id"]}')
        for target in targets:
            semantic = (r['sourceType'], target, unicodedata.normalize('NFKC', r['name']).strip())
            require(semantic not in semantic_edges, f'Duplicate relationship meaning: {r["id"]}')
            semantic_edges.add(semantic)
        if model['meta'].get('singleRelationPerObjectPair'):
            for target in targets:
                pair = tuple(sorted((r['sourceType'], target)))
                require(pair not in object_pairs, f'Multiple abstract relations for object pair {pair}: {object_pairs.get(pair)} / {r["id"]}')
                object_pairs[pair] = r['id']


class Api:
    def __init__(self, base):
        url = urllib.parse.urlparse(base)
        require(url.scheme in {'http', 'https'} and url.hostname in {'127.0.0.1', 'localhost', '::1'}, 'This importer targets a local platform service')
        self.base = base.rstrip('/')
        self.log = None
        self.writes = 0

    def call(self, method, path, body=None, revision=None):
        headers = {'Accept': 'application/json'}
        data = None
        if body is not None:
            headers['Content-Type'] = 'application/json; charset=utf-8'
            data = json.dumps(body, ensure_ascii=False).encode('utf-8')
        if revision is not None:
            headers['If-Match'] = str(revision)
        request = urllib.request.Request(self.base + path, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                payload = json.load(response)
                status = response.status
        except urllib.error.HTTPError as error:
            raise RuntimeError(f'{method} {path}: HTTP {error.code}: {error.read().decode("utf-8", errors="replace")}') from error
        require('data' in payload, f'Invalid API envelope: {method} {path}')
        if method != 'GET':
            self.writes += 1
            if self.log:
                with self.log.open('a', encoding='utf-8') as file:
                    file.write(json.dumps({'time': now(), 'method': method, 'path': path, 'status': status,
                                           'requestId': payload.get('requestId')}, ensure_ascii=False) + '\n')
        return payload['data']


def definitions(model, key):
    id_key = 'domainId' if key == 'domains' else 'id'
    return {item[id_key]: item for item in model[key]}


def object_contract(obj):
    return {k: v for k, v in obj.items() if k not in {'attributes', 'graph'}}


def plan_import(model, current):
    plan = {'createDomains': [], 'createObjects': [], 'createRelations': [], 'completeObjects': [], 'skipObjects': []}
    for kind, plan_key in [('domains', 'createDomains'), ('relations', 'createRelations')]:
        existing = definitions(current, kind)
        for id_, wanted in definitions(model, kind).items():
            if id_ not in existing:
                plan[plan_key].append(id_)
            else:
                require(matches(existing[id_], wanted), f'Existing {kind} definition differs; retained without overwrite: {id_}')
    existing = definitions(current, 'objects')
    for wanted in model['objects']:
        id_ = wanted['id']
        if id_ not in existing:
            plan['createObjects'].append(id_)
            plan['completeObjects'].append(id_)
            continue
        obj = existing[id_]
        require(matches(obj, object_contract(wanted)), f'Existing object definition differs; retained without overwrite: {id_}')
        attrs = {a['id']: a for a in obj['attributes']}
        desired_attrs = {a['id']: a for a in wanted['attributes']}
        require(set(attrs) <= set(desired_attrs), f'Existing object has additional attributes; retained: {id_}')
        for attr_id, attr in attrs.items():
            require(matches(attr, desired_attrs[attr_id]), f'Existing attribute differs; retained: {attr_id}')
        if set(attrs) == set(desired_attrs):
            plan['skipObjects'].append(id_)
        else:
            plan['completeObjects'].append(id_)
    return plan


def terminology_domain_specs(model):
    """Keep existing model identities using DomainSelect's documented code alias."""
    result = []
    for domain in model['domains']:
        require(domain.get('code') or domain['domainId'].startswith('DOMAIN-'), 'Domain has no portable directory code')
        code = domain.get('code') or domain['domainId'][len('DOMAIN-'):]
        require(bool(re.fullmatch(r'[A-Z][A-Z0-9_-]{1,31}', code)), f'Invalid terminology domain code: {code}')
        result.append({'name': domain['name'], 'code': code, 'description': domain['description']})
    return result


def plan_terminology_domains(model, catalog):
    normalize = lambda value: unicodedata.normalize('NFKC', value).strip().lower()
    create = []
    for wanted in terminology_domain_specs(model):
        by_code = next((d for d in catalog['domains'] if normalize(d['code']) == normalize(wanted['code'])), None)
        by_name = next((d for d in catalog['domains'] if normalize(d['name']) == normalize(wanted['name'])), None)
        require(not by_name or by_name['code'] == wanted['code'], f'Existing terminology domain name has another code: {wanted["name"]}')
        if by_code:
            require(matches(by_code, wanted), f'Existing terminology domain differs; retained without overwrite: {wanted["code"]}')
        else:
            create.append(wanted)
    return create


def resolve_model_domains(model, catalog):
    """Portable package codes resolve once to the directory's stable identities."""
    resolved = deepcopy(model)
    ids = {}
    for domain in resolved['domains']:
        code = domain.get('code') or domain['domainId'][len('DOMAIN-'):]
        live = next((d for d in catalog['domains'] if d['code'] == code), None)
        if live is None:
            continue  # Dry-run before directory creation; execution resolves again below.
        ids[domain['domainId']] = live['id']
        domain.clear()
        domain.update(domainId=live['id'], terminologyDomainId=live['id'], name=live['name'], code=live['code'], description=live['description'])
    for kind in ['objects', 'relations']:
        for item in resolved[kind]:
            item['domainId'] = ids.get(item['domainId'], item['domainId'])
    return resolved


def backup_terminology(api, workspace, workspace_id, output, expected):
    route = f'/api/v1/workspaces/{urllib.parse.quote(workspace_id)}/terminology'
    latest = api.call('GET', route)
    require(latest == expected, 'Terminology catalog changed after preflight; retry before importing')
    file = workspace / 'terminology/current.json'
    if file.exists():
        content = file.read_bytes()
        stored = json.loads(content)
        def canonical(catalog):
            result = deepcopy(catalog)
            for kind in ['domains', 'vocabularies']:
                for entry in result[kind]:
                    entry.pop('termCount', None)
            return result
        require(canonical(latest) == canonical(stored), 'Terminology API differs from selected storage directory')
        save(output / 'before-terminology-store.json', stored)
        require(file.read_bytes() == content, 'Terminology storage changed during snapshot')
    else:
        require(latest['revision'] == 0, 'Terminology store file is missing')
    require(api.call('GET', route) == latest, 'Terminology catalog changed during snapshot')
    save(output / 'before-terminology.json', latest)
    return route


def comparable(model):
    # Domain presentation is an external directory projection, not model storage.
    result = {kind: definitions(model, kind) for kind in ['objects', 'relations']}
    result = deepcopy(result)
    for o in result['objects'].values():
        o.pop('graph', None)
    return result


def check_commit_chain(workspace, pointer, destination=None):
    cursor, version = pointer['commitId'], pointer['commitVersion']
    count = 0
    while cursor is not None:
        require(str(uuid.UUID(cursor)) == cursor, 'Invalid storage commit ID')
        directory = workspace / '.store/commits' / cursor
        manifest_bytes = (directory / 'manifest.json').read_bytes()
        manifest = json.loads(manifest_bytes)
        require(manifest['commitId'] == cursor and manifest['commitVersion'] == version, 'Storage commit chain is inconsistent')
        if destination:
            dest = destination / '.store/commits' / cursor
            dest.mkdir(parents=True, exist_ok=False)
            (dest / 'manifest.json').write_bytes(manifest_bytes)
        for name, digest in manifest['sha256'].items():
            require(Path(name).name == name, 'Invalid storage manifest path')
            content = (directory / name).read_bytes()
            require(sha(content) == digest, f'Storage checksum failed: {cursor}/{name}')
            if destination:
                (dest / name).write_bytes(content)
        cursor, version = manifest['parentCommitId'], version - 1
        count += 1
    require(version == 0, 'Storage commit chain does not reach its root')
    return count


def backup_model(api, workspace, output, expected_workspace):
    """Copy only the immutable committed model chain, guarded by its pointer.

    This is an online model snapshot, not a full live workspace directory copy.
    """
    pointer_path = workspace / '.store/current.json'
    pointer_bytes = pointer_path.read_bytes()
    pointer = json.loads(pointer_bytes)
    before = api.call('GET', '/api/v1/object-model/export')
    graph = api.call('GET', '/api/v1/object-model/graph')
    require(before['workspace']['id'] == expected_workspace, 'Unexpected active workspace')
    commit_model = json.loads((workspace / '.store/commits' / pointer['commitId'] / 'object-model.json').read_bytes())
    require(comparable(before) == comparable(commit_model), 'API workspace differs from the selected storage directory')
    backup = output / 'before-model-store'
    backup.mkdir(parents=True)
    commit_count = check_commit_chain(workspace, pointer, backup)
    require(pointer_path.read_bytes() == pointer_bytes, 'Workspace changed during snapshot; retry before importing')
    require(comparable(api.call('GET', '/api/v1/object-model/export')) == comparable(before), 'Workspace changed during snapshot; retry before importing')
    (backup / '.store/current.json').write_bytes(pointer_bytes)
    save(output / 'before-export.json', before)
    save(output / 'before-graph.json', graph)
    save(output / 'backup-manifest.json', {'workspace': expected_workspace, 'pointer': pointer, 'commits': commit_count,
                                         'pointerSha256': sha(pointer_bytes), 'kind': 'consistent-immutable-model-chain'})
    return before


def protected_hashes(workspace):
    ignored_roots = {'.store', 'revisions'}
    ignored_files = {'object-model.json', 'layout.json', 'elements.json', 'review-flags.json', 'events.jsonl'}
    result = {}
    for path in workspace.rglob('*'):
        if not path.is_file():
            continue
        relative = path.relative_to(workspace)
        # JsonModelStorage.refreshViews writes UUID-named temporary siblings of
        # the model's readable copies. They are model artifacts, not facts or
        # other protected business data; the immutable commit is verified below.
        if len(relative.parts) == 1 and re.fullmatch(
                r'(?:object-model\.json|layout\.json|elements\.json|review-flags\.json|events\.jsonl)\.[0-9a-f-]{36}\.tmp', relative.name):
            continue
        if relative.as_posix() == 'terminology/current.json':
            # Domain directory changes are intentional; terms and vocabularies
            # are compared separately from the catalog snapshots below.
            continue
        if relative.parts[0] in ignored_roots or len(relative.parts) == 1 and relative.name in ignored_files or path.name.endswith('.lock'):
            continue
        result[relative.as_posix()] = sha(path.read_bytes())
    return result


def verify(api, model, before, workspace, output, protected_before, terminology_before):
    after = api.call('GET', '/api/v1/object-model/export')
    graph = api.call('GET', '/api/v1/object-model/graph')
    if model['meta'].get('forwardOnly'):
        require(all(r.get('inverse') is None for r in after['relations']), 'Current model still contains inverse names')
    for kind in ['domains', 'objects', 'relations']:
        actual = definitions(after, kind)
        expected = definitions(model, kind)
        for id_, wanted in expected.items():
            contract = {k: v for k, v in wanted.items() if k != 'graph'}
            require(id_ in actual and matches(actual[id_], contract), f'Post-import definition mismatch: {id_}')
        for id_, previous in definitions(before, kind).items():
            if id_ not in expected:
                require(actual.get(id_) == previous, f'Unrelated model definition changed: {id_}')
    graph_objects = {o['id']: o for o in graph['objects']}
    for obj in model['objects']:
        actual = graph_objects.get(obj['id'])
        require(actual and actual['attributeCount'] == len(obj['attributes']), f'Graph object mismatch: {obj["id"]}')
        require(actual['identityAttrNames'] == ['业务标识'], f'Graph identity is not visible: {obj["id"]}')
    require(set(r['id'] for r in model['relations']) <= set(r['id'] for r in graph['relations']), 'Graph relations are incomplete')
    after_protected = protected_hashes(workspace)
    require(protected_before == after_protected, 'A non-model workspace file changed during import; inspect the protected-file report')
    pointer_bytes = (workspace / '.store/current.json').read_bytes()
    pointer = json.loads(pointer_bytes)
    commit_count = check_commit_chain(workspace, pointer)
    persisted = json.loads((workspace / '.store/commits' / pointer['commitId'] / 'object-model.json').read_bytes())
    require(comparable(persisted) == comparable(after), 'Durable definitions and API definitions differ')
    require(all(set(d) <= {'domainId', 'terminologyDomainId'} and d['domainId'] == d['terminologyDomainId']
                for d in persisted['domains']), 'Model storage contains independent domain metadata')
    require((workspace / '.store/current.json').read_bytes() == pointer_bytes, 'Workspace changed during durable verification')
    save(output / 'after-export.json', after)
    save(output / 'after-graph.json', graph)
    save(output / 'protected-files-after.json', after_protected)
    catalog = api.call('GET', f'/api/v1/workspaces/{urllib.parse.quote(after["workspace"]["id"])}/terminology')
    require(not plan_terminology_domains(model, catalog), 'Company domains are missing from the terminology directory')
    for kind in ['terms', 'vocabularies']:
        require(catalog[kind] == terminology_before[kind], f'Unrelated terminology {kind} changed')
    old_domains = {d['id']: d for d in terminology_before['domains']}
    live_domains = {d['id']: d for d in catalog['domains']}
    require(all(live_domains.get(id_) == previous for id_, previous in old_domains.items()), 'Existing terminology domain changed')
    mappings = []
    for domain in model['domains']:
        code = domain.get('code') or domain['domainId'][len('DOMAIN-'):]
        directory = next(d for d in catalog['domains'] if d['code'] == code)
        require(domain['domainId'] == directory['id'] and domain['name'] == directory['name'], 'Domain directory identity mismatch')
        mappings.append({'modelDomainId': domain['domainId'], 'terminologyDomainId': directory['id'],
                         'code': code, 'name': domain['name'], 'binding': 'direct-directory-id'})
    save(output / 'after-terminology.json', catalog)
    save(output / 'domain-mappings.json', mappings)
    result = {'status': 'PASS', 'completedAt': now(), 'workspaceId': after['workspace']['id'],
              'imported': counts(model), 'workspaceCounts': counts(after), 'modelStatus': 'draft',
              'sourceSha256': model['meta']['sourceSha256'], 'commit': pointer,
              'verifiedCommitCount': commit_count, 'protectedFilesUnchanged': len(after_protected),
              'terminologyDomains': len(catalog['domains']), 'mappedCompanyDomains': len(mappings),
              'checks': ['all intended domain/object/attribute/relation fields match the package',
                         'Reference targets, relation bindings and cardinalities match',
                         'Chinese names, enumeration codes and recordCode identities preserved',
                         'graph contains every imported object and relation',
                         'unrelated model definitions and protected module files unchanged',
                         'all company domains directly reference terminology stable IDs',
                         'existing terminology domains, terms and vocabularies unchanged',
                         'complete committed storage chain checksums valid',
                         'API export matches durable model commit'],
              'resultDirectory': str(output)}
    save(output / 'verification.json', result)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--model', type=Path, default=PLATFORM / 'ontology/model-packages/company/company-abstract.v0.7.json')
    parser.add_argument('--base-url', default='http://127.0.0.1:8080')
    parser.add_argument('--workspace-dir', type=Path, default=PLATFORM / 'services/workspace-data/workspaces/ENV-OM-001')
    parser.add_argument('--expected-workspace', default='ENV-OM-001')
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--verify-only', action='store_true')
    parser.add_argument('--output-dir', type=Path)
    args = parser.parse_args()
    package = json.loads(args.model.read_text(encoding='utf-8'))
    validate(package)
    model_version = package['meta'].get('version', '未指定版本')
    api = Api(args.base_url)
    current = api.call('GET', '/api/v1/object-model/export')
    require(current['workspace']['id'] == args.expected_workspace, 'Unexpected active workspace')
    session = api.call('GET', '/api/v1/terminology/session')
    require(session['workspaceId'] == args.expected_workspace and session['canView'] and session['storageAvailable'], 'Terminology directory is unavailable')
    terminology = api.call('GET', f'/api/v1/workspaces/{urllib.parse.quote(args.expected_workspace)}/terminology')
    directory_plan = plan_terminology_domains(package, terminology)
    require(not directory_plan or session['canEdit'], 'Terminology domain creation requires editing access')
    model = resolve_model_domains(package, terminology)
    plan = plan_import(model, current)
    print(json.dumps({'phase': 'preflight', 'packageCounts': counts(model), 'workspaceCounts': counts(current),
                      'plan': {**{k: len(v) for k, v in plan.items()}, 'createTerminologyDomains': len(directory_plan)},
                      'workspace': args.expected_workspace}, ensure_ascii=False), flush=True)
    if args.dry_run:
        return
    if args.verify_only:
        require(not any(plan[k] for k in ['createDomains', 'createObjects', 'createRelations', 'completeObjects']), 'Model has not been fully imported')
        require(not directory_plan, 'Company domains have not been registered in terminology')
    stamp = datetime.now(LOCAL_TIME).strftime('%Y%m%d-%H%M%S-%f')
    output = (args.output_dir or ROOT / f'tool-results/company-model-import-{stamp}').resolve()
    output.mkdir(parents=True, exist_ok=False)
    save(output / 'package.json', model)
    save(output / 'plan.json', plan)
    save(output / 'terminology-plan.json', directory_plan)
    save(output / 'run.json', {'startedAt': now(), 'baseUrl': args.base_url, 'workspace': args.expected_workspace,
                              'modelPath': str(args.model.resolve()), 'packageSha256': sha(args.model.read_bytes())})
    api.log = output / 'requests.jsonl'
    try:
        model_writes = any(plan[k] for k in ['createDomains', 'createObjects', 'createRelations', 'completeObjects'])
        if model_writes:
            before = backup_model(api, args.workspace_dir.resolve(), output, args.expected_workspace)
        else:
            before = api.call('GET', '/api/v1/object-model/export')
            save(output / 'before-export.json', before)
            save(output / 'before-graph.json', api.call('GET', '/api/v1/object-model/graph'))
            save(output / 'backup-manifest.json', {'kind': 'no-model-writes', 'modelPointer': json.loads((args.workspace_dir / '.store/current.json').read_bytes())})
        require(comparable(before) == comparable(current), 'Model changed after preflight; retry before importing')
        terminology_route = backup_terminology(api, args.workspace_dir.resolve(), args.expected_workspace, output, terminology)
        protected = protected_hashes(args.workspace_dir.resolve())
        save(output / 'protected-files-before.json', protected)
        if not args.verify_only:
            for item in directory_plan:
                terminology = api.call('POST', terminology_route + '/domains', item, terminology['revision'])
            model = resolve_model_domains(package, terminology)
            plan = plan_import(model, api.call('GET', '/api/v1/object-model/export'))
            print(f'Terminology company domains ready: {len(package["domains"])}; models use directory IDs directly.', flush=True)
            for index, item in enumerate(model['objects'], 1):
                if item['id'] in plan['createObjects']:
                    scalar = deepcopy(item)
                    scalar['attributes'] = [a for a in scalar['attributes'] if a['dataType'] != 'Reference']
                    scalar['changeReason'] = f'导入公司抽象模型{model_version}：对象、标量属性与身份定义'
                    api.call('POST', '/api/v1/object-types', scalar)
                if index % 14 == 0:
                    print(f'Object skeletons and scalar attributes: {index}/{len(model["objects"])}', flush=True)
            for index, item in enumerate(model['relations'], 1):
                if item['id'] in plan['createRelations']:
                    api.call('POST', '/api/v1/relationships', item)
                if index % 26 == 0:
                    print(f'Relationships: {index}/{len(model["relations"])}', flush=True)
            for index, item in enumerate(model['objects'], 1):
                if item['id'] in plan['completeObjects']:
                    path = '/api/v1/object-types/' + urllib.parse.quote(item['id'])
                    latest = api.call('GET', path)
                    scalar = object_contract(item)
                    require(matches(latest, scalar), f'Object changed during import: {item["id"]}')
                    body = {'attributes': item['attributes'], 'completeness': 'draft',
                            'changeReason': f'导入公司抽象模型{model_version}：补齐引用属性与规范关系绑定'}
                    api.call('PATCH', path, body, latest['revision'])
                if index % 14 == 0:
                    print(f'Complete object definitions: {index}/{len(model["objects"])}', flush=True)
        terminology_before = json.loads((output / 'before-terminology.json').read_text(encoding='utf-8'))
        result = verify(api, model, before, args.workspace_dir.resolve(), output, protected, terminology_before)
        result['apiWriteCount'] = api.writes
        save(output / 'verification.json', result)
        print(json.dumps(result, ensure_ascii=False, indent=2), flush=True)
    except Exception as error:
        save(output / 'failure.json', {'failedAt': now(), 'error': str(error), 'apiWriteCount': api.writes,
                                      'note': 'No automatic rollback or overwrite. Matching partial imports can be resumed by rerunning.'})
        raise


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
