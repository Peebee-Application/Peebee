"use client";

import { StudioRuntimeProvider, type StudioNavAction } from "@peebee/shared/creator-studio/runtime";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { uploadAudio, uploadKycDocument, uploadPicture } from "../../lib/channels";
import { useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { uploadToProvider } from "../../lib/video-upload";

/** Each Studio screen's main action goes in the bottom nav, in gold. */
function useStudioNavAction(action: StudioNavAction | null) {
  useRegisterNavPrimaryAction(action ? { tone: "gold", ...action } : null);
}

export function CustomerStudioRuntime({children}: {children: React.ReactNode}) {
  const {user} = useAuth();
  return <StudioRuntimeProvider value={{api, userName: user?.name ?? "", uploadAudio, uploadKycDocument, uploadPicture, uploadToProvider, useNavAction: useStudioNavAction}}>
    {children}
  </StudioRuntimeProvider>;
}
