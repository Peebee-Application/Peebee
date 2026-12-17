"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
export async function upload(file: File, booking?: string, isDocument = false) {
  if (!file.size) throw Error("Choose a photo.");
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
  canvas.width = bitmap.width * scale;
  canvas.height = bitmap.height * scale;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.8, 0.55, 0.3]) {
    const image = canvas.toDataURL("image/webp", quality);
    if (image.length <= 200000)
      return (await api.spaces<{ id: string }>("/media", { image, booking, document: isDocument })).id;
  }
  throw Error("Choose a smaller photo.");
}
export function SpacePhoto({ line, privatePhoto = false }: { line: string; privatePhoto?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [src, set] = useState("");
  const [label, key] = line.split(":");
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        observer.disconnect();
        api
          .spaces<string>("/media/" + key + (privatePhoto ? "/private" : ""))
          .then(set)
          .catch(() => {});
      }
    });
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [key, privatePhoto]);
  return (
    <div ref={ref} className="min-h-12">
      {src && <img loading="lazy" className="max-h-60 w-full rounded-2xl object-cover" alt={label} src={src} />}
    </div>
  );
}
