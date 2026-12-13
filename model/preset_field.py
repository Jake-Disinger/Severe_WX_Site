"""Print one field of a preset event (empty if the event or field isn't there).

  python3 model/preset_field.py model/presets.json 2011042709 source
"""
import json, sys

try:
    ev = {f"{e['date']}{e.get('cycle', '09')}": e for e in json.load(open(sys.argv[1]))["events"]}
    print(ev.get(sys.argv[2], {}).get(sys.argv[3], ""))
except Exception:
    print("")
