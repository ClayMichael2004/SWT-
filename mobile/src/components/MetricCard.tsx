import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { COLORS } from '../theme/colors';
import { useApp } from '../context/AppContext';

export const MetricCard: React.FC = () => {
  const { stats, formatMoney, spendingCategories } = useApp();

  return (
    <View style={styles.container}>
      {/* Monthly Burn Card */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.iconCircle}>
            <Feather name="credit-card" size={16} color={COLORS.accentEmerald} />
          </View>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>+4.2% MoM</Text>
          </View>
        </View>

        <Text style={styles.label}>Monthly Burn Rate</Text>
        <Text style={styles.value}>{formatMoney(stats.monthlyBurn)}</Text>

        {/* Mini progress bar of categories */}
        <View style={styles.progressBar}>
          {spendingCategories.map((cat, idx) => (
            <View
              key={idx}
              style={[
                styles.progressSegment,
                { width: `${cat.percentage}%`, backgroundColor: cat.color },
              ]}
            />
          ))}
        </View>

        <View style={styles.cardFooter}>
          <Text style={styles.footerText}>
            {stats.activeSubscriptionsCount} active subscriptions
          </Text>
          <Text style={styles.footerAnnual}>
            Ann: {formatMoney(stats.annualBurn)}
          </Text>
        </View>
      </View>

      {/* Warranty Health Card */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={[styles.iconCircle, { backgroundColor: COLORS.overlayBlue }]}>
            <MaterialCommunityIcons name="shield-check" size={17} color={COLORS.accentBlue} />
          </View>
          {stats.expiringWarrantiesCount > 0 && (
            <View style={[styles.badge, { backgroundColor: COLORS.overlayAmber }]}>
              <Text style={[styles.badgeText, { color: COLORS.accentAmber }]}>
                {stats.expiringWarrantiesCount} Expiring Soon
              </Text>
            </View>
          )}
        </View>

        <Text style={styles.label}>Hardware Records</Text>
        <Text style={styles.value}>{stats.activeWarrantiesCount} Protected</Text>

        {/* Visual warranty status indicators */}
        <View style={styles.statusChipsRow}>
          <View style={styles.statusDot}>
            <View style={[styles.dot, { backgroundColor: COLORS.accentEmerald }]} />
            <Text style={styles.dotText}>100% Verified</Text>
          </View>
          <View style={styles.statusDot}>
            <View style={[styles.dot, { backgroundColor: COLORS.accentBlue }]} />
            <Text style={styles.dotText}>Cloud Receipts</Text>
          </View>
        </View>

        <View style={styles.cardFooter}>
          <Text style={styles.footerText}>All receipts securely hashed</Text>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 16,
    gap: 12,
  },
  card: {
    backgroundColor: COLORS.bgCard,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 16,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.overlayEmerald,
    justifyContent: 'center',
    alignItems: 'center',
  },
  badge: {
    backgroundColor: COLORS.overlayEmerald,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 9999,
  },
  badgeText: {
    color: COLORS.accentEmerald,
    fontSize: 10,
    fontWeight: '700',
  },
  label: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '500',
  },
  value: {
    color: COLORS.textPrimary,
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.5,
    marginVertical: 4,
  },
  progressBar: {
    flexDirection: 'row',
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.06)',
    overflow: 'hidden',
    marginVertical: 10,
  },
  progressSegment: {
    height: '100%',
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  footerText: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  footerAnnual: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  statusChipsRow: {
    flexDirection: 'row',
    gap: 12,
    marginVertical: 10,
  },
  statusDot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  dotText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '500',
  },
});
