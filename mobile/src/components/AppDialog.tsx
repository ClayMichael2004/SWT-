import React from 'react';
import {
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Icon, IconName } from '../icons/Icon';
import { Theme } from '../theme/theme';

export interface AppDialogAction {
  label: string;
  variant?: 'primary' | 'secondary' | 'danger';
  onPress?: () => void | Promise<void>;
}

export interface AppDialogConfig {
  title: string;
  message: string;
  tone?: 'info' | 'success' | 'warning' | 'danger';
  icon?: IconName;
  dismissible?: boolean;
  actions: AppDialogAction[];
}

interface AppDialogProps {
  config: AppDialogConfig | null;
  theme: Theme;
  onDismiss: () => void;
}

const TONE_PALETTE = {
  info: { color: '#00e599', bg: 'rgba(0,229,153,0.14)', defaultIcon: 'shield' as IconName },
  success: { color: '#00e599', bg: 'rgba(0,229,153,0.14)', defaultIcon: 'check' as IconName },
  warning: { color: '#f59e0b', bg: 'rgba(245,158,11,0.14)', defaultIcon: 'bell' as IconName },
  danger: { color: '#ef4444', bg: 'rgba(239,68,68,0.12)', defaultIcon: 'trash' as IconName },
};

const AppDialogCard: React.FC<{
  config: AppDialogConfig;
  theme: Theme;
  onDismiss: () => void;
}> = ({ config, theme, onDismiss }) => {
  const palette = TONE_PALETTE[config.tone || 'info'];
  const iconName = config.icon || palette.defaultIcon;
  const actions =
    config.actions.length > 0
      ? config.actions
      : [{ label: 'OK', variant: 'primary' as const }];

  const canSideBySide =
    actions.length === 2 && actions.every((a) => a.label.length <= 14);

  const handleAction = (action: AppDialogAction) => {
    onDismiss();
    if (action.onPress) {
      Promise.resolve(action.onPress()).catch(() => {});
    }
  };

  return (
    <View style={styles.overlay}>
      <TouchableOpacity
        style={StyleSheet.absoluteFill}
        activeOpacity={1}
        onPress={() => {
          if (config.dismissible !== false) onDismiss();
        }}
      />
      <View
        style={[
          styles.card,
          { backgroundColor: theme.surface, borderColor: theme.line },
        ]}
      >
        <View style={[styles.iconWrap, { backgroundColor: palette.bg }]}>
          <Icon name={iconName} size={24} color={palette.color} />
        </View>

        <Text style={[styles.title, { color: theme.text }]}>{config.title}</Text>
        <Text style={[styles.message, { color: theme.text2 }]}>{config.message}</Text>

        <View
          style={[
            styles.actionsWrap,
            canSideBySide && styles.actionsRow,
          ]}
        >
          {actions.map((action, idx) => {
            const variant = action.variant || 'secondary';
            const isPrimary = variant === 'primary';
            const isDanger = variant === 'danger';

            return (
              <TouchableOpacity
                key={`${action.label}_${idx}`}
                style={[
                  styles.btn,
                  canSideBySide && { flex: 1 },
                  isPrimary
                    ? { backgroundColor: theme.accent, borderColor: theme.accent }
                    : isDanger
                    ? {
                        backgroundColor: 'rgba(239,68,68,0.12)',
                        borderColor: 'rgba(239,68,68,0.45)',
                      }
                    : { backgroundColor: theme.surface2, borderColor: theme.line },
                ]}
                onPress={() => handleAction(action)}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.btnText,
                    {
                      color: isPrimary
                        ? theme.accentText
                        : isDanger
                        ? '#ef4444'
                        : theme.text,
                    },
                  ]}
                >
                  {action.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </View>
  );
};

// In-sheet overlay layer so confirmations inside bottom sheets always sit cleanly above sheet content on Android.
export const AppDialogOverlay: React.FC<AppDialogProps> = ({
  config,
  theme,
  onDismiss,
}) => {
  if (!config) return null;
  return (
    <View style={styles.absoluteLayer}>
      <AppDialogCard config={config} theme={theme} onDismiss={onDismiss} />
    </View>
  );
};

// Standalone root modal dialog when no bottom sheet is open.
export const AppDialogModal: React.FC<AppDialogProps> = ({
  config,
  theme,
  onDismiss,
}) => {
  return (
    <Modal
      visible={config !== null}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={() => {
        if (config?.dismissible !== false) onDismiss();
      }}
    >
      {config ? (
        <AppDialogCard config={config} theme={theme} onDismiss={onDismiss} />
      ) : null}
    </Modal>
  );
};

const styles = StyleSheet.create({
  absoluteLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 100,
    elevation: 24,
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.68)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 22,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
  },
  iconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    textAlign: 'center',
  },
  message: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: 8,
  },
  actionsWrap: {
    width: '100%',
    gap: 8,
    marginTop: 18,
  },
  actionsRow: {
    flexDirection: 'row',
  },
  btn: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  btnText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
