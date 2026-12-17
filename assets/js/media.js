// Vehicle condition photos & videos: pick, preview, compress photos in the browser, upload to Firebase Storage,
// and record each file under reservations/{id}/media so staff can see exactly how the car looked at drop-off.
import { fb, storageApi } from "./firebase.js";
import { esc } from "./ui.js";

// backend "firestore": photos only, saved inside the database (works on the free plan, no Storage needed).
// backend "storage":   photos + video in Firebase Storage (needs the Blaze plan). Switch in config.js when ready.
const DEFAULTS = { backend: "firestore", required: true, minPhotos: 4, maxFiles: 12, maxVideoMB: 150, maxPhotoMB: 12 };
export const mediaRules = () => {
  const r = { ...DEFAULTS, ...(window.SITE?.vehicleMedia || {}) };
  r.video = r.backend === "storage";
  if (!r.video) r.maxFiles = Math.min(r.maxFiles, 8);
  return r;
};

const SHOTS = ["Front", "Back", "Driver Side", "Passenger Side", "Dashboard & Mileage", "Any Existing Damage"];

// Rule of the site: at least N photos, or one walk-around video.
export function meetsRequirement(items) {
  const r = mediaRules();
  if (!r.required) return true;
  const photos = items.filter((i) => i.kind === "photo").length;
  return photos >= r.minPhotos || (r.video && items.some((i) => i.kind === "video"));
}
export function requirementText() {
  const r = mediaRules();
  return r.video ? `Add at least ${r.minPhotos} photos (front, back and both sides), or one slow walk-around video.`
    : `Add at least ${r.minPhotos} photos (front, back and both sides).`;
}

// Shrinks big phone photos so they upload fast: max 1600 px on the long side, JPEG ~0.8.
async function compress(file, { maxBytes = 0 } = {}) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    let dim = maxBytes ? 1280 : 1600, q = maxBytes ? 0.72 : 0.8, blob;
    for (let i = 0; i < 6; i++) {
      const scale = Math.min(1, dim / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      blob = await new Promise((res) => c.toBlob(res, "image/jpeg", q));
      if (!maxBytes || (blob && blob.size <= maxBytes)) break;
      dim = Math.round(dim * 0.82); q = Math.max(0.5, q - 0.06);
    }
    if (maxBytes) return blob && blob.size <= maxBytes ? blob : null;
    return blob && blob.size < file.size ? blob : file;
  } catch (_) { return maxBytes ? null : file; }
}
const toDataURL = (blob) => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsDataURL(blob); });

// Renders the picker into `root` and returns { items(), clear() }.
export function mountPicker(root, { onChange } = {}) {
  const r = mediaRules();
  let items = []; // { id, kind, file, url, name }
  root.innerHTML = `
    <div class="media-guide">${SHOTS.map((s) => `<span class="shot">${s}</span>`).join("")}</div>
    <label class="drop" for="media-input">
      <span class="drop-ico">📸</span>
      <span><b>${r.video ? "Add Photos Or Video" : "Add Photos"}</b><br><span class="muted">Tap to take or choose files. ${esc(requirementText())}</span></span>
    </label>
    <input id="media-input" type="file" accept="${r.video ? "image/*,video/*" : "image/*"}" multiple hidden>
    <div class="media-grid" id="media-grid"></div>
    <div class="hint" id="media-note"></div>`;
  const input = root.querySelector("#media-input"), grid = root.querySelector("#media-grid"), note = root.querySelector("#media-note");

  function paint() {
    grid.innerHTML = items.map((i) => `<div class="thumb" data-id="${i.id}">
      ${i.kind === "video" ? `<video src="${i.url}" muted playsinline preload="metadata"></video><span class="tag">Video</span>` : `<img src="${i.url}" alt="">`}
      <button type="button" class="x" aria-label="Remove">×</button></div>`).join("");
    grid.querySelectorAll(".x").forEach((b) => b.onclick = () => {
      const id = b.closest(".thumb").dataset.id; const it = items.find((x) => x.id === id);
      URL.revokeObjectURL(it.url); items = items.filter((x) => x.id !== id); paint(); onChange && onChange(items);
    });
    const photos = items.filter((i) => i.kind === "photo").length, vids = items.length - photos;
    note.textContent = items.length ? `${photos} photo${photos === 1 ? "" : "s"}${vids ? ` · ${vids} video${vids === 1 ? "" : "s"}` : ""} added${meetsRequirement(items) ? " ✓" : ""}` : "";
  }

  input.addEventListener("change", () => {
    const problems = [];
    for (const f of input.files) {
      if (items.length >= r.maxFiles) { problems.push(`Up to ${r.maxFiles} files per booking.`); break; }
      const kind = f.type.startsWith("video/") ? "video" : f.type.startsWith("image/") ? "photo" : null;
      if (kind === "video" && !r.video) { problems.push("Video isn't switched on yet. Please add photos instead."); continue; }
      if (!kind) { problems.push(`${f.name} isn't a photo or video.`); continue; }
      if (kind === "video" && f.size > r.maxVideoMB * 1048576) { problems.push(`${f.name} is over ${r.maxVideoMB} MB. Try a shorter clip.`); continue; }
      if (kind === "photo" && f.size > r.maxPhotoMB * 1048576 * 4) { problems.push(`${f.name} is too large.`); continue; }
      items.push({ id: Math.random().toString(36).slice(2), kind, file: f, url: URL.createObjectURL(f), name: f.name });
    }
    input.value = ""; paint(); onChange && onChange(items);
    if (problems.length) note.textContent = problems.join(" ");
  });

  return {
    items: () => items,
    clear: () => { items.forEach((i) => URL.revokeObjectURL(i.url)); items = []; paint(); onChange && onChange(items); }
  };
}

// Uploads every item for one reservation. Returns { done, failed }. Reports progress 0..1 overall.
export async function uploadAll(user, reservationId, items, onProgress = () => {}) {
  if (!mediaRules().video) return uploadToFirestore(reservationId, items, onProgress);
  const { db, F } = await fb();
  const { storage, S } = await storageApi();
  const total = items.reduce((n, i) => n + i.file.size, 0) || 1;
  let sent = 0, done = 0, failed = 0;
  for (let n = 0; n < items.length; n++) {
    const it = items[n];
    try {
      const body = it.kind === "photo" ? await compress(it.file) : it.file;
      const ext = it.kind === "photo" ? "jpg" : ((it.file.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "mp4");
      const path = `vehicle-media/${user.uid}/${reservationId}/${Date.now()}-${n}.${ext}`;
      const ref = S.ref(storage, path);
      const task = S.uploadBytesResumable(ref, body, { contentType: it.kind === "photo" ? "image/jpeg" : (it.file.type || "video/mp4") });
      let last = 0;
      await new Promise((ok, no) => task.on("state_changed",
        (s) => { const d = s.bytesTransferred - last; last = s.bytesTransferred; sent += d * (it.file.size / (body.size || it.file.size)); onProgress(Math.min(1, sent / total)); },
        no, ok));
      const url = await S.getDownloadURL(ref);
      await F.addDoc(F.collection(db, "reservations", reservationId, "media"), {
        path, url, kind: it.kind, name: String(it.name).slice(0, 120), size: body.size, createdAt: F.serverTimestamp()
      });
      done++;
    } catch (e) { console.error("upload failed", e); failed++; }
  }
  onProgress(1);
  return { done, failed };
}

// Free-plan path: each photo is shrunk to ~450 KB and saved as a small document under the booking.
async function uploadToFirestore(reservationId, items, onProgress) {
  const { db, F } = await fb();
  let done = 0, failed = 0;
  for (let n = 0; n < items.length; n++) {
    const it = items[n];
    try {
      if (it.kind !== "photo") throw new Error("video-not-supported");
      const blob = await compress(it.file, { maxBytes: 450000 });
      if (!blob) throw new Error("compress-failed");
      await F.addDoc(F.collection(db, "reservations", reservationId, "media"), {
        data: await toDataURL(blob), kind: "photo", name: String(it.name).slice(0, 120), size: blob.size, createdAt: F.serverTimestamp()
      });
      done++;
    } catch (e) { console.error("photo save failed", e); failed++; }
    onProgress((n + 1) / items.length);
  }
  return { done, failed };
}
