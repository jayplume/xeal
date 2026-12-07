import jsQR from 'jsqr';
import { useEffect, useRef, useState } from 'react';

type CamState = 'off' | 'starting' | 'on' | 'blocked' | 'missing';

interface Detector {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}

/** The phone camera as a door scanner. Uses the browser's own QR detector when it has one, jsQR otherwise. */
export function Scanner({ onCode, active = true }: { onCode: (text: string) => void; active?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [cam, setCam] = useState<CamState>('off');
  const last = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;

  useEffect(() => {
    if (!active || cam !== 'starting') return;
    let stream: MediaStream | undefined;
    let raf = 0;
    let stopped = false;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
    const detector = BD ? new BD({ formats: ['qr_code'] }) : null;
    let busy = false;
    let lastScan = 0;

    const found = (text: string) => {
      const now = Date.now();
      if (text === last.current.text && now - last.current.at < 4000) return;
      last.current = { text, at: now };
      onCodeRef.current(text);
    };

    const tick = async () => {
      if (stopped) return;
      raf = requestAnimationFrame(() => void tick());
      const v = video.current;
      if (!v || v.readyState < 2 || busy || Date.now() - lastScan < 140) return;
      busy = true;
      lastScan = Date.now();
      try {
        if (detector) {
          const codes = await detector.detect(v);
          if (codes[0]?.rawValue) found(codes[0].rawValue);
        } else if (ctx) {
          const scale = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
          canvas.width = Math.round(v.videoWidth * scale);
          canvas.height = Math.round(v.videoHeight * scale);
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
          if (code?.data) found(code.data);
        }
      } catch {
        /* a bad frame */
      } finally {
        busy = false;
      }
    };

    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then((s) => {
        if (stopped) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        const v = video.current!;
        v.srcObject = s;
        void v.play();
        setCam('on');
        void tick();
      })
      .catch((e: { name?: string }) => setCam(e?.name === 'NotFoundError' ? 'missing' : 'blocked'));
    if (!navigator.mediaDevices) setCam('missing');

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [active, cam]);

  useEffect(() => {
    if (!active && cam === 'on') setCam('off');
  }, [active, cam]);

  return (
    <div className="relative bg-ink border-2 border-rail aspect-square w-full overflow-hidden">
      <video ref={video} className={`absolute inset-0 w-full h-full object-cover ${cam === 'on' ? '' : 'hidden'}`} muted playsInline />
      {cam === 'on' && (
        <div className="absolute inset-[14%] pointer-events-none" aria-hidden>
          {['top-0 left-0 border-t-4 border-l-4', 'top-0 right-0 border-t-4 border-r-4', 'bottom-0 left-0 border-b-4 border-l-4', 'bottom-0 right-0 border-b-4 border-r-4'].map(
            (c) => (
              <span key={c} className={`absolute w-10 h-10 border-signal ${c}`} />
            ),
          )}
        </div>
      )}
      {cam !== 'on' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 gap-4">
          {cam === 'off' && (
            <>
              <p className="text-fog max-w-[22rem]">The camera reads the live code on the guest's phone. The video never leaves this device.</p>
              <button className="btn btn-primary" onClick={() => setCam('starting')}>
                Start the camera
              </button>
            </>
          )}
          {cam === 'starting' && <p className="text-fog">Asking for the camera…</p>}
          {cam === 'blocked' && (
            <>
              <p className="max-w-[22rem]">The camera is blocked for this page. Allow it in the browser's site settings, then try again.</p>
              <button className="btn btn-sm" onClick={() => setCam('starting')}>
                Try again
              </button>
            </>
          )}
          {cam === 'missing' && <p className="max-w-[22rem]">No camera found. Paste the code or type the pass number below.</p>}
        </div>
      )}
    </div>
  );
}
