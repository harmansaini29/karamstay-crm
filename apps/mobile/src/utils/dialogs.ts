import { Alert, Platform } from 'react-native';
import { NoticeType, showNotification } from './notify';

/**
 * Cross-platform confirmation dialog helper.
 * On Web, react-native-web's Alert.alert ignores action buttons, so we fall back
 * to window.confirm cleanly while preserving native Alert.alert on iOS/Android.
 */
export function confirmAction(
  title: string,
  message: string,
  onConfirm: () => void,
  confirmLabel = 'Confirm',
  destructive = false
): void {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    if (window.confirm(`${title}\n\n${message}`)) {
      onConfirm();
    }
    return;
  }

  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    {
      text: confirmLabel,
      style: destructive ? 'destructive' : 'default',
      onPress: onConfirm,
    },
  ]);
}

function inferNoticeType(title: string, message: string): NoticeType {
  const combined = `${title} ${message}`.toLowerCase();
  if (
    combined.includes('fail') ||
    combined.includes('error') ||
    combined.includes('invalid') ||
    combined.includes('unable') ||
    combined.includes('denied') ||
    combined.includes('missing') ||
    combined.includes('wrong')
  ) {
    return 'error';
  }
  if (
    combined.includes('required') ||
    combined.includes('incomplete') ||
    combined.includes('wait') ||
    combined.includes('maintenance') ||
    combined.includes('construction') ||
    combined.includes('warning') ||
    combined.includes('unfilled') ||
    combined.includes('no ')
  ) {
    return 'warning';
  }
  if (
    combined.includes('success') ||
    combined.includes('done') ||
    combined.includes('thank you') ||
    combined.includes('updated') ||
    combined.includes('created') ||
    combined.includes('submitted') ||
    combined.includes('verified') ||
    combined.includes('copied') ||
    combined.includes('saved') ||
    combined.includes('raised') ||
    combined.includes('archived') ||
    combined.includes('deleted') ||
    combined.includes('broadcast')
  ) {
    return 'success';
  }
  return 'info';
}

/**
 * Cross-platform status/error/validation notification helper.
 * Always renders a visible top notification banner on Web, iOS, and Android
 * (instead of react-native-web's silent Alert.alert no-op).
 */
export function notifyAlert(
  title: string,
  message: string,
  options?: { type?: NoticeType; onOk?: () => void; delayMs?: number }
): void {
  const type = options?.type ?? inferNoticeType(title, message);
  showNotification(message, type, title);

  if (options?.onOk) {
    const delay = options.delayMs ?? 1200;
    setTimeout(() => {
      options.onOk?.();
    }, delay);
  }
}
