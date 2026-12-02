import React, { useEffect, useState } from 'react';
import { Bluetooth, Camera, Printer, RefreshCw, Usb } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import {
  detectHardwareCapabilities,
  queryCameraPermission,
  requestBluetoothDevice,
  requestCameraAccess,
  requestSerialPrinterPort,
  requestUsbPrinterDevice,
  subscribeCameraPermission,
  type CameraPermissionState,
} from '../../services/hardwareService.ts';
import { appendDiagnosticLog, getDiagnosticLogs } from '../../services/offlineDb.ts';
import type { DiagnosticLogEntry } from '../../shared/types.ts';
import { Button, Card, StatusIndicator } from '../../components/ui/Primitives.tsx';
import { ReceiptModal } from '../receipts/ReceiptModal.tsx';

interface PairedDevice {
  type: 'USB' | 'Serial' | 'Bluetooth';
  name: string;
  detail: string;
  connectedAt: string;
}

export const DevicesModule: React.FC = () => {
  const { transactions, auditLogs, notify } = useApp();
  const caps = detectHardwareCapabilities();

  const [pairedDevices, setPairedDevices] = useState<PairedDevice[]>([]);
  const [diagLogs, setDiagLogs] = useState<DiagnosticLogEntry[]>([]);
  const [testPrintOpen, setTestPrintOpen] = useState(false);
  const [cameraPermission, setCameraPermission] = useState<CameraPermissionState>(
    caps.cameraSupported ? 'prompt' : 'unsupported',
  );
  const [testingCamera, setTestingCamera] = useState(false);

  const loadLogs = async () => {
    setDiagLogs(await getDiagnosticLogs());
  };

  useEffect(() => {
    void loadLogs();
    let unsub = () => {};
    let cancelled = false;

    void queryCameraPermission().then((state) => {
      if (!cancelled) setCameraPermission(state);
    });
    void subscribeCameraPermission((state) => {
      if (!cancelled) setCameraPermission(state);
    }).then((cleanup) => {
      if (cancelled) cleanup();
      else unsub = cleanup;
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  const handleUsb = async () => {
    try {
      const dev = await requestUsbPrinterDevice();
      if (dev) {
        setPairedDevices((prev) => [
          ...prev,
          {
            type: 'USB',
            name: dev.name,
            detail: `VID ${dev.vendorId} · PID ${dev.productId}`,
            connectedAt: new Date().toISOString(),
          },
        ]);
        await appendDiagnosticLog({
          level: 'info',
          category: 'hardware',
          message: `Paired USB device: ${dev.name}`,
        });
        notify(`Authorized USB device: ${dev.name}`, 'success');
        void loadLogs();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'USB pairing cancelled or unsupported';
      await appendDiagnosticLog({ level: 'warn', category: 'hardware', message: msg });
      notify(msg, 'error');
      void loadLogs();
    }
  };

  const handleSerial = async () => {
    try {
      const port = await requestSerialPrinterPort();
      setPairedDevices((prev) => [
        ...prev,
        {
          type: 'Serial',
          name: 'Serial Thermal Printer',
          detail: port.info,
          connectedAt: new Date().toISOString(),
        },
      ]);
      await appendDiagnosticLog({
        level: 'info',
        category: 'hardware',
        message: `Authorized serial port: ${port.info}`,
      });
      notify('Serial port authorized.', 'success');
      void loadLogs();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Serial port pairing cancelled';
      await appendDiagnosticLog({ level: 'warn', category: 'hardware', message: msg });
      notify(msg, 'error');
      void loadLogs();
    }
  };

  const handleBluetooth = async () => {
    try {
      const dev = await requestBluetoothDevice();
      setPairedDevices((prev) => [
        ...prev,
        {
          type: 'Bluetooth',
          name: dev.name,
          detail: dev.id,
          connectedAt: new Date().toISOString(),
        },
      ]);
      await appendDiagnosticLog({
        level: 'info',
        category: 'hardware',
        message: `Paired Bluetooth peripheral: ${dev.name}`,
      });
      notify(`Paired Bluetooth device: ${dev.name}`, 'success');
      void loadLogs();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Bluetooth pairing cancelled';
      await appendDiagnosticLog({ level: 'warn', category: 'hardware', message: msg });
      notify(msg, 'error');
      void loadLogs();
    }
  };

  const handleTestCamera = async () => {
    setTestingCamera(true);
    try {
      const result = await requestCameraAccess();
      setCameraPermission(result.state);
      if (result.granted) {
        const devCount = result.devices.length;
        await appendDiagnosticLog({
          level: 'info',
          category: 'hardware',
          message: `Camera permission granted (${devCount} camera device${devCount === 1 ? '' : 's'} ready)`,
        });
        notify(
          devCount > 0
            ? `Camera access granted (${devCount} camera${devCount === 1 ? '' : 's'} detected).`
            : 'Camera access granted.',
          'success',
        );
      } else {
        await appendDiagnosticLog({
          level: 'warn',
          category: 'hardware',
          message: result.error || 'Camera permission denied or unavailable.',
        });
        notify(result.error || 'Unable to access camera.', 'error');
      }
      void loadLogs();
    } finally {
      setTestingCamera(false);
    }
  };

  const sampleTxn = transactions[0] || null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[var(--pos-text)]">
            Printers, Devices & Diagnostics
          </h1>
          <p className="text-xs text-[var(--pos-text-muted)]">
            Inspect actual browser hardware capabilities, pair local peripherals, and run print tests
          </p>
        </div>
        <Button
          size="sm"
          disabled={!sampleTxn}
          onClick={() => setTestPrintOpen(true)}
        >
          <Printer className="w-4 h-4" />
          Open Test Print Preview
        </Button>
      </div>

      {/* Real Capability Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <Card className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">System / Thermal Print</span>
            <StatusIndicator
              tone={caps.browserPrintSupported ? 'success' : 'error'}
              label={caps.browserPrintSupported ? 'Available' : 'Unavailable'}
            />
          </div>
          <p className="text-xs text-[var(--pos-text-muted)]">
            Prints 58mm, 80mm, A4, and Letter receipts via OS printer spooler.
          </p>
        </Card>

        <Card className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">USB / Serial Thermal</span>
            <StatusIndicator
              tone={caps.webUsbSupported || caps.webSerialSupported ? 'info' : 'neutral'}
              label={
                caps.webUsbSupported || caps.webSerialSupported ? 'Supported' : 'Not Supported'
              }
            />
          </div>
          <p className="text-xs text-[var(--pos-text-muted)]">
            Direct ESC/POS USB & COM/Serial printer authorization in Chromium browsers.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              variant="outline"
              size="sm"
              disabled={!caps.webUsbSupported}
              onClick={() => void handleUsb()}
            >
              <Usb className="w-3.5 h-3.5" />
              Pair USB
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!caps.webSerialSupported}
              onClick={() => void handleSerial()}
            >
              Pair Serial
            </Button>
          </div>
        </Card>

        <Card className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">Camera &amp; Barcode Scanner</span>
            <StatusIndicator
              tone={
                cameraPermission === 'granted'
                  ? 'success'
                  : cameraPermission === 'denied'
                    ? 'error'
                    : caps.cameraSupported
                      ? 'warning'
                      : 'neutral'
              }
              label={
                cameraPermission === 'granted'
                  ? 'Permission Granted'
                  : cameraPermission === 'denied'
                    ? 'Blocked'
                    : caps.cameraSupported
                      ? 'Needs Permission'
                      : 'Unavailable'
              }
            />
          </div>
          <p className="text-xs text-[var(--pos-text-muted)]">
            BarcodeDetector: {caps.barcodeDetectorSupported ? 'Native' : 'Keyboard / Html5Qrcode'} · Web Bluetooth:{' '}
            {caps.webBluetoothSupported ? 'Available' : 'Unavailable'}
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              variant="outline"
              size="sm"
              loading={testingCamera}
              disabled={!caps.cameraSupported}
              onClick={() => void handleTestCamera()}
            >
              <Camera className="w-3.5 h-3.5" />
              {cameraPermission === 'granted' ? 'Verify Camera' : 'Allow Camera'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!caps.webBluetoothSupported}
              onClick={() => void handleBluetooth()}
            >
              <Bluetooth className="w-3.5 h-3.5" />
              Pair Bluetooth
            </Button>
          </div>
        </Card>
      </div>

      {/* Authorized Peripherals in Session */}
      <Card className="space-y-3">
        <h2 className="text-sm font-semibold">Authorized Peripherals (This Session)</h2>
        {pairedDevices.length === 0 ? (
          <p className="text-xs text-[var(--pos-text-muted)]">
            No direct USB, Serial, or Bluetooth devices paired yet. Standard OS/browser printers are available through Print Document.
          </p>
        ) : (
          <div className="divide-y divide-[var(--pos-border)]">
            {pairedDevices.map((d, idx) => (
              <div key={idx} className="py-2 flex items-center justify-between text-xs">
                <div>
                  <span className="font-semibold">{d.name}</span>
                  <span className="text-[var(--pos-text-muted)] ml-2">
                    · {d.type} · {d.detail}
                  </span>
                </div>
                <StatusIndicator tone="success" label="Authorized" />
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Diagnostic & Audit Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Device & Sync Diagnostic Logs</h2>
            <Button variant="ghost" size="sm" onClick={() => void loadLogs()}>
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </Button>
          </div>
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {diagLogs.length === 0 ? (
              <p className="text-xs text-[var(--pos-text-muted)]">No diagnostic events logged.</p>
            ) : (
              diagLogs.map((log) => (
                <div
                  key={log.id}
                  className="text-xs py-1.5 border-b border-[var(--pos-border)] last:border-0"
                >
                  <div className="flex justify-between text-[var(--pos-text-muted)]">
                    <span className="uppercase font-semibold">{log.category}</span>
                    <span>{new Date(log.timestamp).toLocaleTimeString()}</span>
                  </div>
                  <div className="text-[var(--pos-text)] mt-0.5">{log.message}</div>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card className="space-y-3">
          <h2 className="text-sm font-semibold">Security & Transaction Audit Trail</h2>
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {auditLogs.slice(0, 20).map((a) => (
              <div
                key={a.id}
                className="text-xs py-1.5 border-b border-[var(--pos-border)] last:border-0"
              >
                <div className="flex justify-between text-[var(--pos-text-muted)]">
                  <span className="font-semibold">{a.action}</span>
                  <span>
                    {a.actorName} · {new Date(a.createdAt).toLocaleString()}
                  </span>
                </div>
                <div className="text-[var(--pos-text)] mt-0.5">{a.summary}</div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <ReceiptModal
        open={testPrintOpen}
        onClose={() => setTestPrintOpen(false)}
        transaction={sampleTxn}
      />
    </div>
  );
};
