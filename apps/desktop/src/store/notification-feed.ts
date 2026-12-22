/**
 * The Agent Inbox: a local script (`ping-me`) appends each agent's ping to this stored session.
 * No agent is behind it, so it has no runtime to resume and nothing to reply to: it reads as a feed.
 */
export const AGENT_INBOX_SESSION_ID = 'local-agent-inbox'

export function isNotificationFeed(storedSessionId: null | string | undefined): boolean {
  return storedSessionId === AGENT_INBOX_SESSION_ID
}
