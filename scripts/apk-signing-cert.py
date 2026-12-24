#!/usr/bin/env python3
"""Extract one verified APK signer identity from supported apksigner output formats."""
import re
import sys
from pathlib import Path

def single_fingerprint(text):
    counts=re.findall(r'^Number of signers:\s*(\d+)\s*$',text,re.M)
    if counts != ['1']:
        raise ValueError('Expected exactly one signing identity')
    # SDK build-tools 36.x uses Signer #1; 37.x reports V3.0 Signer.
    certs=set(x.lower() for x in re.findall(r'^(?:Signer #\d+|V\d+(?:\.\d+)? Signer(?: #\d+)?):? certificate SHA-256 digest: ([0-9a-fA-F]{64})\s*$',text,re.M))
    if len(certs)!=1:
        raise ValueError('Expected exactly one distinct signing certificate')
    return certs.pop()

if __name__=='__main__':
    try:print(single_fingerprint(Path(sys.argv[1]).read_text()))
    except (ValueError,OSError) as ex:raise SystemExit(str(ex))
