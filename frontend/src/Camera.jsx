import { useEffect, useRef, useState, useCallback } from 'react';

/** Webcam hook: returns a videoRef to attach to a <video>, device list and error. */
export function useCamera(deviceId, enabled = true) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [devices, setDevices] = useState([]);
  const [error, setError] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    setReady(false);
    setError(null);
    (async () => {
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error('Camera access is not available in this browser context.');
        }
        const constraints = {
          video: deviceId
            ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
          audio: false,
        };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        const v = videoRef.current;
        if (v) {
          v.srcObject = stream;
          try { await v.play(); } catch { /* autoplay race */ }
        }
        setReady(true);
        const list = await navigator.mediaDevices.enumerateDevices();
        if (!cancelled) setDevices(list.filter((d) => d.kind === 'videoinput'));
      } catch (e) {
        if (!cancelled) setError(e.name === 'NotAllowedError' ? 'Camera permission was denied.' : e.message || 'Could not open camera.');
      }
    })();
    return () => {
      cancelled = true;
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [deviceId, enabled]);

  /** Capture current frame as JPEG data URL, scaled to `width`, not mirrored. */
  const capture = useCallback((width = 640, quality = 0.7) => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return null;
    const scale = width / v.videoWidth;
    const c = document.createElement('canvas');
    c.width = width;
    c.height = Math.round(v.videoHeight * scale);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', quality);
  }, []);

  return { videoRef, devices, error, ready, capture };
}
