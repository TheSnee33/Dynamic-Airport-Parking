# Lot cameras (camera-agnostic)

Config-driven tooling for the lot cameras. Footage is recorded locally on the
shop's recorder (no subscription). This tooling only builds the live-view config
and checks streams.

## Files
- `cameras.yaml`: the only file you edit for a new camera or recorder.
- `lot_cams.py`: writes `go2rtc.yaml` and probes each stream with ffprobe.

## Run
1. `pip install pyyaml` and install ffmpeg (provides ffprobe).
2. `export CAM_USER=... CAM_PASS=...` (never put passwords in the YAML).
3. `python3 lot_cams.py cameras.yaml`
4. `go2rtc -c go2rtc.yaml` on the shop box. Live view serves on port 1984.
   Do not expose port 1984 to the internet. Reach it only through a
   Cloudflare Tunnel with Access.

## Adding a camera
Use a vendor template (`reolink`, `hikvision`, `dahua`) with `ip` and `channel`,
or use `vendor: custom` with a full `url`. Unknown vendors fail with a clear message.

## Sizing (72 h, continuous)
- 1080p at about 4 Mbps: about 130 GB per camera.
- 4K at about 8 Mbps: about 260 GB per camera.
- A 1 TB drive (about 930 GB formatted) holds about 7 cameras at 1080p or 3 at 4K.
