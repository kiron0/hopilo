import { StructuredTextViewer } from "./StructuredTextViewer";
import { structuredLanguage } from "../lib/structuredText";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Attachment } from "../lib/api";
import { errorText } from "../lib/api";
import { codeLanguage, fileKind, loadFilePreview, safeHtmlPreview, type FileKind } from "../lib/filePreview";
import { CodeBlock } from "./CodeBlock";
import { ChevronLeft, ChevronRight, Download, File, FileImage, FilePdf, FileCode, FileAudio, FileVideo, FileText, Pause, Play, RotateCw, ZoomIn, ZoomOut } from "./Icons";
import { MarkdownViewer } from "./MarkdownPreview";
import { cx, IconButton, Modal, Skeleton } from "./ui";
import { bytes } from "../lib/format";
import { saveFileAs } from "../lib/actions";
const PdfPreview = lazy(() => import("./PdfPreview"));
export const fileGlyph = (kind: FileKind) => ({ image: FileImage, pdf: FilePdf, html: FileCode, audio: FileAudio, video: FileVideo, text: FileText, binary: File })[kind];

function usePreview(file: Attachment, enabled: boolean, thumbnail: boolean) {
  const requestKey = JSON.stringify([file.sha256, file.fileName, file.mediaType, file.size, enabled, thumbnail]);
  const shownKey = useRef("");
  const [url, setUrl] = useState(""); const [text, setText] = useState(""); const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    shownKey.current = requestKey;
    if (!enabled) return;
    const abort = new AbortController(); let objectUrl = "";
    setUrl(""); setText(""); setError(""); setLoading(true);
    const kind = fileKind(file);
    const clip = ["text", "html", "binary"].includes(kind);
    const limit = kind === "binary" ? 4096 : clip ? (thumbnail ? 200_000 : 2 * 1024 * 1024) : (thumbnail && kind !== "video" ? 8 : 64) * 1024 * 1024;
    loadFilePreview(file, abort.signal, limit, clip).then(async (blob) => {
      if (abort.signal.aborted) return;
      if (kind === "text" || kind === "html") {
        const raw = await blob.slice(0, thumbnail ? 200_000 : 2 * 1024 * 1024).text();
        if (abort.signal.aborted) return;
        setText(kind === "html" ? safeHtmlPreview(raw) : raw + (file.size > 2 * 1024 * 1024 ? "\n[Preview limited to first 2 MiB]" : ""));
      } else if (kind === "binary") {
        const bytes = new Uint8Array(await blob.slice(0, 4096).arrayBuffer());
        if (abort.signal.aborted) return;
        setText(Array.from({ length: Math.ceil(bytes.length / 16) }, (_, row) => `${(row * 16).toString(16).padStart(8, "0")}  ${[...bytes.slice(row * 16, row * 16 + 16)].map((byte) => byte.toString(16).padStart(2, "0")).join(" ")}`).join("\n"));
      } else {
        objectUrl = URL.createObjectURL(blob); setUrl(objectUrl);
      }
    }).catch((e) => { if (!abort.signal.aborted) setError(errorText(e)); }).finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => { abort.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [file.sha256, file.fileName, file.mediaType, file.size, enabled, thumbnail]);
  return shownKey.current !== requestKey || !enabled ? { url: "", text: "", error: "", loading: true } : { url, text, error, loading };
}

export function PreviewSkeleton() {
  return <div className="absolute inset-0 z-10 flex items-center justify-center bg-surface-2 p-4" role="status" aria-label="Loading file preview"><Skeleton className="h-full w-full rounded-xl" /></div>;
}

export function FileThumbnail({ file, near, compact }: { file: Attachment; near: boolean; compact?: boolean }) {
  const kind = fileKind(file); const Glyph = fileGlyph(kind);
  // The gallery strip is too small for page or frame previews to read, so it only renders images.
  const supported = (compact ? kind === "image" : ["image", "pdf", "html", "video"].includes(kind)) && file.size <= (kind === "video" ? 64 : 8) * 1024 * 1024;
  const enabled = near && supported;
  const preview = usePreview(file, enabled, true);
  const [decoded, setDecoded] = useState(""); const [failed, setFailed] = useState("");
  const identity = `${file.sha256}:${preview.url}:${preview.text}`;
  const loaded = () => setDecoded(identity);
  const fail = () => setFailed(identity);
  const error = !!preview.error || failed === identity;
  const waiting = supported && !error && (!enabled || preview.loading || (kind !== "pdf" && decoded !== identity));
  const fallback = compact ? <div className="flex flex-col items-center gap-0.5"><Glyph size={20} className="text-accent" /><span className="max-w-full truncate px-1 text-[9px] uppercase text-muted">{kind === "binary" ? file.fileName.split(".").pop() : kind}</span></div> : <div className="flex max-w-full flex-col items-center gap-3 p-5"><Glyph size={40} className="text-accent" /><span className="truncate text-[12px] uppercase text-muted">{kind === "binary" ? file.fileName.split(".").pop() : kind}</span>{kind === "text" && file.text && <span className="line-clamp-3 whitespace-pre-wrap font-mono text-[11px] text-faint">{file.text.slice(0, 240)}</span>}{error && <span className="text-[11px] text-faint">Preview unavailable</span>}</div>;
  return <div className="pointer-events-none relative flex h-full w-full flex-col items-center justify-center overflow-hidden" aria-hidden="true">
    {waiting && <PreviewSkeleton />}
    {enabled && !error && preview.url && kind === "image" ? <img src={preview.url} alt="" className="h-full w-full object-cover" onLoad={loaded} onError={fail} />
      : enabled && !error && preview.url && kind === "video" ? <video src={preview.url} muted playsInline preload="auto" className="h-full w-full object-cover" onLoadedMetadata={(e) => { const video = e.currentTarget; if (Number.isFinite(video.duration) && video.duration > .1) video.currentTime = Math.min(1, video.duration / 4); }} onLoadedData={loaded} onSeeked={loaded} onError={fail} />
      : enabled && !error && preview.url && kind === "pdf" ? <Suspense fallback={<PreviewSkeleton />}><PdfPreview url={preview.url} thumbnail /></Suspense>
      : enabled && !error && preview.text && kind === "html" ? <iframe sandbox="" tabIndex={-1} referrerPolicy="no-referrer" title={`${file.fileName} thumbnail`} srcDoc={preview.text} className="h-full w-full border-0 bg-white" onLoad={loaded} onError={fail} />
      : !waiting && fallback}
  </div>;
}

type View = { scale: number; x: number; y: number; rot: number; fit: number };
const FIT: View = { scale: 1, x: 0, y: 0, rot: 0, fit: 1 };
const MAX_ZOOM = 8;
const SLIDE_MS = 3500;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const sameFile = (a: Attachment, b: Attachment) => a.id === b.id || (a.sha256 === b.sha256 && a.fileName === b.fileName);
/** Kinds with no horizontal scrolling of their own, so a sideways trackpad swipe can change files. */
const SWIPEABLE = new Set<FileKind>(["image", "audio", "video"]);

function PreviewBody({ file, view, imgRef, interacting }: {
  file: Attachment; view: View; imgRef: React.RefObject<HTMLImageElement | null>; interacting: boolean;
}) {
  const kind = fileKind(file); const preview = usePreview(file, true, false); const [mediaError, setMediaError] = useState(false);
  const [decoded, setDecoded] = useState("");
  const media = useRef<HTMLMediaElement | null>(null);
  useEffect(() => {
    const node = media.current;
    return () => { if (node) { node.pause?.(); node.removeAttribute("src"); node.load?.(); } };
  }, [preview.url]);
  return <>
    {!preview.error && !mediaError && (preview.loading || (["image", "video", "audio", "html"].includes(kind) && decoded !== (preview.url || preview.text))) && <PreviewSkeleton />}
    {preview.error && <p role="alert" className="p-4 text-danger">{preview.error}</p>}
    {kind === "image" && preview.url && <img ref={imgRef} src={preview.url} alt={file.fileName} draggable={false}
      className={cx("max-h-full max-w-full select-none object-contain", view.scale > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in")}
      style={{ transform: `translate(${view.x}px, ${view.y}px) rotate(${view.rot}deg) scale(${view.scale * view.fit})`, transition: interacting ? "none" : "transform 180ms cubic-bezier(0.16, 1, 0.3, 1)" }}
      onLoad={() => setDecoded(preview.url)} onError={() => setMediaError(true)} />}
    {kind === "pdf" && preview.url && <Suspense fallback={<PreviewSkeleton />}><PdfPreview url={preview.url} /></Suspense>}
    {kind === "html" && preview.text && <iframe title={`HTML preview: ${file.fileName}`} sandbox="" referrerPolicy="no-referrer" srcDoc={preview.text} onLoad={() => setDecoded(preview.text)} className="h-full w-full border-0 bg-white" />}
    {kind === "video" && preview.url && <video ref={(node) => { media.current = node; }} src={preview.url} controls playsInline preload="auto" aria-label={file.fileName} className="max-h-full w-full" onLoadedData={() => setDecoded(preview.url)} onError={() => setMediaError(true)} />}
    {kind === "audio" && preview.url && <audio onLoadedMetadata={() => setDecoded(preview.url)} ref={(node) => { media.current = node; }} src={preview.url} controls preload="auto" aria-label={file.fileName} className="w-full" onLoadedData={() => setDecoded(preview.url)} onError={() => setMediaError(true)} />}
    {(kind === "text" || kind === "binary") && !preview.loading && !preview.error && <div className="h-full w-full overflow-auto p-3">{kind === "binary" && <p className="mb-3 text-[12px] text-muted">Binary preview · first 4 KiB</p>}{kind === "text" && (/\.(md|markdown)$/i.test(file.fileName) || file.mediaType === "text/markdown") ? <MarkdownViewer key={file.sha256} text={preview.text} /> : kind === "text" && (/\.(xml|json)$/i.test(file.fileName) || structuredLanguage(preview.text)) ? <StructuredTextViewer key={file.sha256} text={preview.text} language={/\.json$/i.test(file.fileName) ? "json" : /\.xml$/i.test(file.fileName) ? "xml" : structuredLanguage(preview.text)!} /> : kind === "text" && preview.text && codeLanguage(file.fileName) ? <CodeBlock key={file.sha256} code={preview.text} language={codeLanguage(file.fileName)} /> : <pre className="whitespace-pre-wrap break-all font-mono text-[12px]" data-selectable>{preview.text || "Empty file"}</pre>}</div>}
    {mediaError && <p role="alert" className="p-3 text-danger">This file format or codec cannot be decoded by this app's webview.</p>}
  </>;
}

type Gesture = {
  mode: "swipe" | "pan" | "pinch"; axis: "x" | "y" | null; startX: number; startY: number; t0: number;
  view0: View; dist0: number; moved: boolean; dx: number;
};

/**
 * File viewer with gallery navigation when `files` holds more than one file:
 * prev/next, a numbered thumbnail strip, keyboard, touch swipe, trackpad swipe and a slideshow.
 * Images also zoom (pinch, ⌘/Ctrl-scroll, double-click or double-tap), pan and rotate.
 */
export function FilePreview({ file, files, onClose }: { file: Attachment; files?: Attachment[]; onClose: () => void }) {
  // Browse the list only when it contains the opened file; otherwise show that file alone.
  const list = useMemo(() => (files?.some((f) => sameFile(f, file)) ? files : [file]), [files, file]);
  const count = list.length;
  const [rawIndex, setIndex] = useState(() => Math.max(0, list.findIndex((f) => sameFile(f, file))));
  const index = Math.min(rawIndex, count - 1);
  const current = list[index] ?? file;
  const kind = fileKind(current);
  const [view, setView] = useState<View>(FIT);
  const [dir, setDir] = useState<"next" | "prev" | null>(null);
  const [drag, setDrag] = useState(0);
  const [interacting, setInteracting] = useState(false);
  const [playing, setPlaying] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const live = useRef({ index, count, kind, view });
  live.current = { index, count, kind, view };
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<Gesture | null>(null);
  const lastTap = useRef({ t: 0, x: 0, y: 0 });
  const imageIndexes = useMemo(() => list.flatMap((f, i) => (fileKind(f) === "image" ? [i] : [])), [list]);

  const go = useCallback((to: number) => {
    const { index: at, count: n } = live.current;
    const next = clamp(to, 0, n - 1);
    setDrag(0);
    if (n < 2 || next === at) return;
    setDir(next > at ? "next" : "prev"); setIndex(next); setView(FIT);
  }, []);

  /** Keeps a zoomed image inside the stage; at fit scale it stays centred. */
  const clampView = useCallback((v: View): View => {
    const img = imgRef.current; const stage = stageRef.current;
    const scale = clamp(v.scale, 1, MAX_ZOOM);
    if (!img || !stage || scale <= 1) return { ...v, scale, x: 0, y: 0 };
    const quarter = v.rot % 180 !== 0; const s = scale * v.fit;
    const w = (quarter ? img.offsetHeight : img.offsetWidth) * s; const h = (quarter ? img.offsetWidth : img.offsetHeight) * s;
    const mx = Math.max(0, (w - stage.clientWidth) / 2); const my = Math.max(0, (h - stage.clientHeight) / 2);
    return { ...v, scale, x: clamp(v.x, -mx, mx), y: clamp(v.y, -my, my) };
  }, []);

  /** Zooms to `target(view)` keeping the point under the cursor (or the centre) still. */
  const zoomWith = useCallback((target: (v: View) => number, clientX?: number, clientY?: number) => {
    setView((v) => {
      const scale = clamp(target(v), 1, MAX_ZOOM);
      if (scale === v.scale) return v;
      let px = 0; let py = 0;
      const stage = stageRef.current;
      if (stage && clientX != null && clientY != null) {
        const r = stage.getBoundingClientRect();
        px = clientX - (r.left + r.width / 2); py = clientY - (r.top + r.height / 2);
      }
      const k = scale / v.scale;
      return clampView({ ...v, scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k });
    });
  }, [clampView]);
  const zoomAt = useCallback((factor: number, clientX?: number, clientY?: number) => zoomWith((v) => v.scale * factor, clientX, clientY), [zoomWith]);

  const toggleZoom = useCallback((clientX: number, clientY: number) => {
    if (live.current.view.scale > 1) setView((v) => ({ ...v, scale: 1, x: 0, y: 0 }));
    else zoomAt(2.5, clientX, clientY);
  }, [zoomAt]);

  const rotate = useCallback(() => {
    setView((v) => {
      const rot = (v.rot + 90) % 360;
      const img = imgRef.current; const stage = stageRef.current;
      // A quarter turn swaps width and height, so shrink the image until it fits again.
      const fit = rot % 180 && img && stage && img.offsetWidth && img.offsetHeight
        ? Math.min(1, stage.clientWidth / img.offsetHeight, stage.clientHeight / img.offsetWidth) : 1;
      return { scale: 1, x: 0, y: 0, rot, fit };
    });
  }, []);

  // Keyboard: arrows/Home/End browse, + - 0 zoom, R rotates. Escape is handled by Modal.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest?.("input, textarea, select, [contenteditable='true'], video, audio")) return;
      const { index: at, count: n, kind: k } = live.current;
      const image = k === "image";
      let handled = true;
      switch (e.key) {
        case "ArrowLeft": go(at - 1); break;
        case "ArrowRight": go(at + 1); break;
        case "Home": go(0); break;
        case "End": go(n - 1); break;
        case "+": case "=": if (image) zoomAt(1.25); else handled = false; break;
        case "-": case "_": if (image) zoomAt(0.8); else handled = false; break;
        case "0": if (image) setView((v) => ({ ...v, scale: 1, x: 0, y: 0 })); else handled = false; break;
        case "r": case "R": if (image) rotate(); else handled = false; break;
        default: handled = false;
      }
      if (handled) { e.preventDefault(); setPlaying(false); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, zoomAt, rotate]);

  // Trackpad: pinch (⌘/Ctrl + wheel) zooms images, scrolling pans a zoomed image,
  // and a sideways two-finger swipe changes file. Momentum is ignored until the wheel goes quiet.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let acc = 0; let locked = false; let idle: ReturnType<typeof setTimeout> | undefined;
    const onWheel = (e: WheelEvent) => {
      const { kind: k, view: v, index: at, count: n } = live.current;
      if (k === "image" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY); return; }
      if (k === "image" && v.scale > 1) { e.preventDefault(); setView((cur) => clampView({ ...cur, x: cur.x - e.deltaX, y: cur.y - e.deltaY })); return; }
      if (n < 2 || !SWIPEABLE.has(k) || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      clearTimeout(idle);
      idle = setTimeout(() => { acc = 0; locked = false; }, 200);
      if (locked) return;
      acc += e.deltaX;
      if (Math.abs(acc) > 80) { locked = true; acc = 0; setPlaying(false); go(at + (e.deltaX > 0 ? 1 : -1)); }
    };
    // WebKit, which Tauri uses on macOS, reports a trackpad pinch as gesture events rather than ⌘/Ctrl + wheel.
    let pinchFrom = 1;
    const onGestureStart = (e: Event) => { e.preventDefault(); pinchFrom = live.current.view.scale; };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const g = e as Event & { scale: number; clientX: number; clientY: number };
      if (live.current.kind !== "image" || !g.scale) return;
      // `scale` is relative to the gesture start, so zoom to an absolute target.
      zoomWith(() => pinchFrom * g.scale, g.clientX, g.clientY);
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    stage.addEventListener("gesturestart", onGestureStart);
    stage.addEventListener("gesturechange", onGestureChange);
    return () => {
      stage.removeEventListener("wheel", onWheel); stage.removeEventListener("gesturestart", onGestureStart);
      stage.removeEventListener("gesturechange", onGestureChange); clearTimeout(idle);
    };
  }, [go, zoomAt, zoomWith, clampView]);

  // Slideshow over the images in the list, wrapping at the end.
  useEffect(() => {
    if (!playing || imageIndexes.length < 2 || view.scale > 1) return;
    const timer = setTimeout(() => {
      const after = imageIndexes.find((i) => i > index) ?? imageIndexes[0];
      go(after);
    }, SLIDE_MS);
    return () => clearTimeout(timer);
  }, [playing, imageIndexes, index, view.scale, go]);

  // Keep the active thumbnail centred in the strip.
  useEffect(() => {
    const strip = stripRef.current; const el = strip?.children[index] as HTMLElement | undefined;
    if (!strip || !el) return;
    strip.scrollTo?.({ left: el.offsetLeft - strip.clientWidth / 2 + el.offsetWidth / 2, behavior: "smooth" });
  }, [index]);

  const distance = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const midpoint = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : { x: 0, y: 0 };
  };
  const startSingle = (x: number, y: number) => {
    const v = live.current.view;
    gesture.current = { mode: live.current.kind === "image" && v.scale > 1 ? "pan" : "swipe", axis: null, startX: x, startY: y, t0: performance.now(), view0: v, dist0: 0, moved: false, dx: 0 };
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest("button, a, input, select, textarea, video, audio, [data-no-swipe]")) return;
    const image = live.current.kind === "image";
    // A mouse only drags to pan a zoomed image; browsing uses the arrows, keys or trackpad,
    // and text and PDFs keep their own selection and scrolling.
    if (e.pointerType === "mouse" && !(image && live.current.view.scale > 1)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setPlaying(false);
    if (pointers.current.size === 2 && image) {
      gesture.current = { mode: "pinch", axis: null, startX: 0, startY: 0, t0: performance.now(), view0: live.current.view, dist0: distance(), moved: true, dx: 0 };
      setDrag(0); setInteracting(true);
    } else if (pointers.current.size === 1) startSingle(e.clientX, e.clientY);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    if (g.mode === "pinch") {
      if (!g.dist0) return;
      const mid = midpoint(); const stage = stageRef.current;
      const scale = clamp(g.view0.scale * (distance() / g.dist0), 1, MAX_ZOOM);
      let px = 0; let py = 0;
      if (stage) { const r = stage.getBoundingClientRect(); px = mid.x - (r.left + r.width / 2); py = mid.y - (r.top + r.height / 2); }
      const k = scale / g.view0.scale;
      setView(clampView({ ...g.view0, scale, x: px - (px - g.view0.x) * k, y: py - (py - g.view0.y) * k }));
      return;
    }
    const dx = e.clientX - g.startX; const dy = e.clientY - g.startY;
    if (!g.moved && Math.hypot(dx, dy) > 8) {
      g.moved = true; setInteracting(true);
      // Capture only once it is a drag, so clicks and double-clicks still reach their targets.
      if (live.current.kind === "image") { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer already released */ } }
    }
    if (g.mode === "pan") { setView(clampView({ ...g.view0, x: g.view0.x + dx, y: g.view0.y + dy })); return; }
    if (!g.axis && g.moved) g.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    if (g.axis !== "x" || live.current.count < 2) return;
    const { index: at, count: n } = live.current;
    // Rubber-band past the first and last file.
    g.dx = (at === 0 && dx > 0) || (at === n - 1 && dx < 0) ? dx / 3 : dx;
    setDrag(g.dx);
  };

  const onPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.delete(e.pointerId)) return;
    const g = gesture.current;
    if (g?.mode === "pinch") {
      // One finger left after a pinch keeps panning from where it is.
      const rest = [...pointers.current.values()][0];
      if (rest) startSingle(rest.x, rest.y); else { gesture.current = null; setInteracting(false); }
      return;
    }
    gesture.current = null; setInteracting(false);
    if (!g) return;
    if (g.mode === "swipe" && g.axis === "x" && e.type === "pointerup") {
      const elapsed = Math.max(1, performance.now() - g.t0);
      const width = stageRef.current?.clientWidth || 600;
      const far = Math.abs(g.dx) > Math.min(90, width * 0.18); const fast = Math.abs(g.dx) / elapsed > 0.45;
      if (far || fast) go(live.current.index + (g.dx < 0 ? 1 : -1)); else setDrag(0);
      return;
    }
    setDrag(0);
    // Double-tap to zoom on touch screens (mouse uses dblclick on the image).
    if (!g.moved && e.pointerType !== "mouse" && live.current.kind === "image" && e.type === "pointerup") {
      const now = performance.now(); const last = lastTap.current;
      if (now - last.t < 300 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 30) { toggleZoom(e.clientX, e.clientY); lastTap.current = { t: 0, x: 0, y: 0 }; }
      else lastTap.current = { t: now, x: e.clientX, y: e.clientY };
    }
  };

  const many = count > 1;
  const image = kind === "image";
  const zoomed = view.scale > 1;
  return <Modal title={current.fileName} wide full={many} onClose={onClose}>
    <div className="flex flex-col gap-2.5">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-[12px] text-muted">
          {many && <span aria-label="File position" aria-live="polite" className="rounded-full bg-surface-2 px-2.5 py-0.5 font-mono tabular-nums text-ink">{index + 1} / {count}</span>}
          <span className="truncate font-mono text-[11px]">{bytes(current.size)} · {current.mediaType || kind}</span>
        </div>
        <div className="flex items-center gap-0.5">
          {image && <>
            <IconButton label="Zoom out (−)" disabled={!zoomed} onClick={() => zoomAt(0.8)} className="disabled:opacity-40"><ZoomOut size={16} /></IconButton>
            <button type="button" title="Reset zoom (0). Pinch, ⌘-scroll or double-click to zoom" aria-label="Reset zoom" onClick={() => setView((v) => ({ ...v, scale: 1, x: 0, y: 0 }))}
              className="h-8 min-w-12 rounded-xl px-1.5 font-mono text-[11.5px] tabular-nums text-muted transition-colors hover:bg-surface-3 hover:text-ink">{Math.round(view.scale * 100)}%</button>
            <IconButton label="Zoom in (+)" disabled={view.scale >= MAX_ZOOM} onClick={() => zoomAt(1.25)} className="disabled:opacity-40"><ZoomIn size={16} /></IconButton>
            <IconButton label="Rotate (R)" onClick={rotate}><RotateCw size={16} /></IconButton>
          </>}
          {image && imageIndexes.length > 1 && <IconButton label={playing ? "Pause slideshow" : "Play slideshow"} aria-pressed={playing} onClick={() => setPlaying((p) => !p)} className={cx(playing && "bg-accent/10 text-accent")}>{playing ? <Pause size={16} /> : <Play size={16} />}</IconButton>}
          <IconButton label="Download" onClick={() => { void saveFileAs(current.sha256, current.fileName); }}><Download size={16} /></IconButton>
        </div>
      </div>
      <div ref={stageRef} aria-label={`File preview: ${current.fileName}`} aria-roledescription={many ? "carousel" : undefined}
        className={cx("relative min-h-44 overflow-hidden rounded-xl bg-surface-2", many ? "h-[min(62vh,calc(100vh-17rem))]" : "h-[min(65vh,calc(100vh-12rem))]")}
        style={{ touchAction: image ? "none" : "pan-y" }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd}
        onDoubleClick={(e) => { if (image && imgRef.current?.contains(e.target as Node)) toggleZoom(e.clientX, e.clientY); }}>
        <div key={`${current.id}:${index}`}
          className={cx("relative flex h-full w-full flex-col items-center justify-center p-2", image ? "overflow-hidden" : "overflow-auto", dir === "next" && "gallery-in-next", dir === "prev" && "gallery-in-prev")}
          style={{ transform: drag ? `translateX(${drag}px)` : undefined, transition: drag && interacting ? "none" : "transform 220ms cubic-bezier(0.16, 1, 0.3, 1)" }}>
          <PreviewBody file={current} view={view} imgRef={imgRef} interacting={interacting} />
        </div>
        {many && <>
          <button type="button" aria-label="Previous file" title="Previous (←)" disabled={index === 0} onClick={() => { setPlaying(false); go(index - 1); }}
            className="absolute left-2 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-surface/85 text-ink shadow-item backdrop-blur transition hover:bg-surface disabled:pointer-events-none disabled:opacity-0"><ChevronLeft size={18} /></button>
          <button type="button" aria-label="Next file" title="Next (→)" disabled={index === count - 1} onClick={() => { setPlaying(false); go(index + 1); }}
            className="absolute right-2 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-surface/85 text-ink shadow-item backdrop-blur transition hover:bg-surface disabled:pointer-events-none disabled:opacity-0"><ChevronRight size={18} /></button>
        </>}
      </div>
      {many && <div ref={stripRef} role="group" aria-label="Files in this session" className="flex gap-2 overflow-x-auto px-0.5 pb-1 pt-0.5 [scrollbar-width:thin]">
        {list.map((f, i) => <button key={`${f.id}:${i}`} type="button" aria-label={`Show ${f.fileName}, file ${i + 1} of ${count}`} aria-current={i === index ? "true" : undefined} title={f.fileName}
          onClick={() => { setPlaying(false); go(i); }}
          className={cx("relative h-14 w-20 shrink-0 overflow-hidden rounded-lg border bg-surface-2 transition", i === index ? "border-accent ring-2 ring-accent/35" : "border-line opacity-65 hover:opacity-100")}>
          <FileThumbnail file={f} near={Math.abs(i - index) <= 12} compact />
          <span className="absolute left-1 top-1 rounded bg-black/60 px-1 font-mono text-[9.5px] leading-[14px] text-white tabular-nums">{i + 1}</span>
        </button>)}
      </div>}
      {kind === "html" && <p className="text-[11.5px] text-faint">Local preview. Scripts, forms, external links and network resources are disabled.</p>}
    </div>
  </Modal>;
}
