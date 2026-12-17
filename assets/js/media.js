// Vehicle condition photos & videos: pick, preview, compress photos in the browser, upload to Firebase Storage,
// and record each file under reservations/{id}/media so staff can see exactly how the car looked at drop-off.
import { fb, storageApi } from "./firebase.js";
import { esc } from "./ui.js";

const DEFAULTS = { required: true, minPhotos: 4, maxFiles: 12, maxVideoMB: 150, maxPhotoMB: 12 };
export const mediaRules = () => ({ ...DEFAULTS, ...(window.SITE?.vehicleMedia || {}) });

const SHOTS = ["Front", "Back", "Driver Side", "Passenger Side", "Dashboard & Mileage", "Any Existing Damage"];

// Rule of the site: at least N photos, or one walk-around video.
export function meetsRequirement(items) {
  const r = mediaRules();
  if (!r.required) return true;
  const photos = items.filter((i) => i.kind === "photo").length;
  return photos >= r.minPhotos || items.some((i) => i.kind === "video");
}
export function requirementText() {
  const r = mediaRules();
  return `Add at least ${r.minPhotos} photos (front, back and both sides), or one slow walk-around video.`;
}

// Shrinks big phone photos so they upload fast: max 1600 px on the long side, JPEG ~0.8.
async function compress(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.8));
    return blob && blob.size < file.size ? blob : file;
  } catch (_) { return file; }
}

// Renders the picker into `root` and returns { items(), clear() }.
export function mountPicker(root, { onChange } = {}) {
  const r = mediaRules();
  let items = []; // { id, kind, file, url, name }
  root.innerHTML = `
    <div class="media-guide">${SHOTS.map((s) => `<span class="shot">${s}</span>`).join("")}</div>
    <label class="drop" for="media-input">
      <span class="drop-ico">📸</span>
      <span><b>Add Photos Or Video</b><br><span class="muted">Tap to take or choose files. ${esc(requirementText())}</span></span>
    </label>
    <input id="media-input" type="file" accept="image/*,video/*" multiple hidden>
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
