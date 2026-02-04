import { nip19 } from "nostr-tools";

export interface NostrEvent {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig: string;
}

export interface TemplateEvent {
  time: string;
  content: string;
  noteId: string;
  nevent: string;
  link: string;
  id: string;
  pubkey: string;
  created_at: number;
  tags: string[][];
}

/**
 * Ensure a directory exists, creating it recursively if needed.
 */
export async function ensureDir(path: string): Promise<void> {
  try {
    await Deno.mkdir(path, { recursive: true });
  } catch (e) {
    if (!(e instanceof Deno.errors.AlreadyExists)) throw e;
  }
}

/**
 * Check if a file exists.
 */
export async function fileExists(path: string): Promise<boolean> {
  try {
    await Deno.stat(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Date parts for template-based path/filename generation.
 */
export interface DateParts {
  YYYY: string;
  MM: string;
  DD: string;
  date: string; // YYYY-MM-DD
}

/**
 * Extract date parts from a unix timestamp.
 */
export function getDateParts(
  unixSeconds: number,
  timezone: string
): DateParts {
  const date = new Date(unixSeconds * 1000);
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const YYYY = parts.find((p) => p.type === "year")!.value;
  const MM = parts.find((p) => p.type === "month")!.value;
  const DD = parts.find((p) => p.type === "day")!.value;
  return { YYYY, MM, DD, date: `${YYYY}-${MM}-${DD}` };
}

/**
 * Format a unix timestamp to a localized date string (YYYY-MM-DD).
 */
export function formatDate(
  unixSeconds: number,
  timezone: string
): string {
  return getDateParts(unixSeconds, timezone).date;
}

/**
 * Expand a path template with date parts.
 * Supported placeholders: {{YYYY}}, {{MM}}, {{DD}}, {{date}}
 * Example: "./output/{{YYYY}}/{{MM}}" → "./output/2026/02"
 */
export function expandPathTemplate(
  template: string,
  parts: DateParts
): string {
  return template
    .replace(/\{\{YYYY\}\}/g, parts.YYYY)
    .replace(/\{\{MM\}\}/g, parts.MM)
    .replace(/\{\{DD\}\}/g, parts.DD)
    .replace(/\{\{date\}\}/g, parts.date);
}

/**
 * Format a unix timestamp to a localized time string (HH:MM).
 */
export function formatTime(
  unixSeconds: number,
  timezone: string
): string {
  const date = new Date(unixSeconds * 1000);
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

/**
 * Group events by date string.
 */
export function groupByDay(
  events: NostrEvent[],
  timezone: string
): Record<string, NostrEvent[]> {
  const grouped: Record<string, NostrEvent[]> = {};
  for (const ev of events) {
    const date = formatDate(ev.created_at, timezone);
    if (!grouped[date]) grouped[date] = [];
    grouped[date].push(ev);
  }
  // Sort events within each day (oldest first)
  for (const date of Object.keys(grouped)) {
    grouped[date].sort((a, b) => a.created_at - b.created_at);
  }
  return grouped;
}

/**
 * Convert a NostrEvent to a TemplateEvent with pre-formatted fields.
 */
export function toTemplateEvent(
  ev: NostrEvent,
  timezone: string,
  relays: string[],
  linkPrefix: string
): TemplateEvent {
  const nevent = nip19.neventEncode({
    id: ev.id,
    author: ev.pubkey,
    kind: ev.kind,
    relays: relays.slice(0, 3),
  });
  return {
    time: formatTime(ev.created_at, timezone),
    content: ev.content,
    noteId: nip19.noteEncode(ev.id),
    nevent,
    link: `${linkPrefix}${nevent}`,
    id: ev.id,
    pubkey: ev.pubkey,
    created_at: ev.created_at,
    tags: ev.tags,
  };
}
