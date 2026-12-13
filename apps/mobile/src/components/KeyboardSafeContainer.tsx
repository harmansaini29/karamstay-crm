import React, { useEffect, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  KeyboardAvoidingViewProps,
  Modal,
  Platform,
  StyleProp,
  StyleSheet,
  TouchableWithoutFeedback,
  View,
  ViewStyle,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface KeyboardSafeViewProps extends Omit<KeyboardAvoidingViewProps, 'behavior'> {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Extra vertical offset beyond default platform handling (e.g. fixed headers). */
  keyboardVerticalOffset?: number;
}

/**
 * Cross-platform KeyboardAvoidingView wrapper.
 * - iOS & Android: uses `padding` so inputs and CTA buttons stay above the keyboard
 *   both on edge-to-edge Android 15+ devices and inside native Modals.
 * - Web: leaves layout resizing to browser viewport scrolling.
 */
export const KeyboardSafeView: React.FC<KeyboardSafeViewProps> = ({
  children,
  style,
  keyboardVerticalOffset = 0,
  enabled = true,
  ...rest
}) => {
  const behavior: KeyboardAvoidingViewProps['behavior'] =
    Platform.OS === 'web' ? undefined : 'padding';

  return (
    <KeyboardAvoidingView
      behavior={behavior}
      keyboardVerticalOffset={keyboardVerticalOffset}
      enabled={enabled}
      style={[styles.flex, style]}
      {...rest}
    >
      {children}
    </KeyboardAvoidingView>
  );
};

interface KeyboardSafeModalProps {
  visible: boolean;
  onRequestClose: () => void;
  children: React.ReactNode;
  variant?: 'sheet' | 'dialog';
  animationType?: 'none' | 'slide' | 'fade';
  maxWidth?: number;
  overlayStyle?: StyleProp<ViewStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  /** Dismiss modal when tapping backdrop (defaults to false to prevent accidental loss). */
  dismissOnBackdropPress?: boolean;
}

/**
 * Responsive, keyboard-aware Modal wrapper for both bottom sheets and centered dialogs.
 * Prevents modal content/inputs/actions from sliding behind the soft keyboard on Android/iOS
 * and constrains width cleanly on tablets and desktop web.
 */
export const KeyboardSafeModal: React.FC<KeyboardSafeModalProps> = ({
  visible,
  onRequestClose,
  children,
  variant = 'sheet',
  animationType = variant === 'sheet' ? 'slide' : 'fade',
  maxWidth,
  overlayStyle,
  containerStyle,
  dismissOnBackdropPress = false,
}) => {
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    if (!visible || Platform.OS === 'web') {
      setKeyboardHeight(0);
      return;
    }

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      setKeyboardHeight(e.endCoordinates?.height || 0);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [visible]);

  const resolvedMaxWidth = maxWidth ?? (variant === 'sheet' ? 600 : 440);
  const topSpace = Math.max(insets.top, 16) + 12;
  const availableHeight = Math.max(
    240,
    windowHeight - keyboardHeight - topSpace - (variant === 'dialog' ? 24 : 0)
  );
  const maxModalHeight = Math.min(
    availableHeight,
    variant === 'sheet' ? windowHeight * 0.9 : windowHeight * 0.88
  );

  const content = (
    <KeyboardSafeView
      style={[
        styles.modalKav,
        variant === 'sheet' ? styles.sheetOverlay : styles.dialogAlign,
      ]}
    >
      <View
        style={[
          styles.innerWrap,
          {
            maxWidth: resolvedMaxWidth,
            maxHeight: maxModalHeight,
          },
          containerStyle,
        ]}
      >
        {children}
      </View>
    </KeyboardSafeView>
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType={animationType}
      statusBarTranslucent
      onRequestClose={onRequestClose}
    >
      <View
        style={[
          styles.overlay,
          variant === 'sheet' ? styles.sheetOverlay : styles.dialogOverlay,
          overlayStyle,
        ]}
      >
        {dismissOnBackdropPress ? (
          <TouchableWithoutFeedback onPress={onRequestClose}>
            <View style={StyleSheet.absoluteFill} />
          </TouchableWithoutFeedback>
        ) : null}
        {content}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  sheetOverlay: {
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  dialogOverlay: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  dialogAlign: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalKav: {
    width: '100%',
    flex: 1,
    alignItems: 'center',
  },
  innerWrap: {
    width: '100%',
    alignSelf: 'center',
  },
});
