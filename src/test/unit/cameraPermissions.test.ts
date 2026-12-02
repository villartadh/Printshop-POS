import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  queryCameraPermission,
  requestCameraAccess,
  subscribeCameraPermission,
} from '../../services/hardwareService.ts';

describe('camera hardware permissions in hardwareService', () => {
  const originalMediaDevices = navigator.mediaDevices;
  const originalPermissions = navigator.permissions;

  afterEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: originalMediaDevices,
    });
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: originalPermissions,
    });
    vi.restoreAllMocks();
  });

  it('returns unsupported when mediaDevices.getUserMedia is unavailable', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: undefined,
    });

    expect(await queryCameraPermission()).toBe('unsupported');
    const result = await requestCameraAccess();
    expect(result.granted).toBe(false);
    expect(result.state).toBe('unsupported');
  });

  it('queries and subscribes to browser camera permission state', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn() },
    });

    const listeners = new Map<string, () => void>();
    const statusObj = {
      state: 'prompt',
      addEventListener: vi.fn((evt: string, cb: () => void) => {
        listeners.set(evt, cb);
      }),
      removeEventListener: vi.fn(),
    };
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {
        query: vi.fn().mockResolvedValue(statusObj),
      },
    });

    expect(await queryCameraPermission()).toBe('prompt');

    const states: string[] = [];
    const unsubscribe = await subscribeCameraPermission((next) => states.push(next));
    expect(states).toEqual(['prompt']);

    statusObj.state = 'granted';
    listeners.get('change')?.();
    expect(states).toEqual(['prompt', 'granted']);

    unsubscribe();
    expect(statusObj.removeEventListener).toHaveBeenCalledTimes(1);
  });

  it('requests camera access, releases tracks cleanly, and enumerates video cameras', async () => {
    const stopTrack = vi.fn();
    const getUserMedia = vi.fn().mockResolvedValue({
      getTracks: () => [{ stop: stopTrack }],
    });
    const enumerateDevices = vi.fn().mockResolvedValue([
      { kind: 'audioinput', deviceId: 'mic-1', label: 'Mic' },
      { kind: 'videoinput', deviceId: 'cam-back', label: 'Rear Camera' },
    ]);

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia, enumerateDevices },
    });

    const res = await requestCameraAccess();
    expect(res.granted).toBe(true);
    expect(res.state).toBe('granted');
    expect(res.devices).toEqual([{ id: 'cam-back', label: 'Rear Camera' }]);
    expect(stopTrack).toHaveBeenCalledTimes(1);
  });

  it('reports denied state cleanly when camera permission is blocked', async () => {
    const deniedErr = new Error('Permission denied by user');
    deniedErr.name = 'NotAllowedError';
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockRejectedValue(deniedErr) },
    });

    const res = await requestCameraAccess();
    expect(res.granted).toBe(false);
    expect(res.state).toBe('denied');
    expect(res.error).toMatch(/permission denied/i);
  });
});
