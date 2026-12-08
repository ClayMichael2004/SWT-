import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { COLORS } from '../theme/colors';
import { useApp } from '../context/AppContext';
import { noScrollbarProps } from '../utils/scrollStyles';

export const UrgentRow: React.FC = () => {
  const { subscriptions, warranties, formatMoney, toggleSubscriptionActive, setSelectedClaimWarranty } = useApp();

  // Urgent subscriptions (renewing in next few days)
  const urgentSubs = subscriptions.filter((s) => s.isActive && s.nextBillingDate <= '2026-11-10');
  // Urgent warranties (expiring within 30 days)
  const urgentWars = warranties.filter((w) => w.daysRemaining > 0 && w.daysRemaining <= 30);

  if (urgentSubs.length === 0 && urgentWars.length === 0) return null;

  return (
    <View style={styles.container}>
      <View style={styles.titleRow}>
        <View style={styles.headingBadge}>
          <Feather name="alert-circle" size={13} color={COLORS.accentAmber} />
          <Text style={styles.heading}>Immediate Attention</Text>
        </View>
        <Text style={styles.subheading}>Next 72 Hours & Critical Deadlines</Text>
      </View>

      <ScrollView
        horizontal
        contentContainerStyle={styles.scrollContent}
        {...noScrollbarProps}
      >
        {/* Urgent Subscriptions */}
        {urgentSubs.map((sub) => (
          <View key={sub.id} style={styles.urgentCard}>
            <View style={styles.cardTop}>
              <View style={[styles.brandIcon, { backgroundColor: sub.brandColor || COLORS.accentEmerald }]}>
                <Text style={styles.brandLetter}>{sub.name[0]}</Text>
              </View>
              <View style={styles.urgencyPill}>
                <Text style={styles.urgencyText}>Renews Nov 6</Text>
              </View>
            </View>

            <Text style={styles.itemName} numberOfLines={1}>
              {sub.name}
            </Text>
            <Text style={styles.itemAmount}>{formatMoney(sub.amount)}</Text>

            <View style={styles.actionsRow}>
              <TouchableOpacity
                style={styles.actionBtnPause}
                onPress={() => toggleSubscriptionActive(sub.id)}
                activeOpacity={0.7}
              >
                <Text style={styles.actionBtnPauseText}>Pause</Text>
              </TouchableOpacity>
              <View style={styles.actionBtnKeep}>
                <Text style={styles.actionBtnKeepText}>Auto-Renew On</Text>
              </View>
            </View>
          </View>
        ))}

        {/* Urgent Warranties */}
        {urgentWars.map((war) => (
          <View key={war.id} style={[styles.urgentCard, styles.warrantyCardBorder]}>
            <View style={styles.cardTop}>
              <View style={[styles.brandIcon, { backgroundColor: '#3B82F6' }]}>
                <Feather name="shield" size={14} color="#FFF" />
              </View>
              <View style={[styles.urgencyPill, { backgroundColor: COLORS.overlayRose }]}>
                <Text style={[styles.urgencyText, { color: COLORS.accentRose }]}>
                  {war.daysRemaining}d Left
                </Text>
              </View>
            </View>

            <Text style={styles.itemName} numberOfLines={1}>
              {war.itemName}
            </Text>
            <Text style={styles.serialText}>SN: {war.serialNumber}</Text>

            <TouchableOpacity
              style={styles.claimButton}
              onPress={() => setSelectedClaimWarranty(war)}
              activeOpacity={0.7}
            >
              <Feather name="file-text" size={12} color={COLORS.accentEmerald} />
              <Text style={styles.claimButtonText}>Export Claim</Text>
            </TouchableOpacity>
          </View>
        ))}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginTop: 18,
  },
  titleRow: {
    paddingHorizontal: 18,
    marginBottom: 10,
  },
  headingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  heading: {
    color: COLORS.accentAmber,
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  subheading: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  scrollContent: {
    paddingHorizontal: 16,
    gap: 12,
  },
  urgentCard: {
    width: 220,
    backgroundColor: COLORS.bgCard,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.3)',
  },
  warrantyCardBorder: {
    borderColor: 'rgba(239, 68, 68, 0.3)',
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  brandIcon: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandLetter: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '800',
  },
  urgencyPill: {
    backgroundColor: COLORS.overlayAmber,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 9999,
  },
  urgencyText: {
    color: COLORS.accentAmber,
    fontSize: 10,
    fontWeight: '700',
  },
  itemName: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 2,
  },
  itemAmount: {
    color: COLORS.accentEmerald,
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 10,
  },
  serialText: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontFamily: 'monospace',
    marginBottom: 10,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  actionBtnPause: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
  },
  actionBtnPauseText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  actionBtnKeep: {
    flex: 1.2,
    backgroundColor: COLORS.overlayEmerald,
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
  },
  actionBtnKeepText: {
    color: COLORS.accentEmerald,
    fontSize: 10,
    fontWeight: '700',
  },
  claimButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: COLORS.overlayEmerald,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 153, 0.3)',
  },
  claimButtonText: {
    color: COLORS.accentEmerald,
    fontSize: 11,
    fontWeight: '700',
  },
});
