import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Subscription } from '../types';
import { COLORS } from '../theme/colors';
import { useApp } from '../context/AppContext';

interface Props {
  subscription: Subscription;
  onPress?: () => void;
}

export const SubscriptionCard: React.FC<Props> = ({ subscription, onPress }) => {
  const { formatMoney, toggleSubscriptionActive, deleteSubscription } = useApp();

  // Determine urgency
  const daysUntilRenewal = 4; // Simulated lookahead
  const isImminent = subscription.isActive && daysUntilRenewal <= 3;

  return (
    <TouchableOpacity
      style={[
        styles.card,
        !subscription.isActive && styles.cardInactive,
      ]}
      onPress={onPress}
      activeOpacity={0.8}
    >
      <View style={styles.left}>
        <View
          style={[
            styles.brandLogo,
            { backgroundColor: subscription.brandColor || COLORS.accentEmerald },
          ]}
        >
          <Text style={styles.brandLetter}>{subscription.name[0]}</Text>
        </View>

        <View style={styles.info}>
          <Text style={styles.name} numberOfLines={1}>
            {subscription.name}
          </Text>
          <View style={styles.metaRow}>
            <View style={styles.categoryBadge}>
              <Text style={styles.categoryText}>{subscription.category}</Text>
            </View>
            <Text style={styles.cycleText}>
              • {subscription.billingCycle}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.right}>
        <Text style={styles.amount}>
          {formatMoney(subscription.amount)}
        </Text>

        <View style={styles.statusPillWrapper}>
          {subscription.isActive ? (
            <View
              style={[
                styles.statusPill,
                isImminent ? styles.pillAmber : styles.pillEmerald,
              ]}
            >
              <Text
                style={[
                  styles.statusText,
                  isImminent ? styles.textAmber : styles.textEmerald,
                ]}
              >
                {isImminent ? 'Renews soon' : 'Active'}
              </Text>
            </View>
          ) : (
            <View style={[styles.statusPill, styles.pillMuted]}>
              <Text style={styles.textMuted}>Paused</Text>
            </View>
          )}

          {/* Quick toggle Pause/Resume */}
          <TouchableOpacity
            style={styles.toggleBtn}
            onPress={() => toggleSubscriptionActive(subscription.id)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Feather
              name={subscription.isActive ? 'pause-circle' : 'play-circle'}
              size={18}
              color={subscription.isActive ? COLORS.textMuted : COLORS.accentEmerald}
            />
          </TouchableOpacity>

          {/* Delete Icon */}
          <TouchableOpacity
            style={styles.deleteBtn}
            onPress={() => deleteSubscription(subscription.id)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Feather name="trash-2" size={15} color={COLORS.textDim} />
          </TouchableOpacity>
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.bgCard,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    marginBottom: 10,
  },
  cardInactive: {
    opacity: 0.6,
    borderColor: 'rgba(255, 255, 255, 0.04)',
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  brandLogo: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandLetter: {
    color: '#FFF',
    fontSize: 18,
    fontWeight: '800',
  },
  info: {
    flex: 1,
  },
  name: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 4,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  categoryBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  categoryText: {
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '500',
  },
  cycleText: {
    color: COLORS.textMuted,
    fontSize: 11,
    textTransform: 'capitalize',
  },
  right: {
    alignItems: 'flex-end',
    gap: 6,
  },
  amount: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  statusPillWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 9999,
  },
  statusText: {
    fontSize: 10,
    fontWeight: '700',
  },
  pillEmerald: {
    backgroundColor: COLORS.overlayEmerald,
  },
  textEmerald: {
    color: COLORS.accentEmerald,
    fontSize: 10,
    fontWeight: '700',
  },
  pillAmber: {
    backgroundColor: COLORS.overlayAmber,
  },
  textAmber: {
    color: COLORS.accentAmber,
    fontSize: 10,
    fontWeight: '700',
  },
  pillMuted: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  textMuted: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '600',
  },
  toggleBtn: {
    padding: 2,
  },
  deleteBtn: {
    padding: 2,
  },
});
