import React from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Icon } from '../icons/Icon';
import { Theme } from '../theme/theme';
import { AppDialogConfig, AppDialogOverlay } from './AppDialog';

interface AppSheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  onBack?: () => void;
  theme: Theme;
  maxHeight: number;
  bottomInset: number;
  keyboardAvoiding?: boolean;
  overlayDialog?: AppDialogConfig | null;
  onDismissDialog?: () => void;
  children: React.ReactNode;
}

export const AppSheet: React.FC<AppSheetProps> = ({
  visible,
  onClose,
  title,
  subtitle,
  onBack,
  theme,
  maxHeight,
  bottomInset,
  keyboardAvoiding = false,
  overlayDialog,
  onDismissDialog,
  children,
}) => {
  const sheetBody = (
    <View style={styles.overlay}>
      <TouchableOpacity
        style={styles.backdropDismiss}
        activeOpacity={1}
        onPress={onClose}
      />
      <View
        style={[
          styles.sheet,
          {
            backgroundColor: theme.surface,
            borderColor: theme.line,
            maxHeight,
            paddingBottom: Math.max(bottomInset, 16),
          },
        ]}
      >
        <View style={styles.handleRow}>
          <View style={[styles.handlePill, { backgroundColor: theme.line }]} />
        </View>

        <View style={[styles.header, { borderBottomColor: theme.line }]}>
          <View style={styles.headerLeft}>
            {onBack ? (
              <TouchableOpacity
                onPress={onBack}
                style={[styles.navIconBtn, { backgroundColor: theme.surface2 }]}
                activeOpacity={0.7}
              >
                <Icon name="arrowLeft" size={18} color={theme.text} />
              </TouchableOpacity>
            ) : null}
            <View style={{ flexShrink: 1 }}>
              <Text style={[styles.title, { color: theme.text }]} numberOfLines={1}>
                {title}
              </Text>
              {subtitle ? (
                <Text style={[styles.subtitle, { color: theme.text2 }]} numberOfLines={1}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
          </View>

          <TouchableOpacity
            onPress={onClose}
            style={[styles.closeBtn, { backgroundColor: theme.surface2 }]}
            activeOpacity={0.7}
          >
            <Icon name="x" size={18} color={theme.text2} />
          </TouchableOpacity>
        </View>

        {children}
      </View>

      {overlayDialog && onDismissDialog ? (
        <AppDialogOverlay
          config={overlayDialog}
          theme={theme}
          onDismiss={onDismissDialog}
        />
      ) : null}
    </View>
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      statusBarTranslucent
      onRequestClose={() => {
        if (overlayDialog && onDismissDialog && overlayDialog.dismissible !== false) {
          onDismissDialog();
          return;
        }
        onClose();
      }}
    >
      {keyboardAvoiding ? (
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}
        >
          {sheetBody}
        </KeyboardAvoidingView>
      ) : (
        sheetBody
      )}
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.68)',
    justifyContent: 'flex-end',
  },
  backdropDismiss: {
    flex: 1,
    width: '100%',
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    overflow: 'hidden',
  },
  handleRow: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 2,
  },
  handlePill: {
    width: 36,
    height: 4,
    borderRadius: 2,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 14,
    borderBottomWidth: 1,
    gap: 12,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  navIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
});
