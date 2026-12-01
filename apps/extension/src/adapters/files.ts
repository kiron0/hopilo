import type { CapturedFile } from "../protocol";
import { readCapped } from "../readCapped";

export interface FileRef {
  name: string;

  url?: string;
  mediaType?: string;
}

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 32 * 1024 * 1024;

const FILE_LINK = /\/(files?|download|attachments?|uploads?)\/|\.(pdf|png|jpe?g|gif|webp|csv|txt|md|json|docx?|xlsx?|pptx?|zip)(\?|$)/i;
const GENERATED = "generated-image, single-image, [class*='generated-image' i], [data-testid*='generated' i]";
const CHIP ="[data-testid*='file' i], [data-testid*='attachment' i], [class*='attachment' i], [class*='file-preview' i], [class*='file-thumbnail' i]";

function baseName(url: string): string {
  try {
    const u = new URL(url, location.href);
    const last = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() ?? "");
    return last.includes(".") ? last : "";
  } catch {
    return "";
  }
}

function chipName(el: Element): string {
  const label = el.getAttribute("title") || el.getAttribute("aria-label") || el.textContent || "";
  return label.replace(/\s+/g, " ").trim().split(" · ")[0].slice(0, 120);
}

export function findFiles(message: Element): FileRef[] {
  const out: FileRef[] = [];
  const seen = new Set<string>();
  const add = (ref: FileRef) => {
    const key = ref.url ?? `name:${ref.name}`;
    if (!ref.name || seen.has(key)) return;
    seen.add(key);
    out.push(ref);
  };

  for (const img of Array.from(message.querySelectorAll("img"))) {
    if (img.closest("svg, nav, header")) continue;
    const alt = (img.getAttribute("alt") ?? "").toLowerCase();
    if (/avatar|icon|logo|favicon|profile/.test(alt)) continue;
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (w && h && (w < 48 || h < 48)) continue;
    if (img.closest("button, [role='button']") && !img.closest(GENERATED) && !(w >= 48 && h >= 48)) continue;
    const src = img.currentSrc || img.src;
    if (!src || src.startsWith("data:image/svg")) continue;
    add({ name: img.getAttribute("alt")?.trim() || baseName(src) || `image-${out.length + 1}`, url: src });
  }

  for (const a of Array.from(message.querySelectorAll<HTMLAnchorElement>("a[href]"))) {
    const href = a.href;
    if (!href || href.startsWith("javascript:")) continue;
    if (a.hasAttribute("download") || FILE_LINK.test(href)) {
      add({ name: a.getAttribute("download") || chipName(a) || baseName(href) || "file", url: href });
    }
  }

  for (const chip of Array.from(message.querySelectorAll(CHIP))) {
    if (chip.querySelector("img, a[href]")) continue;
    const name = chipName(chip);
    if (name) add({ name });
  }
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function readBytes(url: string, limit: number): Promise<{ data: string; mediaType: string } | null> {
  let local: boolean;
  try {
    local = url.startsWith("blob:") || url.startsWith("data:") || new URL(url, location.href).origin === location.origin;
  } catch {
    return null;
  }
  if (local) {
    try {
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) return null;
      const len = Number(res.headers.get("content-length") ?? 0);
      if (len > limit) {
        await res.body?.cancel().catch(() => {});
        return null;
      }
      const bytes = await readCapped(res, limit);
      if (!bytes) return null;
      return { data: toBase64(bytes), mediaType: res.headers.get("content-type")?.split(";")[0] ?? "" };
    } catch {

    }
  }
  try {
    const r = await chrome.runtime.sendMessage({ kind: "fetch", url, maxBytes: limit });
    return r?.ok ? { data: r.data, mediaType: r.mediaType ?? "" } : null;
  } catch {
    return null;
  }
}

export async function readFiles(refs: FileRef[], budget: { left: number }): Promise<CapturedFile[]> {
  const out: CapturedFile[] = [];
  for (const ref of refs) {
    const got = ref.url && budget.left > 0 ? await readBytes(ref.url, Math.min(MAX_FILE_BYTES, budget.left)) : null;
    const size = got ? Math.floor((got.data.length * 3) / 4) - (got.data.endsWith("==") ? 2 : got.data.endsWith("=") ? 1 : 0) : 0;
    if (got && size <= budget.left) {
      budget.left -= size;
      out.push({ name: ref.name, mediaType: got.mediaType || ref.mediaType || "", data: got.data });
    } else {
      out.push({ name: ref.name, mediaType: ref.mediaType ?? "" });
    }
  }
  return out;
}
