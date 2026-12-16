/** JS side of FocusGuardPlugin.java: pausing chosen apps on Android while a focus timer runs. */
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface FocusGuardStartOptions {
  /** Package names to pause. */
  apps: string[];
  /** No "Open anyway" button until focus ends. */
  firm: boolean;
  /** The line under the title on the pause screen. */
  message: string;
  /** Epoch ms when the service stops on its own (a countdown that ends while the app sleeps). 0 = only when told. */
  until: number;
  /** Minutes an "Open anyway" lets that app through. */
  grace: number;
}

export interface FocusGuardPlugin {
  permissions(): Promise<{ usage: boolean; overlay: boolean }>;
  openSettings(options: { which: 'usage' | 'overlay' | 'appinfo' }): Promise<void>;
  listApps(): Promise<{ apps: Array<{ id: string; label: string; icon?: string }> }>;
  start(options: FocusGuardStartOptions): Promise<void>;
  stop(): Promise<void>;
  takeEvents(): Promise<{ events: Array<{ ts: number; app: string; label: string; choice: 'back' | 'anyway' | 'left' }> }>;
  addListener(event: 'detour', cb: () => void): Promise<PluginListenerHandle>;
}

export const FocusGuard = registerPlugin<FocusGuardPlugin>('FocusGuard');
