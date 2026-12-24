import { unzipSync } from "fflate";

const MAX_BYTES = 9_000_000;
export type OriginalKind = "image" | "video" | "audio" | "document" | "slide_deck";

export function decodeOriginalUpload(data: string): Uint8Array | null {
  if (!data || data.length > MAX_BYTES * 4 / 3 || data.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(data)) return null;
  const bytes = Buffer.from(data, "base64");
  if (bytes.length === 0 || bytes.length > MAX_BYTES || bytes.toString("base64") !== data) return null;
  return new Uint8Array(bytes);
}

/** Inspect the container signature; never execute user documents or trust the filename. */
export function originalMime(bytes: Uint8Array, kind: OriginalKind, declared: string): string | null {
  const mime = declared.toLowerCase().split(";")[0].trim();
  const prefix = (...values: number[]) => values.every((value, index) => bytes[index] === value);
  const tag = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (kind === "image") {
    if (mime === "image/png" && prefix(137,80,78,71,13,10,26,10)) return mime;
    if (mime === "image/jpeg" && prefix(255,216,255)) return mime;
    if (mime === "image/webp" && tag(0,4)==="RIFF" && tag(8,12)==="WEBP") return mime;
    return null;
  }
  if (kind === "video" || kind === "audio") {
    const mp4 = bytes.length>=12 && tag(4,8)==="ftyp";
    const webm = prefix(0x1a,0x45,0xdf,0xa3);
    if (kind === "video") {
      if (mime==="video/mp4" && mp4 && !["M4A ","M4B ","qt  "].includes(tag(8,12))) return mime;
      if (mime==="video/webm" && webm) return mime;
      if (mime==="video/quicktime" && mp4 && tag(8,12)==="qt  ") return mime;
    } else {
      if (mime==="audio/mpeg" && (tag(0,3)==="ID3" || (bytes[0]===0xff && (bytes[1]&0xe0)===0xe0))) return mime;
      if (mime==="audio/mp4" && mp4) return mime;
      if (mime==="audio/webm" && webm) return mime;
      if (["audio/wav","audio/x-wav"].includes(mime) && tag(0,4)==="RIFF" && tag(8,12)==="WAVE") return "audio/wav";
      if (mime==="audio/ogg" && tag(0,4)==="OggS") return mime;
    }
    return null;
  }
  if (kind==="document" && mime==="application/pdf" && tag(0,5)==="%PDF-") return mime;
  const ppt = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  const doc = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (!prefix(0x50,0x4b,0x03,0x04) || (kind==="slide_deck" ? mime!==ppt : mime!==doc)) return null;
  try {
    const names=new Set<string>(); let expanded=0;
    // Metadata only: no member is inflated. Bound size/count and reject traversal/macros.
    unzipSync(bytes,{filter:file=>{
      const name=file.name;
      expanded+=file.originalSize;
      if(names.size>=2048 || expanded>90_000_000 || name.includes("\\") || /(^\/|(?:^|\/)\.\.(?:\/|$)|vbaProject|\.bin$)/i.test(name) || names.has(name)) throw new Error("unsafe office container");
      names.add(name);
      return false;
    }});
    return names.has("[Content_Types].xml") && names.has(kind==="slide_deck"?"ppt/presentation.xml":"word/document.xml") ? mime : null;
  } catch { return null; }
}
