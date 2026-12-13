import { Alert, Platform } from 'react-native';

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
