"use client";

import { StudioRuntimeProvider } from "@peebee/shared/creator-studio/runtime";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { uploadAudio, uploadKycDocument, uploadPicture } from "../../lib/channels";
import { uploadToProvider } from "../../lib/video-upload";

export function CustomerStudioRuntime({children}: {children: React.ReactNode}) {
  const {user} = useAuth();
  return <StudioRuntimeProvider value={{api, userName: user?.name ?? "", uploadAudio, uploadKycDocument, uploadPicture, uploadToProvider}}>
    {children}
  </StudioRuntimeProvider>;
}
