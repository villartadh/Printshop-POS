export type CameraPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

export interface CameraPermissionRequestResult {
  granted: boolean;
  state: CameraPermissionState;
  devices: Array<{ id: string; label: string }>;
  error?: string;
}

export interface HardwareCapabilityReport {
  browserPrintSupported: boolean;
  webSerialSupported: boolean;
  webUsbSupported: boolean;
  webBluetoothSupported: boolean;
  cameraSupported: boolean;
  cameraPermissionApiSupported: boolean;
  barcodeDetectorSupported: boolean;
}

export function detectHardwareCapabilities(): HardwareCapabilityReport {
  const nav = typeof navigator !== 'undefined' ? (navigator as unknown as Record<string, unknown>) : {};
  const win = typeof window !== 'undefined' ? (window as unknown as Record<string, unknown>) : {};

  return {
    browserPrintSupported: typeof window !== 'undefined' && typeof window.print === 'function',
    webSerialSupported: 'serial' in nav,
    webUsbSupported: 'usb' in nav,
    webBluetoothSupported: 'bluetooth' in nav,
    cameraSupported:
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function'),
    cameraPermissionApiSupported:
      typeof navigator !== 'undefined' &&
      Boolean(navigator.permissions && typeof navigator.permissions.query === 'function'),
    barcodeDetectorSupported: 'BarcodeDetector' in win,
  };
}

function normalizePermissionState(state: string | undefined): CameraPermissionState {
  if (state === 'granted' || state === 'denied' || state === 'prompt') {
    return state;
  }
  return 'prompt';
}

export async function queryCameraPermission(): Promise<CameraPermissionState> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    return 'unsupported';
  }
  if (!navigator.permissions || typeof navigator.permissions.query !== 'function') {
    return 'prompt';
  }
  try {
    const status = await navigator.permissions.query({ name: 'camera' as PermissionName });
    return normalizePermissionState(status?.state);
  } catch {
    return 'prompt';
  }
}

export async function subscribeCameraPermission(
  onChange: (state: CameraPermissionState) => void,
): Promise<() => void> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    onChange('unsupported');
    return () => {};
  }
  if (!navigator.permissions || typeof navigator.permissions.query !== 'function') {
    onChange('prompt');
    return () => {};
  }

  try {
    const status = await navigator.permissions.query({ name: 'camera' as PermissionName });
    onChange(normalizePermissionState(status?.state));
    const listener = () => {
      onChange(normalizePermissionState(status?.state));
    };
    if (typeof status.addEventListener === 'function') {
      status.addEventListener('change', listener);
      return () => status.removeEventListener('change', listener);
    }
    status.onchange = listener;
    return () => {
      if (status.onchange === listener) {
        status.onchange = null;
      }
    };
  } catch {
    onChange('prompt');
    return () => {};
  }
}

export async function requestCameraAccess(): Promise<CameraPermissionRequestResult> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    return {
      granted: false,
      state: 'unsupported',
      devices: [],
      error: 'Camera hardware API is unavailable in this browser or context (requires HTTPS or localhost).',
    };
  }

  let stream: MediaStream | null = null;
  try {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
    } catch (firstErr) {
      const name = firstErr instanceof Error ? firstErr.name : '';
      if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      } else {
        throw firstErr;
      }
    }

    if (stream && typeof stream.getTracks === 'function') {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track cleanup errors
        }
      });
    }

    let devices: Array<{ id: string; label: string }> = [];
    if (typeof navigator.mediaDevices.enumerateDevices === 'function') {
      try {
        const all = await navigator.mediaDevices.enumerateDevices();
        devices = all
          .filter((d) => d.kind === 'videoinput')
          .map((d, idx) => ({
            id: d.deviceId,
            label: d.label || `Camera ${idx + 1}`,
          }));
      } catch {
        devices = [];
      }
    }

    return {
      granted: true,
      state: 'granted',
      devices,
    };
  } catch (err) {
    const errName = err instanceof Error ? err.name : '';
    const errMsg = err instanceof Error ? err.message : 'Unable to access camera hardware.';
    const isDenied =
      errName === 'NotAllowedError' ||
      errName === 'PermissionDeniedError' ||
      /Permission|NotAllowed|denied/i.test(errMsg);
    const isNotFound =
      errName === 'NotFoundError' ||
      errName === 'DevicesNotFoundError' ||
      /NotFound|Requested device not found/i.test(errMsg);

    return {
      granted: false,
      state: isDenied ? 'denied' : 'prompt',
      devices: [],
      error: isDenied
        ? 'Camera permission denied. Allow camera access in your browser site permissions and retry.'
        : isNotFound
          ? 'No camera hardware device was detected on this device.'
          : errMsg,
    };
  }
}

export async function requestUsbPrinterDevice(): Promise<{ name: string; vendorId: number; productId: number } | null> {
  const nav = navigator as unknown as {
    usb?: { requestDevice: (opts: { filters: unknown[] }) => Promise<{ productName?: string; vendorId: number; productId: number }> };
  };
  if (!nav.usb) {
    throw new Error('WebUSB is not supported in this browser or context.');
  }
  const device = await nav.usb.requestDevice({ filters: [] });
  return {
    name: device.productName || 'USB Device',
    vendorId: device.vendorId,
    productId: device.productId,
  };
}

export async function requestSerialPrinterPort(): Promise<{ info: string }> {
  const nav = navigator as unknown as {
    serial?: { requestPort: () => Promise<{ getInfo: () => { usbVendorId?: number; usbProductId?: number } }> };
  };
  if (!nav.serial) {
    throw new Error('Web Serial API is not supported in this browser.');
  }
  const port = await nav.serial.requestPort();
  const info = port.getInfo();
  return {
    info: info.usbVendorId
      ? `USB Serial (${info.usbVendorId}:${info.usbProductId || '0'})`
      : 'Serial Port Selected',
  };
}

export async function requestBluetoothDevice(): Promise<{ name: string; id: string }> {
  const nav = navigator as unknown as {
    bluetooth?: {
      requestDevice: (opts: { acceptAllDevices: boolean }) => Promise<{ name?: string; id: string }>;
    };
  };
  if (!nav.bluetooth) {
    throw new Error('Web Bluetooth is not supported in this browser.');
  }
  const device = await nav.bluetooth.requestDevice({ acceptAllDevices: true });
  return {
    name: device.name || 'Bluetooth Peripheral',
    id: device.id,
  };
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (val: string | number) => {
    const str = String(val ?? '');
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
