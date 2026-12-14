#!/usr/bin/env bash
# gzip a contour-model run's gridded files (the page unpacks them) and mark meta.json
set -euo pipefail
find "$1" -type f \( -name '*.u8' -o -name '*.i16' \) -exec gzip -9 -n {} +
python3 -c "import json,sys; p=sys.argv[1]+'/meta.json'; m=json.load(open(p)); m['gz']=True; json.dump(m,open(p,'w'))" "$1"
