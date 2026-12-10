"use client";

import type { MyChannelResponse } from "../index.js";
import { useCallback, useEffect, useState } from "react";
import { useStudio } from "./runtime.js";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";

/** The signed-in person's channel, their publishing identities, and the current rules. */
export function useMyChannel() {
  const { api } = useStudio();
  const [data, setData] = useState<MyChannelResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    try {
      setData(await api.myChannel());
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [api]);
  useEffect(() => { void reload(); }, [reload]);
  return { data, channel: data?.channel ?? null, config: data?.config ?? null, identities: data?.identities ?? [], error, loading, reload };
}
