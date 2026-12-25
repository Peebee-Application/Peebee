/**
 * Durable, account-scoped, offline-first semantic evidence store.
 *
 * - Scoped by (accountId, courseId) so shared courses never mix learner notes/attempts.
 * - Idempotent by eventId + semantic stage deduplication (replays never double-count).
 * - Queues offline events locally and flushes cleanly when connectivity returns.
 */

import type { EvidenceStage, TemplateEvidenceEvent } from "./types.js";

const STAGE_RANK: Record<EvidenceStage, number> = {
  visited: 1,
  interacted: 2,
  studied: 3,
  submitted: 4,
  reviewed: 5,
  mastered: 6,
};

export interface BlockEvidenceSummary {
  blockId: string;
  highestStage: EvidenceStage;
  lastAnchor?: string;
  updatedAt: string;
  synced: boolean;
}

export interface PersistedEvidenceState {
  accountId: string;
  courseId: string;
  seenEventIds: string[];
  pendingQueue: TemplateEvidenceEvent[];
  blocks: Record<string, BlockEvidenceSummary>;
}

function storageKey(accountId: string, courseId: string): string {
  return `peebee:learn-evidence:${accountId}:${courseId}`;
}

export function createEmptyEvidenceState(
  accountId: string,
  courseId: string,
): PersistedEvidenceState {
  return {
    accountId,
    courseId,
    seenEventIds: [],
    pendingQueue: [],
    blocks: {},
  };
}

export function loadEvidenceState(accountId: string, courseId: string): PersistedEvidenceState {
  if (typeof window === "undefined") return createEmptyEvidenceState(accountId, courseId);
  try {
    const raw = window.localStorage.getItem(storageKey(accountId, courseId));
    if (!raw) return createEmptyEvidenceState(accountId, courseId);
    const parsed = JSON.parse(raw) as PersistedEvidenceState;
    if (parsed.accountId !== accountId || parsed.courseId !== courseId) {
      return createEmptyEvidenceState(accountId, courseId);
    }
    return parsed;
  } catch {
    return createEmptyEvidenceState(accountId, courseId);
  }
}

export function saveEvidenceState(state: PersistedEvidenceState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey(state.accountId, state.courseId), JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Records a semantic evidence event idempotently. Replaying an already-seen
 * eventId or a lower progress stage for the same block never downgrades or
 * double-counts progress.
 */
export function recordEvidenceEvent(
  state: PersistedEvidenceState,
  event: TemplateEvidenceEvent,
): PersistedEvidenceState {
  if (state.seenEventIds.includes(event.eventId)) return state;

  const existing = state.blocks[event.blockId];
  const nextStage =
    existing && STAGE_RANK[existing.highestStage] > STAGE_RANK[event.stage]
      ? existing.highestStage
      : event.stage;

  const nextState: PersistedEvidenceState = {
    ...state,
    seenEventIds: [...state.seenEventIds.slice(-499), event.eventId],
    pendingQueue: [...state.pendingQueue, event],
    blocks: {
      ...state.blocks,
      [event.blockId]: {
        blockId: event.blockId,
        highestStage: nextStage,
        lastAnchor: event.progressAnchor ?? existing?.lastAnchor,
        updatedAt: event.timestamp,
        synced: false,
      },
    },
  };

  saveEvidenceState(nextState);
  return nextState;
}

/**
 * Flushes queued offline events to a backend sync callback. On failure,
 * preserves the queue intact for the next retry without losing data.
 */
export async function flushEvidenceQueue(
  state: PersistedEvidenceState,
  syncBatch: (events: TemplateEvidenceEvent[]) => Promise<void>,
): Promise<PersistedEvidenceState> {
  if (state.pendingQueue.length === 0) return state;
  await syncBatch(state.pendingQueue);
  const syncedBlocks: Record<string, BlockEvidenceSummary> = {};
  for (const [k, v] of Object.entries(state.blocks)) {
    syncedBlocks[k] = { ...v, synced: true };
  }
  const nextState: PersistedEvidenceState = {
    ...state,
    pendingQueue: [],
    blocks: syncedBlocks,
  };
  saveEvidenceState(nextState);
  return nextState;
}
