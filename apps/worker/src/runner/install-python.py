"""Install wheel dependencies without importing or building the submitted project."""
import pathlib
import re
import subprocess
import sys
import tomllib

requirements = pathlib.Path("requirements.txt")
if requirements.exists():
    dependencies = [line.split(" #", 1)[0].strip() for line in requirements.read_text().splitlines()]
    dependencies = [line for line in dependencies if line and not line.startswith("#")]
else:
    with open("pyproject.toml", "rb") as source:
        dependencies = tomllib.load(source).get("project", {}).get("dependencies", [])
named_requirement = re.compile(r"^\s*([A-Za-z0-9](?:[A-Za-z0-9_.-]*[A-Za-z0-9])?)(?=\s*(?:\[|[<>=!~;@]|$))")
wheel_url = re.compile(r"[A-Za-z][A-Za-z0-9+.-]*://[^?#]*/([A-Za-z0-9_.]+)-[^/?#]+\.whl(?:[?#].*)?", re.IGNORECASE)
kept = []
for dependency in dependencies:
    match = (named_requirement.match(dependency) or wheel_url.fullmatch(dependency)) if isinstance(dependency, str) else None
    name = re.sub(r"[-_.]+", "-", match[1]).lower() if match else ""
    if name == "pytest" or name.startswith("pytest-"):
        print("Ignoring project pytest requirement:", name)
    else:
        kept.append(dependency)
dependencies = kept
for dependency in dependencies:
    # Local paths, URLs and pip directives can bypass the wheel-only restriction.
    if not isinstance(dependency, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*(?:\[[A-Za-z0-9_,.-]+\])?(?:\s*[<>=!~][A-Za-z0-9.*+<>=!~, -]+)?(?:\s*;[^\n\r]+)?", dependency):
        raise ValueError("Only named binary dependencies are supported")
pathlib.Path("/work/.br-deps").mkdir(exist_ok=True)
if dependencies:
    subprocess.run([sys.executable, "-I", "-m", "pip", "--isolated", "install", "--only-binary=:all:", "--target", "/work/.br-deps", *dependencies], check=True)
