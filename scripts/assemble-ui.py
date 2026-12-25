#!/usr/bin/env python3
"""Build a single native LuCI asset from maintained source sections, without a bundler."""
import argparse,pathlib
root=pathlib.Path(__file__).resolve().parents[1]
src=root/'src/ui'
dest=root/'payload/www/luci-static/resources/view/nightfall-relay/overview.js'
parts=['00-context.js','10-wds-history.js','20-network-map.js','30-wifi-clients.js','40-resources.js','50-charts.js','60-dialogs.js','70-updates.js','80-controls.js','90-dashboard.js']
p=argparse.ArgumentParser(description=__doc__);p.add_argument('--check',action='store_true');args=p.parse_args()
assert sorted(x.name for x in src.glob('*.js'))==parts,'unexpected/missing source section'
data=b''.join((src/n).read_bytes() for n in parts)
if args.check:
 if not dest.is_file() or dest.read_bytes()!=data:raise SystemExit('UI bundle is stale. Edit src/ui and run python3 scripts/assemble-ui.py.')
else:
 dest.write_bytes(data)
print(f'UI: {len(parts)} source sections, {len(data)} bytes, one LuCI runtime request')
