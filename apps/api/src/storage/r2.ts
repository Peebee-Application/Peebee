/**
 * Test-only compatibility exports for existing R2-shaped route fixtures.
 * Production requests use storage/media.ts and Cloudinary; there is no R2
 * binding in the worker environment.
 */
import { getMediaStorage, mediaStorageIsReady, setMediaStorageForTest, uploadResponseHeaders } from "./media.js";
import type { MediaStorage, StoredObject } from "./media.js";

export type R2Object = StoredObject;
export type R2Bucket = MediaStorage;
export { uploadResponseHeaders };
export function setR2Binding(binding: R2Bucket | undefined): void { setMediaStorageForTest(binding ?? null); }
export function getR2Bucket(): R2Bucket { return getMediaStorage(); }
export function r2IsReady(): Promise<boolean> { return mediaStorageIsReady(); }
