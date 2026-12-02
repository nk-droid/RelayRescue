import {
  context,
  getWebViewMode,
  navigateTo,
  requestExpandedMode,
  showToast,
} from '@devvit/web/client';
import { isRecord } from '../shared/core/serialization.ts';

/** Reddit's client features, each safe to call when it is unavailable. */

const attempt = <T>(task: () => T, fallback: T): T => {
  try {
    return task();
  } catch {
    return fallback;
  }
};

export const postData = (): Record<string, unknown> | null => {
  const data: unknown = attempt(() => context?.postData, undefined);
  return isRecord(data) ? data : null;
};

export const isExpanded = (): boolean =>
  attempt(() => getWebViewMode() === 'expanded', true);

/**
 * RR-POST-005: called synchronously from a trusted click, before any
 * network request, so the gesture is never lost.
 */
export const openGame = (event: MouseEvent): void => {
  try {
    requestExpandedMode(event, 'game');
  } catch {
    window.location.href = 'game.html';
  }
};

export const toast = (text: string): void => {
  attempt(() => showToast(text), undefined);
};

/** Supported navigation only (RR-POST-012); never a guessed URL. */
export const openUrl = (url: string): void => {
  attempt(() => navigateTo(url), undefined);
};

export const copyText = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const copied = attempt(() => document.execCommand('copy'), false);
    area.remove();
    return copied;
  }
};
