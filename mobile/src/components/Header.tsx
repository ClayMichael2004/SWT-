import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { COLORS } from '../theme/colors';
import { useApp } from '../context/AppContext';

export const Header: React.FC = () => {
  const { isPrivacyMasked, togglePrivacyMask, isOffline, toggleOfflineMode, lockApp } = useApp();

  return (
    <View style={styles.container}>
      {/* User profile avatar & tenant indicator */}
      <View style={styles.leftSection}>
        <View style={styles.avatarBorder}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>MO</Text>
          </View>
        </View>
        <View style={styles.userInfo}>
          <Text style={styles.greeting}>SWT Workspace</Text>
          <Text style={styles.userEmail}>tenant: usr_0d9af02c</Text>
        </View>
      </View>

      {/* Sync pill & Privacy Controls */}
      <View style={styles.rightSection}>
        {/* Offline / Synced Pill */}
        <TouchableOpacity
          style={[
            styles.syncPill,
            isOffline ? styles.syncPillOffline : styles.syncPillOnline,
          ]}
          onPress={toggleOfflineMode}
          activeOpacity={0.7}
        >
          <View
            style={[
              styles.syncDot,
              { backgroundColor: isOffline ? COLORS.textMuted : COLORS.accentEmerald },
            ]}
          />
          <Text style={[styles.syncText, { color: isOffline ? COLORS.textMuted : COLORS.accentEmerald }]}>
            {isOffline ? 'Offline' : 'Synced'}
          </Text>
        </TouchableOpacity>

        {/* Privacy Eye Toggle */}
        <TouchableOpacity
          style={styles.iconButton}
          onPress={togglePrivacyMask}
          activeOpacity={0.7}
        >
          <Ionicons
            name={isPrivacyMasked ? 'eye-off-outline' : 'eye-outline'}
            size={20}
            color={isPrivacyMasked ? COLORS.accentAmber : COLORS.textSecondary}
          />
        </TouchableOpacity>

        {/* Lock App */}
        <TouchableOpacity
          style={styles.iconButton}
          onPress={lockApp}
          activeOpacity={0.7}
        >
          <MaterialCommunityIcons
            name="shield-lock-outline"
            size={20}
            color={COLORS.accentEmerald}
          />
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 12,
    backgroundColor: COLORS.bgPrimary,
  },
  leftSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatarBorder: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: COLORS.accentEmerald,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.bgCardActive,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  userInfo: {
    justifyContent: 'center',
  },
  greeting: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  userEmail: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontFamily: 'monospace',
  },
  rightSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  syncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 9999,
    gap: 5,
    borderWidth: 1,
  },
  syncPillOnline: {
    backgroundColor: COLORS.overlayEmerald,
    borderColor: 'rgba(0, 229, 153, 0.3)',
  },
  syncPillOffline: {
    backgroundColor: 'rgba(100, 116, 139, 0.15)',
    borderColor: 'rgba(100, 116, 139, 0.3)',
  },
  syncDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  syncText: {
    fontSize: 11,
    fontWeight: '600',
  },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.bgCard,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
