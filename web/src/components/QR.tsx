import qrcode from 'qrcode-generator';
import { useMemo } from 'react';

/** A crisp QR as one SVG path. Always dark on white: scanners need the contrast in both themes. */
export function QR({ text, className, label = 'Door code' }: { text: string; className?: string; label?: string }) {
  const { d, n } = useMemo(() => {
    const qr = qrcode(0, 'M');
    const alnum = /^[0-9A-Z $%*+\-./:]+$/.test(text);
    qr.addData(text, alnum ? 'Alphanumeric' : 'Byte');
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
    return { d, n: n + 8 };
  }, [text]);
  return (
    <svg viewBox={`0 0 ${n} ${n}`} className={className} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={n} height={n} fill="#ffffff" />
      <path d={d} fill="#0a1628" />
    </svg>
  );
}
