import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { COLORS } from '../theme/colors';
import { useApp } from '../context/AppContext';
import { noScrollbarProps } from '../utils/scrollStyles';

export const AnalyticsScreen: React.FC = () => {
  const { stats, spendingCategories, formatMoney, activeCurrency, setActiveCurrency, isOffline, lockApp } = useApp();

  const currencies = ['USD', 'EUR', 'GBP', 'KES'];

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      {...noScrollbarProps}
    >
      {/* Top Banner */}
      <View style={styles.banner}>
        <Text style={styles.bannerTitle}>Expense & Coverage Analytics</Text>
        <Text style={styles.bannerSubtitle}>
          Proactive recurring commitment intelligence
        </Text>
      </View>

      {/* Burn Comparison Grid */}
      <View style={styles.burnGrid}>
        <View style={styles.burnCard}>
          <Text style={styles.burnLabel}>MONTHLY BURN</Text>
          <Text style={styles.burnAmount}>{formatMoney(stats.monthlyBurn)}</Text>
          <Text style={styles.burnSub}>Aggregated monthly burn</Text>
        </View>

        <View style={styles.burnCard}>
          <Text style={styles.burnLabel}>ANNUAL RUN-RATE</Text>
          <Text style={[styles.burnAmount, { color: COLORS.accentPurple }]}>
            {formatMoney(stats.annualBurn)}
          </Text>
          <Text style={styles.burnSub}>365-day projection</Text>
        </View>
      </View>

      {/* Category Breakdown Card */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Spending By Domain</Text>
          <Feather name="pie-chart" size={16} color={COLORS.accentEmerald} />
        </View>

        <View style={styles.categoryList}>
          {spendingCategories.map((cat, idx) => (
            <View key={idx} style={styles.categoryItem}>
              <View style={styles.catTop}>
                <View style={styles.catLeft}>
                  <View style={[styles.catColorDot, { backgroundColor: cat.color }]} />
                  <Text style={styles.catName}>{cat.name}</Text>
                </View>
                <Text style={styles.catAmount}>
                  {formatMoney(cat.amount)} ({cat.percentage}%)
                </Text>
              </View>
              <View style={styles.catBarTrack}>
                <View
                  style={[
                    styles.catBarFill,
                    { width: `${cat.percentage}%`, backgroundColor: cat.color },
                  ]}
                />
              </View>
            </View>
          ))}
        </View>
      </View>

      {/* Zombie Account Detector */}
      <View style={[styles.card, styles.zombieCard]}>
        <View style={styles.cardHeader}>
          <View style={styles.zombieTitleRow}>
            <MaterialCommunityIcons name="ghost" size={18} color={COLORS.accentAmber} />
            <Text style={styles.zombieTitle}>Zombie Account Detection</Text>
          </View>
          <View style={styles.savingsBadge}>
            <Text style={styles.savingsText}>Saves $2,034/yr</Text>
          </View>
        </View>
        <Text style={styles.zombieDesc}>
          1 paused subscription detected (Equinox Gym). Review unutilized recurring charges to eliminate currency leakage.
        </Text>
      </View>

      {/* Multi-Currency Normalization */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Primary Currency Normalization</Text>
        <Text style={styles.currencySubtitle}>All recurring totals converted to ISO-4217 standard</Text>
        <View style={styles.currencyRow}>
          {currencies.map((curr) => (
            <TouchableOpacity
              key={curr}
              style={[
                styles.currBtn,
                activeCurrency === curr && styles.currBtnActive,
              ]}
              onPress={() => setActiveCurrency(curr)}
              activeOpacity={0.7}
            >
              <Text
                style={[
                  styles.currBtnText,
                  activeCurrency === curr && styles.currBtnTextActive,
                ]}
              >
                {curr}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Security Architecture Audit */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Cryptographic Hardening Status</Text>
          <Feather name="shield" size={16} color={COLORS.accentEmerald} />
        </View>

        <View style={styles.secRow}>
          <Feather name="check-circle" size={14} color={COLORS.accentEmerald} />
          <Text style={styles.secText}>Password Hashing: Argon2id (m=64MB, t=1, p=4)</Text>
        </View>
        <View style={styles.secRow}>
          <Feather name="check-circle" size={14} color={COLORS.accentEmerald} />
          <Text style={styles.secText}>Token Auth: HMAC-SHA256 JWT (15-min TTL) + RTR</Text>
        </View>
        <View style={styles.secRow}>
          <Feather name="check-circle" size={14} color={COLORS.accentEmerald} />
          <Text style={styles.secText}>IDOR Defense: Strict Compound WHERE Predicates</Text>
        </View>
        <View style={styles.secRow}>
          <Feather name="check-circle" size={14} color={COLORS.accentEmerald} />
          <Text style={styles.secText}>
            Local Storage: {isOffline ? 'Offline Cache Active' : 'Synced'}
          </Text>
        </View>

        <TouchableOpacity style={styles.lockAppBtn} onPress={lockApp} activeOpacity={0.7}>
          <MaterialCommunityIcons name="shield-lock" size={16} color={COLORS.accentEmerald} />
          <Text style={styles.lockAppText}>Lock App Now</Text>
        </TouchableOpacity>
      </View>

      <View style={{ height: 100 }} />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bgPrimary,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  banner: {
    backgroundColor: COLORS.bgCard,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 16,
    marginBottom: 14,
  },
  bannerTitle: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  bannerSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  burnGrid: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 14,
  },
  burnCard: {
    flex: 1,
    backgroundColor: COLORS.bgCard,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 14,
  },
  burnLabel: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  burnAmount: {
    color: COLORS.accentEmerald,
    fontSize: 20,
    fontWeight: '800',
    marginVertical: 4,
  },
  burnSub: {
    color: COLORS.textSecondary,
    fontSize: 10,
  },
  card: {
    backgroundColor: COLORS.bgCard,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 16,
    marginBottom: 14,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  cardTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  categoryList: {
    gap: 12,
  },
  categoryItem: {
    gap: 6,
  },
  catTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  catLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  catColorDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  catName: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  catAmount: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '500',
  },
  catBarTrack: {
    height: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderRadius: 3,
    overflow: 'hidden',
  },
  catBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  zombieCard: {
    borderColor: 'rgba(245, 158, 11, 0.3)',
    backgroundColor: 'rgba(245, 158, 11, 0.04)',
  },
  zombieTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  zombieTitle: {
    color: COLORS.accentAmber,
    fontSize: 14,
    fontWeight: '700',
  },
  savingsBadge: {
    backgroundColor: COLORS.overlayAmber,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 9999,
  },
  savingsText: {
    color: COLORS.accentAmber,
    fontSize: 10,
    fontWeight: '700',
  },
  zombieDesc: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
  currencySubtitle: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 2,
    marginBottom: 12,
  },
  currencyRow: {
    flexDirection: 'row',
    gap: 8,
  },
  currBtn: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  currBtnActive: {
    backgroundColor: COLORS.overlayEmerald,
    borderColor: COLORS.accentEmerald,
  },
  currBtnText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  currBtnTextActive: {
    color: COLORS.accentEmerald,
    fontWeight: '700',
  },
  secRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  secText: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  lockAppBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.overlayEmerald,
    paddingVertical: 10,
    borderRadius: 12,
    marginTop: 10,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 153, 0.3)',
  },
  lockAppText: {
    color: COLORS.accentEmerald,
    fontSize: 12,
    fontWeight: '700',
  },
});
