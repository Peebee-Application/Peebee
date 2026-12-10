"use client";
import { useLiveFeed as useFeed } from "@peebee/shared/creator-studio/useLiveFeed";
import { api } from "../../lib/api";
export function useLiveFeed(id: string | null, options?: {paused?: boolean}) { return useFeed(api, id, options); }
