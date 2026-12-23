"""Explicit remote operations; never execute game code with credentials."""
import re
import subprocess
from .orchestrator import git

def repository_url(repository):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9][A-Za-z0-9_.-]*", repository):
        raise ValueError("Expected GitHub owner/repository")
    return "https://github.com/" + repository + ".git"

def clone(repository, branch, root):
    url = repository_url(repository)
    if root.exists():
        raise ValueError("Clone destination already exists")
    subprocess.run(["git","check-ref-format","--branch",branch],check=True,capture_output=True)
    if branch.startswith("-"):
        raise ValueError("Invalid branch")
    subprocess.run(["git","-c","core.hooksPath=/dev/null","-c","protocol.file.allow=never","clone","--single-branch","--branch",branch,"--",url,str(root)],check=True,timeout=180)
    git(root,"config","core.hooksPath","/dev/null")
    git(root,"config","user.name","Game Dev Agent")
    git(root,"config","user.email","agent@localhost")

def publish(root, repository, branch, verified_commit):
    if not re.fullmatch(r"agent/[A-Za-z0-9][A-Za-z0-9_-]{0,79}",branch):
        raise ValueError("Publishing requires a dedicated agent branch")
    if git(root,"status","--porcelain").strip():
        raise ValueError("Dirty workspace")
    if git(root,"rev-parse","HEAD").strip()!=verified_commit:
        raise ValueError("Verified commit does not match HEAD")
    if git(root,"remote","get-url","origin").strip()!=repository_url(repository):
        raise ValueError("Remote mismatch")
    git(root,"-c","core.hooksPath=/dev/null","push","--no-verify","origin","HEAD:refs/heads/"+branch)
