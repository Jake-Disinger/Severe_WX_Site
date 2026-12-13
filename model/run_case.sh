#!/usr/bin/env bash
# Run the contour model on a past RAP cycle, score it, and save it on the "cases" branch (called by case.yml)
#   bash model/run_case.sh 2024052009 4-27 "May 20 2024 Plains outbreak"
#   (presets.yml also sets CASE_PRESET=1 and CASE_NOTE for the Notable events list)
#   Events before the RAP archive (May 2012) use older analyses: set CASE_SOURCE=ruc (2005-Apr 2012) or narr (1979 on),
#   or put "source" in the event's presets.json entry; with neither, the date decides.
set -euo pipefail
CYCLE="$1"; HOURS="${2:-4-27}"; LABEL="${3:-}"
ID="$CYCLE"
export PRESETS="$(pwd)/model/presets.json"

# Already saved (another run got to it first)? Then there's nothing to do.
if [ -z "${CASE_FORCE:-}" ] && git ls-remote --exit-code --heads origin cases >/dev/null 2>&1; then
  git fetch -q --depth 1 origin cases
  if git cat-file -e "FETCH_HEAD:$ID/meta.json" 2>/dev/null; then echo "case $ID is already saved; skipping"; exit 0; fi
fi

SOURCE="${CASE_SOURCE:-$(python3 model/preset_field.py "$PRESETS" "$ID" source)}"
if [ -z "$SOURCE" ] && [ "${ID:0:8}" -lt 20120509 ]; then
  if [ "${ID:0:8}" -ge 20050101 ]; then SOURCE=ruc; else SOURCE=narr; fi
fi
if [ -n "$SOURCE" ]; then
  python model/hist_fetch.py --work work --day "${ID:0:8}" --source "$SOURCE" --fhours "$HOURS"
else
  python model/rap_fetch.py --config model/config.json --work work --mode case --cycle "$CYCLE" --fhours "$HOURS"
fi
python model/build_profiles.py --config model/config.json --work work --mode case
node model/run_model.mjs --config model/config.json --work work --mode case --out "_case/$ID"
python model/verify.py --case "_case/$ID" || echo "scoring skipped"
# Compress the gridded fields (the page unpacks them) so many cases fit under GitHub Pages' 1 GB limit
find "_case/$ID" -type f \( -name '*.u8' -o -name '*.i16' \) -exec gzip -9 -n {} +
python3 -c "import json,sys; p=sys.argv[1]; m=json.load(open(p)); m['gz']=True; json.dump(m,open(p,'w'))" "_case/$ID/meta.json"

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
# Save on the "cases" branch. If another run pushed in the meantime, start again from its latest commit (up to 6 tries).
for try in 1 2 3 4 5 6; do
  rm -rf _cases_wt; git worktree prune
  if git ls-remote --exit-code --heads origin cases >/dev/null 2>&1; then
    git fetch -q origin cases
    git worktree add -q _cases_wt FETCH_HEAD
    (cd _cases_wt && git checkout -q -B cases)
  else
    git worktree add -q --detach _cases_wt
    (cd _cases_wt && git checkout -q --orphan cases && git rm -rqf . && rm -rf ./*)
  fi
  (cd _cases_wt && rm -rf "$ID" && cp -r "../_case/$ID" "$ID" \
     && python3 ../model/case_index.py "$ID" "$LABEL" "$HOURS" \
     && git add -A && { git commit -qm "Past case $ID ${LABEL}" || true; })
  if (cd _cases_wt && git push -q origin cases); then echo "saved case $ID"; exit 0; fi
  echo "push rejected (another run saved a case first); retrying"
  sleep $((try * 5))
done
echo "could not save case $ID" >&2
exit 1
