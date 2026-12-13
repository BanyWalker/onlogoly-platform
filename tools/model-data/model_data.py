"""Read-only model checks. Domain definitions, constraints and cases come only from JSON."""
import argparse
from datetime import date, datetime
import json
import math
from pathlib import Path
from urllib.parse import urlparse


def read(path):
    return json.loads(Path(path).read_bytes())


def require(condition, message):
    if not condition:
        raise ValueError(message)


def target_ids(relation):
    value = relation['targetType']
    return value if isinstance(value, list) else [value]


class Model:
    def __init__(self, data):
        self.data = data
        self.objects = {o['id']: o for o in data['objects']}
        self.relations = {r['id']: r for r in data['relations']}
        require(len(self.objects) == len(data['objects']) and len(self.relations) == len(data['relations']), 'Duplicate type or relation ID')
        self.attributes = {}
        all_ids = set(self.objects) | set(self.relations)
        require(len(all_ids) == len(self.objects) + len(self.relations), 'Overlapping type and relation IDs')
        for obj in self.objects.values():
            for attr in obj['attributes']:
                require(attr['id'] not in all_ids, 'Duplicate attribute ID: ' + attr['id'])
                all_ids.add(attr['id'])
                self.attributes[attr['id']] = attr
        for obj in self.objects.values():
            effective = self.effective(obj['id'])
            require(len({a['name'] for a in effective}) == len(effective), 'Repeated inherited attribute name: ' + obj['id'])
            names = [a for a in effective if a.get('displayAsName')]
            require(len(names) <= 1, 'Multiple instance name attributes')
            for attr in names:
                require(attr['dataType'] == 'String' and attr['cardinality']['max'] == 1, 'Instance name must be single text')
            for attr in effective:
                if attr.get('textFormat'):
                    require(attr['dataType'] == 'String' and attr['textFormat'] in {'singleline', 'multiline'}, 'Invalid text format')
                bounds = attr['cardinality']
                require(type(bounds['min']) is int and bounds['min'] >= 0 and (bounds['max'] == 'N' or type(bounds['max']) is int and bounds['max'] >= bounds['min']), 'Invalid attribute cardinality')
                if attr['dataType'] == 'Enumeration':
                    require(bool(attr.get('allowedValues')), 'Empty enumeration: ' + attr['id'])
                if attr.get('relationRef'):
                    r = self.relations.get(attr['relationRef'])
                    require(r is not None and self.assignable(obj['id'], r['sourceType']), 'Invalid relation projection')
                    require(set(attr['referenceTarget']) == set(target_ids(r)), 'Mismatched projection targets')
            identity = next((self.objects[t]['identitySpec']['attributes'] for t in self.chain(obj['id']) if self.objects[t]['identitySpec']['attributes']), [])
            require(bool(identity) and set(identity) <= {a['id'] for a in effective}, 'Missing inherited identity')
        for relation in self.relations.values():
            require(relation['sourceType'] in self.objects and set(target_ids(relation)) <= self.objects.keys(), 'Dangling relation endpoint')
            for field in ['sourceCardinality', 'targetCardinality']:
                bounds = relation[field]
                require(type(bounds['min']) is int and bounds['min'] >= 0 and (bounds['max'] == 'N' or type(bounds['max']) is int and bounds['max'] >= bounds['min']), 'Invalid relation cardinality')

    def chain(self, type_id):
        chain = []
        while type_id:
            require(type_id in self.objects and type_id not in chain and len(chain) < 8, 'Missing parent, cycle or excessive inheritance depth')
            chain.append(type_id)
            type_id = self.objects[type_id].get('parentTypeId', '')
        return chain

    def effective(self, type_id):
        return [a for t in reversed(self.chain(type_id)) for a in self.objects[t]['attributes']]

    def assignable(self, actual, expected):
        return expected in self.chain(actual)

    def counts(self):
        return dict(objects=len(self.objects), relations=len(self.relations), domains=len(self.data.get('domains', [])),
            attributes=len(self.attributes), abstractTypes=sum(o.get('isAbstract', False) for o in self.objects.values()),
            referenceAttributes=sum(a['dataType'] == 'Reference' for a in self.attributes.values()),
            scalarAttributes=sum(a['dataType'] != 'Reference' for a in self.attributes.values()),
            relationProperties=sum(len(r.get('properties', [])) for r in self.relations.values()))


KINDS = {'ordered_fields', 'numeric_range', 'requires_fields', 'requires_any', 'conditional_required', 'conditional_forbidden', 'disjoint_participants', 'irreflexive', 'acyclic'}


def check_rules(model, document):
    require(document.get('schemaVersion') == '1.0', 'Unsupported constraint format')
    for rule in document['rules']:
        require(rule['kind'] in KINDS, 'Unsupported declarative rule: ' + rule['kind'])
        require(rule['id'] and rule['message'], 'Rules require an ID and a message')
        if 'typeRef' in rule:
            require(rule['typeRef'] in model.objects, 'Unknown constraint type')
            available = {a['id'] for a in model.effective(rule['typeRef'])}
            refs = [rule[k] for k in ['fieldRef','startRef','endRef','conditionFieldRef'] if k in rule]
            refs += rule.get('fieldRefs', []) + rule.get('triggerFieldRefs', []) + rule.get('requiredFieldRefs', [])
            require(set(refs) <= available, 'Unknown or unrelated constraint field: ' + rule['id'])
        for key in ['relationRef', 'leftRelationRef', 'rightRelationRef']:
            if key in rule:
                require(rule[key] in model.relations, 'Unknown constraint relation')


def present(value):
    return value is not None and (not isinstance(value, str) or bool(value.strip())) and value != []


def validate_business(model, constraints, facts, complete=False):
    """No eval, executable expressions, domain names or model-specific branches."""
    errors = []
    edges = facts.get('relationInstances', [])
    instances = facts.get('instances', [])
    def issue(instance, code, message):
        errors.append(dict(instanceId=instance, rule=code, message=message))
    for instance in instances:
        key = instance['instanceId']
        attrs = {a['id']: a for a in model.effective(instance['objectTypeRef'])}
        values = instance.get('propertyValues', {})
        def value(ref):
            raw = values.get(attrs[ref]['name'])
            return raw.get('value') if isinstance(raw, dict) and 'value' in raw else raw
        for attr in attrs.values():
            v = value(attr['id'])
            if complete and attr.get('businessRequirement') in {'必填', '分析前必填'} and not present(v):
                issue(key, 'ANALYSIS_REQUIRED', '分析前缺少：' + attr['name'])
            if v is None or attr['dataType'] == 'Reference':
                continue
            for entry in v if isinstance(v, list) else [v]:
                fmt = attr.get('valueFormat')
                if fmt == 'date':
                    try:
                        require(date.fromisoformat(entry).isoformat() == entry, 'date')
                    except (ValueError, TypeError):
                        issue(key, 'DATE_INVALID', '日期须为真实完整日期：' + attr['name'])
                elif fmt == 'uri' and (not isinstance(entry, str) or not urlparse(entry).scheme or any(c.isspace() for c in entry)):
                    issue(key, 'URI_INVALID', '地址须为有效URI：' + attr['name'])
                if attr.get('logicalType') == 'DateTime':
                    try:
                        parsed = datetime.fromisoformat(entry.replace('Z', '+00:00'))
                        if parsed.tzinfo is None:
                            issue(key, 'TIMEZONE_REQUIRED', '时间须包含时区：' + attr['name'])
                    except (ValueError, AttributeError):
                        issue(key, 'DATETIME_INVALID', '时间格式错误：' + attr['name'])
        for rule in constraints['rules']:
            if 'typeRef' not in rule or not model.assignable(instance['objectTypeRef'], rule['typeRef']) or rule.get('completeOnly') and not complete:
                continue
            kind = rule['kind']
            violation = False
            if kind == 'ordered_fields':
                start, end = value(rule['startRef']), value(rule['endRef'])
                numeric = type(start) in {int, float} and type(end) in {int, float}
                dates = isinstance(start, str) and isinstance(end, str) and len(start) == len(end) == 10
                violation = (numeric and math.isfinite(start) and math.isfinite(end) or dates) and start > end
            elif kind == 'numeric_range':
                v = value(rule['fieldRef'])
                violation = v is not None and (type(v) not in {int, float} or not math.isfinite(v) or not rule['min'] <= v <= rule['max'])
            elif kind == 'requires_fields':
                violation = any(present(value(ref)) for ref in rule['triggerFieldRefs']) and any(not present(value(ref)) for ref in rule['requiredFieldRefs'])
            elif kind == 'requires_any':
                violation = not any(present(value(ref)) for ref in rule['fieldRefs'])
            elif kind in {'conditional_required', 'conditional_forbidden'}:
                matched = value(rule['conditionFieldRef']) in rule['values']
                violation = matched and (not present(value(rule['fieldRef'])) if kind == 'conditional_required' else present(value(rule['fieldRef'])))
            elif kind == 'disjoint_participants':
                def participants(ref):
                    return {e['targetInstanceId'] if e['sourceInstanceId'] == key else e['sourceInstanceId'] for e in edges if e['relationTypeRef'] == ref and key in {e['sourceInstanceId'], e['targetInstanceId']}}
                violation = bool(participants(rule['leftRelationRef']) & participants(rule['rightRelationRef']))
            if violation:
                issue(key, rule['id'], rule['message'])
        if complete:
            for relation in model.relations.values():
                for end, field, limit in [('sourceType','sourceInstanceId','sourceCardinality'), ('targetType','targetInstanceId','targetCardinality')]:
                    expected = [relation[end]] if end == 'sourceType' else target_ids(relation)
                    if any(model.assignable(instance['objectTypeRef'], t) for t in expected):
                        count = len({e['targetInstanceId'] if field == 'sourceInstanceId' else e['sourceInstanceId'] for e in edges if e['relationTypeRef'] == relation['id'] and e[field] == key})
                        if count < relation[limit]['min']:
                            issue(key, 'BUSINESS_RELATION_MIN', '分析前缺少关系：' + relation['name'])
    for rule in constraints['rules']:
        if rule['kind'] not in {'irreflexive', 'acyclic'}:
            continue
        selected = [e for e in edges if e['relationTypeRef'] == rule['relationRef']]
        if rule['kind'] == 'irreflexive':
            for edge in selected:
                if edge['sourceInstanceId'] == edge['targetInstanceId']:
                    issue(edge['sourceInstanceId'], rule['id'], rule['message'])
        else:
            graph = {}
            for edge in selected:
                graph.setdefault(edge['sourceInstanceId'], set()).add(edge['targetInstanceId'])
            degrees = {n: 0 for a, bs in graph.items() for n in [a, *bs]}
            for targets in graph.values():
                for target in targets:
                    degrees[target] += 1
            ready = [n for n, degree in degrees.items() if degree == 0]
            removed = 0
            while ready:
                node = ready.pop()
                removed += 1
                for target in graph.get(node, []):
                    degrees[target] -= 1
                    if degrees[target] == 0:
                        ready.append(target)
            if removed < len(degrees):
                issue(None, rule['id'], rule['message'])
    return errors


def load_package(manifest_path):
    path = Path(manifest_path).resolve()
    manifest = read(path)
    require(manifest.get('schemaVersion') == '1.0', 'Unsupported manifest')
    def location(key):
        target = (path.parent / manifest[key]).resolve()
        require(target.is_relative_to(path.parent) and target.suffix == '.json', 'Package entries must be JSON inside the package')
        return target
    model = Model(read(location('modelFile')))
    for key, count in manifest.get('expectedCounts', {}).items():
        require(model.counts().get(key) == count, 'Unexpected count: ' + key)
    constraints = read(location('constraintsFile'))
    check_rules(model, constraints)
    cases = read(location('validationCasesFile'))
    return manifest, model, constraints, cases


def run_cases(model, constraints, cases):
    for case in cases['cases']:
        actual = {v['rule'] for v in validate_business(model, constraints, case['facts'], case.get('complete', False))}
        require(set(case.get('mustInclude', [])) <= actual, 'Missing expected violation: ' + case['name'])
        require(not set(case.get('mustExclude', [])) & actual, 'Unexpected violation: ' + case['name'])
        if case.get('expectClean'):
            require(not actual, 'Expected clean case: ' + case['name'])
    return len(cases['cases'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=['validate', 'self-test', 'check-facts'])
    parser.add_argument('--manifest', type=Path, required=True)
    parser.add_argument('--facts', type=Path)
    parser.add_argument('--complete', action='store_true')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    manifest, model, constraints, cases = load_package(args.manifest)
    result = dict(status='PASS', packageId=manifest['packageId'], counts=model.counts(), constraints=len(constraints['rules']), execution='OFFLINE_READ_ONLY')
    if args.command == 'self-test':
        result['cases'] = run_cases(model, constraints, cases)
    elif args.command == 'check-facts':
        require(args.facts is not None, '--facts is required')
        errors = validate_business(model, constraints, read(args.facts), args.complete)
        result.update(status='FAIL' if errors else 'PASS', violations=errors)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result['status'] == 'PASS' else 1


if __name__ == '__main__':
    raise SystemExit(main())
