"""Advisory checks for literal node paths in scripts attached to text scenes."""
import re
from pathlib import Path

def analyze(root):
    root = Path(root)
    issues = []
    for scene in sorted((root / "src").rglob("*.tscn")):
        resources = {}
        nodes = {}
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
            for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
                if line.lstrip().startswith("#"):
                    continue
                for ref in re.findall(r'\$"([^"]+)"|\$([\w/]+)|(?<![\w.])get_node\("([^"]+)"\)', line):
                    target = next(x for x in ref if x)
                    if target.startswith(("/", "%")) or ".." in target:
                        continue
                    full = target if node == "." else node + "/" + target
                    if full not in nodes:
                        issues.append(f"{scene.name}: {path.name}:{number}: unresolved node {target} (may be dynamic)")
    return issues
