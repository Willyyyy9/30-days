import { Injectable, signal } from '@angular/core';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Whether the atlas is cached for offline use, and the browser's offer to install it. */
@Injectable({ providedIn: 'root' })
export class Installer {
  readonly offlineReady = signal(false);
  readonly canInstall = signal(false);
  private prompt: InstallPromptEvent | null = null;

  constructor() {
    if (typeof window === 'undefined') return;
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.prompt = e as InstallPromptEvent;
      this.canInstall.set(true);
    });
    window.addEventListener('appinstalled', () => this.canInstall.set(false));
    navigator.serviceWorker?.ready.then(() => this.offlineReady.set(true)).catch(() => undefined);
  }

  async install(): Promise<void> {
    const p = this.prompt;
    if (!p) return;
    this.prompt = null;
    this.canInstall.set(false);
    await p.prompt();
  }
}
