"""Acceptance only. Validate the installed files before loading the public SDK."""
from pathlib import Path
from importlib import metadata, util
import sys
import json
import hashlib
import tarfile
import zipfile


def require(ok, code):
    if not ok:
        raise ValueError(code)


def npm_files(archive, root):
    expected = set()
    with tarfile.open(archive, 'r:gz') as pkg:
        for item in pkg:
            if item.isdir():
                continue
            p = Path(item.name)
            require(item.isfile() and p.parts[0] == 'package' and '..' not in p.parts, 'TAR')
            path = root / p.relative_to('package')
            require(path not in expected and path.resolve() == path, 'TAR_PATH')
            expected.add(path)
            require(path.read_bytes() == pkg.extractfile(item).read(), 'TS_BYTES')
    require(expected == {p for p in root.rglob('*') if p.is_file()}, 'TS_FILES')


def load(wheel):
    digest = hashlib.sha256(wheel.read_bytes()).hexdigest()
    require(digest == '18bcb111ba0c0dff86e7cf597ffbeb331c6505f4cd90e9c53e02a66cba0cf8e5', 'WHEEL')
    dist = metadata.distribution('domain-harness')
    require(dist.version == '0.1.0', 'PY_VERSION')
    require(json.loads(dist.read_text('direct_url.json'))['archive_info']['hashes']['sha256'] == digest, 'ORIGIN')
    root = Path(dist.locate_file('')).resolve()
    require(root.is_relative_to(Path(sys.prefix).resolve()), 'VENV')
    directory = root / 'domain_harness'
    require(Path(util.find_spec('domain_harness').origin).resolve() == directory / '__init__.py', 'SHADOW')
    with zipfile.ZipFile(wheel) as pkg:
        files = {root / name for name in pkg.namelist() if name.startswith('domain_harness/') and not name.endswith('/')}
        require(files == {p for p in directory.rglob('*') if p.is_file() and '__pycache__' not in p.parts}, 'PY_FILES')
        for path in files:
            require(path.resolve() == path and path.read_bytes() == pkg.read(path.relative_to(root).as_posix()), 'PY_BYTES')
    import domain_harness as sdk
    require(sdk.__version__ == '0.1.0' and len(sdk.__all__) == 206 and all(hasattr(sdk,k) for k in sdk.__all__), 'PUBLIC_API')
    return sdk.BoundedQueryElement()


def select(instance, source, predicate, limits):
    require(type(source) is list and len(source)<=5 and all(type(n) is int and abs(n)<2**53 for n in source), 'SOURCE')
    require(set(limits)=={'maxReturned','maxVisited'} and all(type(n) is int and 0<=n<=6 for n in limits.values()), 'LIMITS')
    predicates={'all':lambda n: True,'even':lambda n: n%2==0}
    require(predicate in predicates, 'PREDICATE')
    return instance.select(source.copy(), predicates[predicate], limits.copy())


def reject(fn, code):
    try:
        fn()
    except (TypeError, ValueError) as exc:
        require(str(exc)==code, 'ERROR_CODE')
    else:
        raise RuntimeError('NEGATIVE_ACCEPTED')


if __name__ == '__main__':
    wheel, archive, root = map(Path, sys.argv[1:])
    npm_files(archive,root)
    instance=load(wheel)
    results=[]
    for row in json.loads(Path(__file__).with_name('query-vectors.json').read_bytes()):
        expected=row.pop('expected')
        actual=select(instance, **row)
        require(json.dumps(expected,sort_keys=True)==json.dumps(actual,sort_keys=True),'RESULT')
        results.append(actual)
    limits={'maxReturned':1,'maxVisited':1}
    for name in limits:
        reject(lambda: instance.select([1],lambda _:True,{**limits,name:-1}), 'DH_STD_QUERY_INVALID_INPUT')
        reject(lambda: select(instance,[1],'all',{**limits,name:True}), 'LIMITS')
    reject(lambda: instance.select([1],lambda _:1,limits), 'DH_STD_QUERY_INVALID_PREDICATE_RESULT')
    reject(lambda: select(instance,[True],'all',limits),'SOURCE')
    reject(lambda: select(instance,[1],'other',limits),'PREDICATE')
    print(json.dumps(dict(results=results,negative=7,optimized=sys.flags.optimize,python=sys.version.split()[0])))
