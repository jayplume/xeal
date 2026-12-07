import { describe, expect, it } from 'vitest';
import { toIcs } from './ics.ts';
import { decodeDoorCode, encodeDoorCode, parsePassNumber, type Presentation } from './chain/door.ts';

describe('calendar file', () => {
  const base = { uid: 'xeal-196-0xabc-3@xeal', title: 'Judges, Door; night', startsAt: 1796472000, endsAt: 1796479200 };

  it('writes UTC times, CRLF line ends and escaped text', () => {
    const ics = toIcs({ ...base, description: 'Line one\nLine two, with a comma' }, 1796500000);
    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics.split('\r\n')).toContain('DTSTART:20261205T120000Z');
    expect(ics).toContain('SUMMARY:Judges\\, Door\\; night');
    expect(ics).toContain('DESCRIPTION:Line one\\nLine two\\, with a comma');
    expect(ics).not.toMatch(/[^\r]\n/);
  });

  it('folds long lines at 75 octets without splitting a character', () => {
    const long = 'Ünïcødé venue name '.repeat(12);
    const ics = toIcs({ ...base, location: long }, 1796500000);
    const enc = new TextEncoder();
    for (const line of ics.split('\r\n')) expect(enc.encode(line).length).toBeLessThanOrEqual(75);
    // Unfolding (drop CRLF + space) gives the original text back.
    const unfolded = ics.replace(/\r\n /g, '');
    expect(unfolded).toContain(`LOCATION:${long}`);
  });
});

describe('door codes', () => {
  const p: Presentation = {
    device: '0x8e7ddeb45080b9c98e0c61a892168f7550c9027c',
    validUntil: 1796600000n,
    delegation: '0x1234abcd',
    ts: 1796500000n,
    code: '0xdeadbeef',
  };

  it('round-trips through the QR text, which stays upper case for alphanumeric mode', () => {
    const text = encodeDoorCode(42n, p);
    expect(text).toBe(text.toUpperCase());
    expect(decodeDoorCode(text)).toEqual({ passId: 42n, p });
  });

  it('refuses anything that is not a door code', () => {
    expect(decodeDoorCode('XEAL1:42:1:nothex:0:00')).toBeNull();
    expect(decodeDoorCode('hello')).toBeNull();
  });

  it('reads pass numbers typed at the box office', () => {
    expect(parsePassNumber('#1234')).toBe(1234n);
    expect(parsePassNumber(' 7 ')).toBe(7n);
    expect(parsePassNumber('7a')).toBeNull();
  });
});
