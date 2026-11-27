import AnyListClient from "../anylist-client.js";
import { getAnyListCredentials } from "./db.js";

const IDLE_TIMEOUT_MS =
  (parseInt(process.env.ANYLIST_SESSION_IDLE_MINUTES, 10) || 30) * 60 * 1000;

/**
 * Per-user AnyListClient cache with an idle timeout.
 *
 * Every dropped client is disconnected. An AnyListClient holds an AnyList
 * websocket that re-downloads the whole account on every list change, so a
 * client dropped without disconnecting keeps doing that for as long as the
 * process lives. Enough of them get the account rate-limited by AnyList.
 */
export function createSessionManager({
  getCredentials = getAnyListCredentials,
  createClient = (creds) => new AnyListClient(creds),
  idleTimeoutMs = IDLE_TIMEOUT_MS,
} = {}) {
  // Map of userId → { client: AnyListClient, timer: NodeJS.Timeout }
  const sessions = new Map();

  /**
   * Get or create an AnyListClient for a user, keeping the connection alive.
   * On first call for a user, loads credentials and creates the client.
   * Resets the idle timer on each call.
   */
  async function getOrCreateSession(userId) {
    if (sessions.has(userId)) {
      const session = sessions.get(userId);
      resetIdleTimer(userId, session);
      return session.client;
    }

    const creds = getCredentials(userId);
    if (!creds) {
      throw new Error("No AnyList credentials configured for this user. Complete setup first.");
    }

    const client = createClient({
      username: creds.username,
      password: creds.password,
      defaultListName: creds.defaultListName,
    });

    const session = { client, timer: null };
    sessions.set(userId, session);
    resetIdleTimer(userId, session);

    return client;
  }

  /**
   * Evict a user's session immediately (e.g. after credential change).
   */
  function evictSession(userId) {
    const session = sessions.get(userId);
    if (session) closeSession(userId, session);
  }

  function resetIdleTimer(userId, session) {
    clearTimeout(session.timer);
    session.timer = setTimeout(() => closeSession(userId, session), idleTimeoutMs);
    session.timer.unref?.();
  }

  function closeSession(userId, session) {
    clearTimeout(session.timer);
    if (sessions.get(userId) === session) sessions.delete(userId);
    session.client.disconnect().catch(() => {}); // disconnect() already logs
  }

  return { getOrCreateSession, evictSession };
}

const defaultManager = createSessionManager();

export const getOrCreateSession = defaultManager.getOrCreateSession;
export const evictSession = defaultManager.evictSession;
