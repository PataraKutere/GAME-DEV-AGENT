"""Advisory checks for literal node paths in scripts attached to text scenes."""
import re
from pathlib import Path

def analyze(root):
    root = Path(root)
    issues = []
    for scene in sorted(root.rglob("*.tscn")):
        if any(part.startswith(".") for part in scene.relative_to(root).parts):
            continue
        resources = {}
        nodes = {}
        types = {}
        current = None
        for line in scene.read_text(encoding="utf-8").splitlines():
            if line.startswith("[ext_resource "):
                attrs = dict(re.findall(r'(\w+)="([^"]*)"', line))
                if attrs.get("type") == "Script":
                    resources[attrs.get("id")] = attrs.get("path", "")
            elif line.startswith("[node "):
                attrs = dict(re.findall(r'(\w+)="([^"]*)"', line))
                parent = attrs.get("parent")
                current = "." if parent is None else (attrs["name"] if parent == "." else parent + "/" + attrs["name"])
                nodes[current] = None
                types[current] = attrs.get('type', '')
            elif line.startswith("["):
                current = None
            elif current is not None:
                match = re.match(r'script\s*=\s*ExtResource\("([^"]+)"\)', line)
                if match:
                    nodes[current] = resources.get(match[1])
        for node, script in nodes.items():
            if not script or not script.startswith("res://"):
                continue
            path = root / script[6:]
            if not path.is_file() or not path.resolve().is_relative_to(root.resolve()):
                continue
            source = path.read_text(encoding='utf-8')
            dynamic_names = set(re.findall(r'\.name\s*=\s*["\']([^"\']+)["\']', source))
            for number, line in enumerate(source.splitlines(), 1):
                if line.lstrip().startswith("#"):
                    continue
                for ref in re.findall(r'\$"([^"]+)"|\$([\w/]+)|(?<![\w.])get_node\("([^"]+)"\)', line):
                    target = next(x for x in ref if x)
                    if target.startswith(("/", "%")) or ".." in target:
                        continue
                    full = target if node == "." else node + "/" + target
                    if full not in nodes and target in dynamic_names:
                        issues.append(f'{scene.name}: {path.name}:{number}: dynamic node {target}; verify add_child order at runtime')
                    elif full in types and types[full] and re.search(r'\.instantiate\s*\(', line):
                        issues.append(f'{scene.name}: {path.name}:{number}: {target} is a {types[full]} node, not a PackedScene')
                    elif full not in nodes:
                        issues.append(f"{scene.name}: {path.name}:{number}: unresolved node {target} (may be dynamic)")
    return issues
