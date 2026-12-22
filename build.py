#!/usr/bin/env python3
"""Synchronize release metadata and the Go factory; preserve adapted factories."""
import argparse
import hashlib
import json
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent
def read(name):
    return (ROOT / name).read_bytes().decode("utf-8")
def version(s):
    m = re.search(r"^// @version\s+(\S+)\s*$", s.split("// ==/UserScript==")[0], re.M)
    if not m:
        raise ValueError("Missing metadata version")
    return m.group(1)
def metrics(s):
    b = s.encode("utf-8")
    h = 2166136261
    for x in b:
        h = ((h ^ x) * 16777619) & 0xffffffff
    return dict(sha=hashlib.sha256(b).hexdigest(), bytes=len(b),
                fnv=f"{h:08x}", gitsha=hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest(),
                lines=len(s.splitlines()))
def build():
    manifest = json.loads(read("release_manifest.json"))
    sources = {k: read(v["name"]+".user.js") for k,v in manifest.items()}
    bundle = sources["tools"]
    match = re.search(r"const VERSION='([^']+)', MANIFEST=(\[.*?\]);\nconst factories=", bundle)
    if not match or match[1] != version(bundle):
        raise ValueError("Bundle version mismatch")
    internal = json.loads(match[2])
    for entry in internal:
        k = entry["id"]
        if k not in sources or k == "tools":
            continue
        s = sources[k]
        v = version(s)
        if k in ("auto","status") and (entry["sha256"] != metrics(s)["sha"] or entry["version"] != v):
            raise ValueError("Adapted factory requires explicit synchronization: "+k)
        entry["version"] = v
        if k == "bookmarks":
            entry["updatedVersion"] = v
            continue
        entry.update(sha256=metrics(s)["sha"], bytes=metrics(s)["bytes"], updatedVersion=v)
    bundle = bundle[:match.start(2)]+json.dumps(internal,ensure_ascii=False,separators=(",",":"))+bundle[match.end(2):]
    start = bundle.index('"go": function(api){')
    start = bundle.index("\n(() =>",start)+1
    end = bundle.index("\n\n},",start)
    body = sources["go"].split("// ==/UserScript==",1)[1].strip()
    bundle = bundle[:start]+body+bundle[end:]
    sources["tools"] = bundle
    for k,s in sources.items():
        manifest[k].update(new=version(s),**metrics(s))
    return {"chatgpt_tools.user.js":bundle,"release_manifest.json":json.dumps(manifest,ensure_ascii=False,indent=2)+"\n"}
def main():
    p=argparse.ArgumentParser()
    p.add_argument("--check",action="store_true")
    a=p.parse_args()
    outputs=build()
    for name,s in outputs.items():
        if a.check:
            if read(name)!=s:
                raise SystemExit("Out of date: "+name)
        else:
            (ROOT/name).write_bytes(s.encode("utf-8"))
    for path in sorted(ROOT.glob("*.user.js")):
        subprocess.run(["node","--check",str(path)],check=True)
if __name__=="__main__":
    main()
