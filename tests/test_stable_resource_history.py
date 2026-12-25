#!/usr/bin/env python3
"""Exercise the actual RAM sampler/reader offline, with and without legacy rows."""
import json
import os
from pathlib import Path
import shlex
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
AWK = shlex.split(os.environ.get("TEST_AWK", "awk"))
A = ROOT / "payload/usr/share/nightfall-relay/history.awk"
E = 1800000000

with tempfile.TemporaryDirectory() as td:
    d = Path(td)
    (d / "bin").mkdir()
    (d / "proc").mkdir()
    (d / "bin/iw").write_text("#!/bin/sh\nexit 1\n")
    (d / "bin/iw").chmod(0o755)
    (d / "bin/uci").write_text("#!/bin/sh\nexit 1\n")
    (d / "bin/uci").chmod(0o755)
    env = {**os.environ, "PATH": str(d / "bin") + ":" + os.environ["PATH"], "LC_ALL": "C"}
    raw, old = d / "raw", d / "history"

    def run(mode, **opts):
        args = AWK + ["-v", "mode=" + mode]
        for k, v in opts.items():
            args += ["-v", f"{k}={v}"]
        return subprocess.run(args + ["-f", str(A), "/dev/null"], env=env, text=True, capture_output=True)

    def put_cpu(values):
        (d / "proc/stat").write_text("cpu " + values + "\ncpu0 123 456 789 1\n")

    def put_thermal(zone, kind, value):
        p = d / "sys/class/thermal" / f"thermal_zone{zone}"
        p.mkdir(parents=True, exist_ok=True)
        (p / "type").write_text(kind + "\n")
        (p / "temp").write_text(str(value) + "\n")

    def sample(t, legacy=False):
        opts = {"resource": 0} if legacy else {}
        # The previous release's unchanged sampler argv must collect resources too.
        result = run("sample", epoch=E+t, mono=t, sysroot=d, **opts)
        assert not result.returncode, result.stderr
        row = result.stdout.strip().split("|")
        assert len(row) == (19 if legacy else 23), row
        # The WDS link and its survey are unavailable for every fixture.
        assert row[4] == "unknown", row
        return row

    def append(row, first=0, expected_rc=0):
        raw.write_text("|".join(row) + "\n")
        result = run("merge", raw=raw, old=old if old.exists() else "", first=first)
        assert result.returncode == expected_rc, (result.stderr, result.stdout)
        if expected_rc == 0:
            old.write_text(result.stdout)
        return result

    def read(t):
        result = run("read", epoch=E+t, mono=t, old=old)
        assert not result.returncode, result.stderr
        return json.loads(result.stdout)

    def events(t):
        return [(x["type"], x["from"], x["to"]) for x in read(t)["events"]]

    put_cpu("100 10 20 800 2 3 4 5 50 0")  # Exclude guest fields.
    put_thermal(0, "wifi-thermal", 98000)
    put_thermal(1, "cpu-thermal", 78000)
    append(sample(100, legacy=True))
    append(sample(130), first=1)
    j = read(130)
    assert j["samples"][0]["cpuPct"] is None and j["samples"][0]["tempC"] is None
    assert j["samples"][1]["cpuPct"] is None and j["samples"][1]["tempC"] == 78
    assert j["samples"][1]["sensor"] == "1:cpu-thermal"
    assert j["samples"][1]["resourceGap"] and j["samples"][1]["tempGap"]
    assert len(old.read_text().splitlines()[0].split("|")) == 19
    assert len(old.read_text().splitlines()[1].split("|")) == 23

    put_cpu("130 10 20 820 2 3 4 5 70 0")
    put_thermal(1, "cpu-thermal", 85000)
    append(sample(160))
    j = read(160)
    assert j["samples"][-1]["cpuPct"] == 60
    assert j["samples"][-1]["gap"] and not j["samples"][-1]["resourceGap"]
    assert not j["samples"][-1]["tempGap"]
    assert events(160) == [("thermal_hot", 78, 85)]
    assert j["events"][0]["mac"] is None

    for t, temp in [(190, 84000), (220, 85000), (250, 81000), (280, 80000)]:
        put_cpu(f"{130+t} 10 20 {820+t} 2 3 4 5")
        put_thermal(1, "cpu-thermal", temp)
        append(sample(t))
    assert events(280) == [("thermal_hot", 78, 85), ("thermal_recovered", 81, 80)]

    # Missing and mislabeled sensors never manufacture a temperature.
    put_thermal(1, "ambient", 99000)
    put_cpu("garbage 0 0 1")
    append(sample(310))
    j = read(310)["samples"][-1]
    assert j["cpuPct"] is None and j["tempC"] is None and j["sensor"] is None and j["tempGap"]
    put_thermal(1, "cpu-thermal", 89000)
    put_cpu("100 0 0 200")
    append(sample(340))
    assert len(events(340)) == 2  # Unknown interval: no fake crossing.
    assert read(340)["samples"][-1]["cpuPct"] is None
    # Counter reset, impossible deltas, and missed intervals never produce a spike.
    put_cpu("90 0 0 150")
    put_thermal(1, "cpu-thermal", 80000)
    append(sample(370))
    assert read(370)["samples"][-1]["cpuPct"] is None
    assert events(370)[-1] == ("thermal_recovered", 89, 80)
    put_cpu("80 0 0 250")
    append(sample(400))
    assert read(400)["samples"][-1]["cpuPct"] is None
    put_cpu("200 0 0 500")
    put_thermal(1, "cpu-thermal", 90000)
    append(sample(520))
    assert read(520)["samples"][-1]["cpuPct"] is None
    assert read(520)["samples"][-1]["resourceGap"]
    assert len(events(520)) == 3
    # A different valid thermal zone is a new series, not a recovery.
    put_thermal(1, "ambient", 90000)
    put_thermal(2, "soc-thermal", 70000)
    put_cpu("210 0 0 510")
    append(sample(550))
    j = read(550)["samples"][-1]
    assert j["tempC"] == 70 and j["sensor"] == "2:soc-thermal" and j["tempGap"]
    assert len(events(550)) == 3
    # Appended fields cannot be used to inject JSON or invalid counters.
    valid = sample(580)
    for k, bad in [(19, "-1"), (20, "99999999999999999"), (21, "999"), (22, '1:"fake"')]:
        tampered = valid.copy()
        tampered[k] = bad
        append(tampered, expected_rc=2)
    old.unlink()

    # Real mixed-format hour pruning and byte cap. No writes in read mode.
    for i in range(125):
        t = 600+i*30
        row = sample(t, legacy=(i % 2 == 0))
        append(row)
    data = read(600+124*30)
    assert len(data["samples"]) == 121
    assert data["samples"][-1]["epoch"] - data["samples"][0]["epoch"] == 3600
    assert old.stat().st_size <= 786432
    b = old.read_bytes()
    ts = old.stat().st_mtime_ns
    assert read(600+124*30) == data
    assert old.read_bytes() == b and old.stat().st_mtime_ns == ts
    print("PASS: mixed legacy/resource buckets, WDS-independent CPU/SoC readings, counter validation, hysteresis, sensor/gap boundaries, strict JSON and 1h RAM bounds")
