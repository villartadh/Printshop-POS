import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  ImageUp,
  QrCode,
  RefreshCw,
  ScanBarcode,
  ShieldAlert,
  ShieldCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  queryCameraPermission,
  requestCameraAccess,
  subscribeCameraPermission,
  type CameraPermissionState,
} from '../../services/hardwareService.ts';
import { Button, Select, StatusIndicator } from '../ui/Primitives.tsx';

export const SUPPORTED_BARCODE_FORMATS: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.CODABAR,
  Html5QrcodeSupportedFormats.DATA_MATRIX,
  Html5QrcodeSupportedFormats.PDF_417,
  Html5QrcodeSupportedFormats.AZTEC,
];

interface CameraOption {
  id: string;
  label: string;
}

export interface Html5BarcodeScannerProps {
  active: boolean;
  onScan: (decodedText: string, source: 'camera' | 'file') => void;
  onError?: (message: string) => void;
  onClose?: () => void;
  autoStart?: boolean;
  compact?: boolean;
  title?: string;
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  children?: React.ReactNode;
}

export function playBarcodeBeep(success: boolean) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(success ? 880 : 340, ctx.currentTime);
    if (success) {
      osc.frequency.setValueAtTime(1180, ctx.currentTime + 0.06);
    }
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.16);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 250);
  } catch {
    // Ignore browser autoplay / audio context restrictions
  }
}

export const Html5BarcodeScanner: React.FC<Html5BarcodeScannerProps> = ({
  active,
  onScan,
  onError,
  onClose,
  autoStart = true,
  compact = false,
  title = 'Camera Scanner',
  soundEnabled = true,
  onToggleSound,
  children,
}) => {
  const rawId = useId();
  const scannerRegionId = useMemo(
    () => `html5-barcode-scanner-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`,
    [rawId],
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const isMountedRef = useRef(true);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const onScanRef = useRef(onScan);

  const [cameras, setCameras] = useState<CameraOption[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'starting' | 'active' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [permissionState, setPermissionState] = useState<CameraPermissionState>('prompt');
  const [requestingPermission, setRequestingPermission] = useState(false);
  const [scanningFile, setScanningFile] = useState(false);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    let cleanup = () => {};
    let cancelled = false;

    void queryCameraPermission().then((state) => {
      if (!cancelled && isMountedRef.current) {
        setPermissionState(state);
      }
    });

    void subscribeCameraPermission((nextState) => {
      if (!cancelled && isMountedRef.current) {
        setPermissionState(nextState);
      }
    }).then((unsub) => {
      if (cancelled) {
        unsub();
      } else {
        cleanup = unsub;
      }
    });

    return () => {
      cancelled = true;
      cleanup();
    };
  }, [active]);

  const stopCamera = useCallback(async () => {
    const instance = scannerRef.current;
    if (!instance) {
      if (isMountedRef.current) setCameraStatus('idle');
      return;
    }
    try {
      if (instance.isScanning) {
        await instance.stop();
      }
    } catch {
      // Ignore stop errors if scanner is already idle
    }
    try {
      instance.clear();
    } catch {
      // Ignore DOM clear errors
    }
    if (isMountedRef.current) {
      setCameraStatus('idle');
    }
  }, []);

  const ensureScannerInstance = useCallback(() => {
    if (!scannerRef.current) {
      scannerRef.current = new Html5Qrcode(scannerRegionId, {
        verbose: false,
        formatsToSupport: SUPPORTED_BARCODE_FORMATS,
        useBarCodeDetectorIfSupported: true,
      });
    }
    return scannerRef.current;
  }, [scannerRegionId]);

  const emitScan = useCallback(
    (decodedText: string, source: 'camera' | 'file') => {
      const trimmed = decodedText.trim();
      if (!trimmed) return;
      const now = Date.now();
      if (
        source === 'camera' &&
        lastScanRef.current.code === trimmed &&
        now - lastScanRef.current.at < 1800
      ) {
        return;
      }
      lastScanRef.current = { code: trimmed, at: now };
      onScanRef.current(trimmed, source);
    },
    [],
  );

  const startCamera = useCallback(
    async (preferredCameraId?: string) => {
      if (!active) return;
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraStatus('error');
        setCameraError(
          'Camera access is unavailable in this browser context. Use Image Upload or Manual / USB Barcode Input below.',
        );
        return;
      }

      setCameraStatus('starting');
      setCameraError(null);

      try {
        await stopCamera();
        const instance = ensureScannerInstance();

        let cameraTarget: string | MediaTrackConstraints = { facingMode: 'environment' };
        let activeCamId = preferredCameraId || selectedCameraId;

        try {
          const detected = await Html5Qrcode.getCameras();
          if (isMountedRef.current && detected.length > 0) {
            const mapped = detected.map((cam, idx) => ({
              id: cam.id,
              label: cam.label || `Camera ${idx + 1}`,
            }));
            setCameras(mapped);
            if (!activeCamId || !mapped.some((c) => c.id === activeCamId)) {
              const rearCam = mapped.find((c) => /(back|rear|environment)/i.test(c.label));
              activeCamId = (rearCam ?? mapped[0]).id;
              setSelectedCameraId(activeCamId);
            }
            cameraTarget = activeCamId;
          }
        } catch {
          // Proceed with environment facingMode fallback if enumeration fails before permission
        }

        await instance.start(
          cameraTarget,
          {
            fps: 12,
            qrbox: (viewfinderWidth, viewfinderHeight) => ({
              width: Math.max(180, Math.min(310, Math.floor(viewfinderWidth * 0.82))),
              height: Math.max(100, Math.min(185, Math.floor(viewfinderHeight * 0.62))),
            }),
            aspectRatio: compact ? 16 / 9 : 4 / 3,
          },
          (decodedText) => {
            emitScan(decodedText, 'camera');
          },
          () => {
            // Ignore frame-by-frame decode misses while scanning
          },
        );

        if (isMountedRef.current) {
          setCameraStatus('active');
          setPermissionState('granted');
        }
      } catch (err) {
        if (!isMountedRef.current) return;
        const msg = err instanceof Error ? err.message : 'Unable to start device camera.';
        const isDenied = /Permission|NotAllowed|denied/i.test(msg);
        if (isDenied) {
          setPermissionState('denied');
        }
        setCameraStatus('error');
        setCameraError(
          isDenied
            ? 'Camera permission was denied. Allow camera access in your browser site settings or use Image Upload / Manual Barcode Input.'
            : /NotFound|Requested device not found/i.test(msg)
              ? 'No camera device detected. You can upload a barcode photo or enter a code directly.'
              : msg,
        );
      }
    },
    [active, compact, selectedCameraId, stopCamera, ensureScannerInstance, emitScan],
  );

  const handleRequestCameraPermission = useCallback(async () => {
    setRequestingPermission(true);
    setCameraError(null);
    try {
      const result = await requestCameraAccess();
      if (!isMountedRef.current) return;
      setPermissionState(result.state);
      if (result.devices.length > 0) {
        setCameras(result.devices);
        const rearCam = result.devices.find((c) => /(back|rear|environment)/i.test(c.label));
        const chosen = (rearCam ?? result.devices[0]).id;
        setSelectedCameraId(chosen);
        if (result.granted) {
          await startCamera(chosen);
          return;
        }
      }
      if (result.granted) {
        await startCamera();
      } else if (result.error) {
        setCameraStatus('error');
        setCameraError(result.error);
      }
    } finally {
      if (isMountedRef.current) setRequestingPermission(false);
    }
  }, [startCamera]);

  useEffect(() => {
    if (!active) {
      void stopCamera();
      scannerRef.current = null;
      return;
    }

    lastScanRef.current = { code: '', at: 0 };

    if (!autoStart) return;

    const timer = window.setTimeout(() => {
      void startCamera();
    }, 120);

    return () => {
      window.clearTimeout(timer);
      void stopCamera();
      scannerRef.current = null;
    };
    // Intentionally manage camera lifecycle on active/autoStart changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, autoStart]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setScanningFile(true);
    try {
      const wasActive = cameraStatus === 'active';
      if (wasActive) {
        await stopCamera();
      }
      const instance = ensureScannerInstance();
      const result = await instance.scanFileV2(file, false);
      emitScan(result.decodedText, 'file');
      if (wasActive) {
        void startCamera();
      }
    } catch {
      onError?.('No readable barcode or QR code was found in that image.');
      if (soundEnabled) playBarcodeBeep(false);
    } finally {
      if (isMountedRef.current) setScanningFile(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ScanBarcode className="w-4 h-4 text-[var(--pos-primary)] shrink-0" />
          <span className="text-sm font-semibold text-[var(--pos-text)] truncate">{title}</span>
          <StatusIndicator
            tone={
              cameraStatus === 'active'
                ? 'success'
                : cameraStatus === 'starting'
                  ? 'warning'
                  : cameraStatus === 'error'
                    ? 'error'
                    : 'neutral'
            }
            label={
              cameraStatus === 'active'
                ? 'Live'
                : cameraStatus === 'starting'
                  ? 'Starting...'
                  : cameraStatus === 'error'
                    ? 'Unavailable'
                    : 'Paused'
            }
          />
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onToggleSound && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={soundEnabled ? 'Mute scan sound' : 'Enable scan sound'}
              onClick={onToggleSound}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </Button>
          )}
          {cameraStatus === 'active' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void stopCamera()}
            >
              <CameraOff className="w-3.5 h-3.5" />
              Stop Camera
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              loading={cameraStatus === 'starting'}
              onClick={() => void startCamera()}
            >
              <Camera className="w-3.5 h-3.5" />
              Start Camera
            </Button>
          )}
          {onClose && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Close barcode scanner"
              onClick={() => {
                void stopCamera();
                onClose();
              }}
            >
              <X className="w-3.5 h-3.5" />
            </Button>
          )}
        </div>
      </div>

      {cameras.length > 1 && (
        <Select
          label="Camera Source"
          value={selectedCameraId}
          onChange={(e) => {
            const nextId = e.target.value;
            setSelectedCameraId(nextId);
            if (cameraStatus === 'active') {
              void startCamera(nextId);
            }
          }}
          options={cameras.map((cam) => ({
            value: cam.id,
            label: cam.label,
          }))}
        />
      )}

      {/* Video mount region */}
      <div
        style={{ borderRadius: 'var(--pos-radius)' }}
        className={`relative w-full ${
          compact ? 'aspect-[16/9] max-h-52' : 'aspect-[4/3]'
        } bg-slate-950 border border-[var(--pos-border)] overflow-hidden flex items-center justify-center`}
      >
        <div
          id={scannerRegionId}
          className="w-full h-full [&>video]:w-full [&>video]:h-full [&>video]:object-cover"
        />

        {cameraStatus !== 'active' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4 bg-slate-950/90 text-slate-200 space-y-2.5">
            <QrCode className="w-7 h-7 text-slate-400" />
            <div className="text-xs font-semibold">
              {cameraStatus === 'starting'
                ? 'Initializing device camera...'
                : permissionState === 'denied'
                  ? 'Camera Permission Blocked'
                  : cameraStatus === 'error'
                    ? 'Camera Unavailable'
                    : 'Camera Stopped'}
            </div>
            <p className="text-[11px] text-slate-400 max-w-xs leading-relaxed">
              {cameraError ||
                (permissionState === 'denied'
                  ? 'Camera permission is blocked in browser settings. Enable Camera permission for this site, then tap Retry Camera.'
                  : 'Point your camera at a product barcode (EAN-13 / UPC-A / Code 128) or QR label to capture it automatically.')}
            </p>
            {cameraStatus !== 'starting' && (
              <div className="flex flex-wrap items-center justify-center gap-2">
                {(permissionState === 'prompt' || permissionState === 'denied') &&
                  typeof navigator !== 'undefined' &&
                  Boolean(navigator.mediaDevices?.getUserMedia) && (
                    <Button
                      type="button"
                      size="sm"
                      loading={requestingPermission}
                      onClick={() => void handleRequestCameraPermission()}
                    >
                      <Camera className="w-3.5 h-3.5" />
                      Allow Camera Access
                    </Button>
                  )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void startCamera()}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {cameraStatus === 'error' ? 'Retry Camera' : 'Resume Camera'}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--pos-text-muted)]">
        <span className="inline-flex items-center gap-1.5">
          {permissionState === 'granted' ? (
            <ShieldCheck className="w-3.5 h-3.5 text-[#16A34A]" />
          ) : (
            <ShieldAlert
              className={`w-3.5 h-3.5 ${
                permissionState === 'denied' ? 'text-[#DC2626]' : 'text-[#D97706]'
              }`}
            />
          )}
          <span>
            {permissionState === 'granted'
              ? 'Camera hardware permission granted'
              : permissionState === 'denied'
                ? 'Camera permission blocked — allow in browser settings'
                : permissionState === 'unsupported'
                  ? 'Camera hardware unavailable in this browser'
                  : 'Camera permission prompt ready'}
          </span>
        </span>
        {cameras.length > 0 && (
          <span className="font-mono-num">{cameras.length} camera(s) detected</span>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          aria-label="Upload barcode image"
          className="hidden"
          onChange={(e) => void handleFileUpload(e)}
        />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          loading={scanningFile}
          onClick={() => fileInputRef.current?.click()}
        >
          <ImageUp className="w-3.5 h-3.5" />
          Scan Barcode / QR from Image
        </Button>
        <span className="text-[11px] text-[var(--pos-text-muted)]">
          Supports EAN-13, UPC-A, Code 128 &amp; QR
        </span>
      </div>

      {children}
    </div>
  );
};
