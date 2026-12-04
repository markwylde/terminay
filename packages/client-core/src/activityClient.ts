import type { ClientEvent } from "./types.js";
import type { QueryCommandTransport } from "./queryCommand.js";
import {
  ActivitySnapshotStore,
  type ActivityApplyResult,
  type ActivityClosePreflight,
  type ActivityEvent,
  type ActivityReplay,
  type ActivitySnapshot,
} from "./activity.js";

export const ACTIVITY_OPERATIONS = Object.freeze({
  snapshot: "activity.snapshot",
  delta: "activity.delta",
  closePreflight: "activity.close-preflight",
  acknowledge: "activity.acknowledge",
  event: "activity",
} as const);

/** Renderer-side bound for close preflight. Slightly above the server
 * observation deadline so a wedged host still yields a limited confirmation. */
export const ACTIVITY_CLOSE_PREFLIGHT_DEADLINE_MS = 2_500;

export interface ActivityClientTransport extends QueryCommandTransport {
  /**
   * Activity is a live server-owned projection. A query/command-only bridge
   * cannot keep it current, so it is not a valid ActivityClient transport.
   */
  subscribe: (event: string, listener: (event: ClientEvent<ActivityEvent>) => void, onResync?: () => void) => (() => void) | Promise<(() => void)>;
}

/** A thin client boundary around the canonical server activity projection. */
export class ActivityClient {
  private unsubscribe: (() => void) | undefined;

  constructor(
    private readonly transport: ActivityClientTransport,
    readonly store = new ActivitySnapshotStore(),
  ) {
    // TypeScript consumers get the required transport contract above. Keep
    // the same boundary for JavaScript and compatibility callers so a stale
    // activity snapshot cannot look authoritative after migration.
    if (typeof transport.subscribe !== "function") {
      throw new Error("activity subscriptions are required on this transport");
    }
  }

  async refresh(): Promise<ActivityApplyResult> {
    const snapshot = await this.transport.query(ACTIVITY_OPERATIONS.snapshot) as unknown as ActivitySnapshot;
    return this.store.applySnapshot(snapshot);
  }

  /** Bounded exact-session or project close observation. This is not a snapshot
   * refresh and does not wait for unrelated terminals. */
  async closePreflight(scope: {
    readonly projectId: string;
    readonly sessionId?: string;
  }): Promise<ActivityClosePreflight> {
    const result = await this.transport.query(ACTIVITY_OPERATIONS.closePreflight, {
      projectId: scope.projectId,
      ...(scope.sessionId === undefined ? {} : { sessionId: scope.sessionId }),
    }, {
      deadlineMs: ACTIVITY_CLOSE_PREFLIGHT_DEADLINE_MS,
    }) as unknown as ActivityClosePreflight;
    return normalizeClosePreflight(result);
  }

  /**
   * Replace the local projection from an authoritative reconnect snapshot.
   * Unlike refresh(), this accepts a lower revision after the server itself
   * restarted. No client-side activity or provider transition is inferred.
   */
  async reload(): Promise<ActivityApplyResult> {
    const snapshot = await this.transport.query(ACTIVITY_OPERATIONS.snapshot) as unknown as ActivitySnapshot;
    return this.store.reset(snapshot);
  }

  /**
   * Consume the server's bounded activity journal. A resync response is an
   * authoritative replacement, not a normal monotonic refresh: the server
   * may have restarted and legitimately reset its revision/cursor.
   */
  async replay(): Promise<ActivityApplyResult> {
    const replay = await this.transport.query(ACTIVITY_OPERATIONS.delta, {
      revision: this.store.revision,
      cursor: this.store.cursor,
    }) as unknown as ActivityReplay;
    if (replay?.kind === "resync") {
      if (replay.snapshot === undefined) throw new TypeError("activity resync is missing a snapshot");
      return this.store.reset(replay.snapshot);
    }
    return this.store.applyReplay(replay);
  }

  async acknowledge(
    identity: { readonly projectId: string; readonly sessionId: string },
    /** `passive` says the user did nothing: the activity was simply not news
     * to them. It leaves what a process sent to the terminal in place. */
    options: { readonly fence?: boolean; readonly passive?: boolean } = {},
  ): Promise<void> {
    const snapshot = this.store.snapshot.sessions[identity.sessionId];
    await this.transport.command(ACTIVITY_OPERATIONS.acknowledge, {
      ...identity,
      ...(snapshot === undefined || options.fence === false
        ? {}
        : { expectedUpdatedAt: snapshot.updatedAt }),
      ...(options.passive === true ? { passive: true } : {}),
    });
  }

  async subscribe(): Promise<() => void> {
    if (this.unsubscribe !== undefined) return this.unsubscribe;
    const reload = () => void this.reload().catch(() => undefined);
    const unsubscribe = await this.transport.subscribe(ACTIVITY_OPERATIONS.event, (event) => {
      let result: ActivityApplyResult;
      try {
        result = this.store.applyEvent(event.payload);
      } catch (error) {
        // An event the store refuses leaves it behind the server. The client
        // reports the throw without disconnecting, so recover from the
        // snapshot here instead of waiting for a later event to reveal a gap.
        reload();
        throw error;
      }
      // A stream gap is a reconnect boundary. Replace from the canonical
      // server snapshot so a restarted server's lower revision is retained;
      // do not infer an activity transition from the gap locally.
      if (result.kind === "resync_required") reload();
    }, reload);
    this.unsubscribe = () => {
      try { unsubscribe(); } catch { /* expected disconnect cleanup is local */ }
      this.unsubscribe = undefined;
    };
    // Subscribe before the authoritative snapshot so a journal replay gap
    // cannot lose a transition between a pre-subscription refresh and the
    // live listener becoming active.
    try {
      await this.refresh();
    } catch (error) {
      this.unsubscribe?.();
      throw error;
    }
    return this.unsubscribe;
  }

  close(): void { this.unsubscribe?.(); }
}

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;

function normalizeClosePreflight(value: ActivityClosePreflight): ActivityClosePreflight {
  if (!value || typeof value !== "object" || (value.observation !== "available" && value.observation !== "limited") || !Array.isArray(value.runningSessionIds) || !Array.isArray(value.sessions)) {
    throw new TypeError("activity close preflight is invalid");
  }
  const sessions = value.sessions.map((session) => {
    if (!session || typeof session !== "object" || !ID_PATTERN.test(session.sessionId) || !ID_PATTERN.test(session.projectId) || (session.observation !== "available" && session.observation !== "limited") || typeof session.foregroundBusy !== "boolean") {
      throw new TypeError("activity close preflight session is invalid");
    }
    return Object.freeze({
      sessionId: session.sessionId,
      projectId: session.projectId,
      observation: session.observation,
      foregroundBusy: session.foregroundBusy,
    });
  });
  const runningSessionIds = value.runningSessionIds.map((sessionId) => {
    if (typeof sessionId !== "string" || !ID_PATTERN.test(sessionId)) throw new TypeError("activity close preflight is invalid");
    return sessionId;
  });
  return Object.freeze({
    observation: value.observation,
    runningSessionIds: Object.freeze(runningSessionIds),
    sessions: Object.freeze(sessions),
  });
}
