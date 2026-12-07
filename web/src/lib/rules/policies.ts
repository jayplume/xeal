// The door rules Xeal ships with. Each one is taped out once on X Layer and shared by every event;
// organizers can also write their own in the Rule Lab and tape them out from their wallet.

export interface Policy {
  slug: string;
  name: string;
  /** One sentence an attendee understands. */
  summary: string;
  rule: string;
  /** Where it fits. */
  use: string;
}

export const POLICIES: readonly Policy[] = [
  {
    slug: 'one-entry',
    name: 'One entry',
    summary: 'A valid pass, shown live on the holder’s phone, scanned by staff while the door is open. Once.',
    rule: 'valid and open and fresh and holder and staff and not returning',
    use: 'The main door of a concert, a conference, a match.',
  },
  {
    slug: 're-entry',
    name: 'Re-entry',
    summary: 'Like One entry, but the holder can come and go as often as they like.',
    rule: 'valid and open and fresh and holder and staff',
    use: 'Festivals, all-day venues, smoking areas.',
  },
  {
    slug: 'vip-only',
    name: 'VIP only',
    summary: 'Only VIP passes, shown live by the holder and scanned by staff.',
    rule: 'valid and open and fresh and holder and staff and vip',
    use: 'Lounges, backstage, front rows.',
  },
  {
    slug: 'no-resale',
    name: 'No resale',
    summary: 'One entry, and only for the person who got the pass first. Resold passes stay outside.',
    rule: 'valid and open and fresh and holder and staff and original and not returning',
    use: 'High-demand shows where scalping is the problem.',
  },
  {
    slug: 'self-check-in',
    name: 'Self check-in',
    summary: 'No staff needed: the holder scans in with their own live code, once.',
    rule: 'valid and open and fresh and holder and not returning',
    use: 'Kiosks, workshops, online events, small meetups.',
  },
  {
    slug: 'box-office',
    name: 'Box office',
    summary: 'Staff admit a valid pass by its number, no phone needed. Once.',
    rule: 'valid and open and staff and not returning',
    use: 'A dead phone at the door, guest lists, accessibility desks.',
  },
  {
    slug: 'vip-early',
    name: 'VIP early',
    summary: 'Everyone enters while the door is open; VIP passes may also enter before it opens. Once.',
    rule: 'valid and fresh and holder and staff and (open or vip) and not returning',
    use: 'Early access for VIPs, priority lanes.',
  },
];
