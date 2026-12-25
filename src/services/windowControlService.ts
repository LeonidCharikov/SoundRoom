interface TauriInternals {
  invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

function getTauriInvoke(): TauriInternals['invoke'] | null {
  if (typeof window === 'undefined') return null;
  const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals })
    .__TAURI_INTERNALS__;
  return typeof internals?.invoke === 'function' ? internals.invoke : null;
}

export function isDesktopWindow(): boolean {
  return getTauriInvoke() !== null;
}

export async function minimizeWindow(): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  try {
    await invoke('window_minimize');
  } catch {
    // Ignore outside desktop runtime
  }
}

export async function toggleMaximizeWindow(): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      const maximized = await invoke<boolean>('window_toggle_maximize');
      return Boolean(maximized);
    } catch {
      return false;
    }
  }

  // Web preview fallback: toggle fullscreen cleanly
  if (typeof document !== 'undefined') {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        return true;
      }
      await document.exitFullscreen();
      return false;
    } catch {
      return false;
    }
  }
  return false;
}

export async function isWindowMaximized(): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      const maximized = await invoke<boolean>('window_is_maximized');
      return Boolean(maximized);
    } catch {
      return false;
    }
  }
  return typeof document !== 'undefined' && Boolean(document.fullscreenElement);
}

export async function closeWindow(): Promise<void> {
  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      await invoke('window_close');
    } catch {
      // Ignore outside desktop runtime
    }
    return;
  }

  if (typeof window !== 'undefined') {
    try {
      window.close();
    } catch {
      // Ignore browser tab close restrictions
    }
  }
}
