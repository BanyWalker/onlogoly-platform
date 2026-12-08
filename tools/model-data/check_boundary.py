"""Guard the platform/data boundary using a declarative policy; never modifies workspaces."""
import argparse
import hashlib
import json
from pathlib import Path


def check(root, policy):
    violations = []
    def location(relative):
        path = (root / relative).resolve()
        if not path.is_relative_to(root):
            raise ValueError('Policy path leaves the repository')
        return path
    for relative in policy['dataRoots']:
        for path in location(relative).rglob('*'):
            if path.is_file() and path.suffix not in policy['allowedDataExtensions'] and path.name not in policy['allowedDataFilenames']:
                violations.append(dict(path=path.relative_to(root).as_posix(), reason='Executable or unsupported file inside model data'))
    for relative in policy['retiredToolRoots']:
        for path in location(relative).rglob('*'):
            if path.is_file() and path.suffix in policy['sourceExtensions']:
                violations.append(dict(path=path.relative_to(root).as_posix(), reason='Retired model-specific code remains'))
    model = json.loads(location(policy['modelFile']).read_bytes())
    identifiers = {value['id'] for group in ['objects','relations'] for value in model[group]}
    identifiers.update(a['id'] for o in model['objects'] for a in o['attributes'])
    scanned = 0
    for relative in policy['runtimeSourceRoots'] + policy['genericToolRoots']:
        for path in location(relative).rglob('*'):
            if path.is_file() and path.suffix in policy['sourceExtensions']:
                scanned += 1
                text = path.read_text(encoding='utf-8')
                matches = sorted(identifier for identifier in identifiers if identifier in text)
                if matches:
                    violations.append(dict(path=path.relative_to(root).as_posix(), reason='Concrete model ID hardcoded in platform/tool code', identifiers=matches))
    pointer = location(policy['workspacePointer'])
    state = dict(pointer=json.loads(pointer.read_bytes()), sha256=hashlib.sha256(pointer.read_bytes()).hexdigest()) if pointer.exists() else None
    return dict(status='FAIL' if violations else 'PASS', sourceFilesChecked=scanned, dataRoots=policy['dataRoots'],
        concreteIdentifiersChecked=len(identifiers), violations=violations, workspace=state, execution='READ_ONLY')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--policy', type=Path, default=Path(__file__).with_name('boundary-policy.json'))
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    result = check(args.root.resolve(), json.loads(args.policy.read_bytes()))
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    print(json.dumps(result, ensure_ascii=False))
    raise SystemExit(0 if result['status'] == 'PASS' else 1)
