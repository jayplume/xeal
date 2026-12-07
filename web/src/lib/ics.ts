/** A calendar entry (RFC 5545) for an event, built in the browser: no server, no upload. */
export interface CalendarEvent {
  uid: string;
  title: string;
  startsAt: number | bigint;
  endsAt: number | bigint;
  location?: string;
  description?: string;
  url?: string;
}

const stamp = (sec: number | bigint) => new Date(Number(sec) * 1000).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** Escape text values: backslash, semicolon, comma and line breaks are special in iCalendar. */
const text = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Lines longer than 75 octets are folded: CRLF plus one space, without splitting a character. */
function fold(line: string): string {
  const bytes = new TextEncoder();
  const out: string[] = [];
  let cur = '';
  for (const ch of line) {
    if (bytes.encode(cur + ch).length > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = '';
    }
    cur += ch;
  }
  out.push(cur);
  return out.join('\r\n ');
}

export function toIcs(e: CalendarEvent, now = Date.now() / 1000): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Xeal//Event passes on X Layer//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${e.uid}`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(e.startsAt)}`,
    `DTEND:${stamp(e.endsAt)}`,
    `SUMMARY:${text(e.title)}`,
    e.location ? `LOCATION:${text(e.location)}` : '',
    e.description ? `DESCRIPTION:${text(e.description)}` : '',
    e.url ? `URL:${e.url}` : '',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean);
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** Hand the entry to the device: the calendar app opens it, or it lands in downloads. */
export function saveIcs(e: CalendarEvent, filename: string) {
  const url = URL.createObjectURL(new Blob([toIcs(e)], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
