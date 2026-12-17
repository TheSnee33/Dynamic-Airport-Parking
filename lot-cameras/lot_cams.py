#!/usr/bin/env python3
"""Camera-agnostic config for the Dynamic Airport Parking lot cameras.

Usage:
  export CAM_USER=admin CAM_PASS='your-password'
  python3 lot_cams.py cameras.yaml          # writes go2rtc.yaml, probes streams
"""
import os, sys, time, subprocess
from pathlib import Path
from urllib.parse import quote
import yaml

def build_url(cam, user, pw):
    if cam.get("vendor") == "custom" or "url" in cam:
        return cam["url"]                       # full URL from the camera or NVR
    v, ip, ch = cam["vendor"], cam["ip"], cam.get("channel", 1)
    main = cam.get("stream", "main") == "main"
    auth = f"{quote(user, safe='')}:{quote(pw, safe='')}@"
    if v == "reolink":
        return f"rtsp://{auth}{ip}:554/h264Preview_{ch:02d}_{'main' if main else 'sub'}"
    if v == "hikvision":
        return f"rtsp://{auth}{ip}:554/Streaming/Channels/{ch*100 + (1 if main else 2)}"
    if v == "dahua":            # Amcrest, Lorex and similar Dahua-based units
        return f"rtsp://{auth}{ip}:554/cam/realmonitor?channel={ch}&subtype={0 if main else 1}"
    raise SystemExit(f"{cam['name']}: unknown vendor '{v}', give a full url instead")

def write_go2rtc(streams, out=Path("go2rtc.yaml")):
    out.write_text(yaml.safe_dump({"streams": streams}, sort_keys=False))
    os.chmod(out, 0o600)                        # contains passwords; keep it private

def probe(url):
    r = subprocess.run(
        ["ffprobe", "-v", "error", "-rtsp_transport", "tcp",
         "-show_entries", "stream=codec_name,width,height", "-of", "csv=p=0", url],
        capture_output=True, text=True, timeout=25)
    return r.returncode == 0, r.stdout.strip()

def recording_hours(path):
    files = [p for p in Path(path).rglob("*") if p.is_file()]
    if not files:
        return 0.0
    return (time.time() - min(p.stat().st_mtime for p in files)) / 3600

def main():
    cfg = yaml.safe_load(Path(sys.argv[1] if len(sys.argv) > 1 else "cameras.yaml").read_text())
    user, pw = os.environ["CAM_USER"], os.environ["CAM_PASS"]

    streams = {c["name"]: [build_url(c, user, pw)] for c in cfg["cameras"]}
    write_go2rtc(streams)
    print(f"Wrote go2rtc.yaml with {len(streams)} camera(s).")

    for c in cfg["cameras"]:                    # print names only, never URLs
        ok, info = probe(streams[c["name"]][0])
        print(f"  {c['name']:<12} {'OK ' + info if ok else 'FAILED, check IP, channel, or password'}")

    if cfg.get("recorder") == "generic":
        hrs = recording_hours(cfg["recording_path"])
        target = cfg["retention_hours"]
        status = "OK" if hrs >= target else f"only {hrs:.1f} h so far, still filling"
        print(f"Retention: oldest footage {hrs:.1f} h of {target} h target ({status})")
    else:
        print("Retention: handled by the recorder. Confirm 72 h in its own app.")

if __name__ == "__main__":
    main()
