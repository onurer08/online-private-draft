import type { OpdApi } from '../preload/index';

declare global {
  interface Window {
    opdApi: OpdApi;
  }
}

export {};
