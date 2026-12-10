"use client";
import { uploadToProvider as upload } from "@peebee/shared/creator-studio/video-upload";
import { isCustomerUiPractice } from "./practice/mode";
export const uploadToProvider: typeof upload = async (file, instructions, onProgress) => {
  if (isCustomerUiPractice()) { onProgress(1); return; }
  return upload(file, instructions, onProgress);
};
