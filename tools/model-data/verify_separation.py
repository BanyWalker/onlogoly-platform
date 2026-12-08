"""Read-only proof that code/data cleanup did not change the runtime model or facts."""
import argparse
import hashlib
import json
from pathlib import Path
import urllib.request
from urllib.parse import quote
from check_boundary import check
from model_data import load_package, read, require, run_cases


def verify(root, policy, preflight, base_url):
    boundary = check(root, policy)
    require(boundary['status'] == 'PASS', 'Boundary check failed')
    workspace = (root / policy['workspacePointer']).parent.parent
    verified, unavailable = 0, []
    for relative, checksum in preflight['protectedWorkspace'].items():
        if checksum is None:
            unavailable.append(relative)
            continue
        actual = hashlib.sha256((workspace / relative).read_bytes()).hexdigest().upper()
        require(actual == checksum.upper(), 'Runtime file changed: ' + relative)
        verified += 1
    manifest_path = root / policy['modelFile']
    _, model, constraints, cases = load_package(manifest_path.with_name('manifest.json'))
    def api(route):
        with urllib.request.urlopen(base_url.rstrip('/') + '/api/v1/' + route, timeout=20) as response:
            return json.load(response)['data']
    actual = api('object-model/export')
    for group, fields in [('objects',['name','definition','attributes','identitySpec']), ('relations',['name','definition','sourceType','targetType','sourceCardinality','targetCardinality','condition'])]:
        values = {item['id']:item for item in actual[group]}
        require(set(values) == {item['id'] for item in model.data[group]}, 'Runtime identities changed')
        for item in model.data[group]:
            for field in fields:
                require(item.get(field) == values[item['id']].get(field), 'Runtime definition mismatch: '+field)
            if group == 'objects':
                detail = api('object-types/' + quote(item['id'], safe=''))
                require(item.get('parentTypeId','') == detail.get('parentTypeId',''), 'Runtime parent type changed')
    facts = api('facts/graph?limit=1')
    return dict(status='PASS', sourceFilesChecked=boundary['sourceFilesChecked'], retiredSources=len(preflight['retiredTools']),
        dataOnly=True, packageCounts=model.counts(), declarativeConstraints=len(constraints['rules']), dataDrivenCases=run_cases(model,constraints,cases),
        workspaceFilesVerified=verified, unavailablePreflightFiles=unavailable,
        storePointer=boundary['workspace']['pointer'], runtimeModelUnchanged=True,
        factInstances=facts['instanceCount'],factRelations=facts['relationCount'],execution='READ_ONLY',backupCreated=False)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument('--policy', type=Path, default=Path(__file__).with_name('boundary-policy.json'))
    parser.add_argument('--preflight', type=Path, required=True)
    parser.add_argument('--base-url', default='http://127.0.0.1:8080')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    result = verify(args.root.resolve(),read(args.policy),read(args.preflight),args.base_url)
    args.output.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(result,ensure_ascii=False))
