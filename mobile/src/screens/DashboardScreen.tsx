import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { COLORS } from '../theme/colors';
import { useApp } from '../context/AppContext';
import { MetricCard } from '../components/MetricCard';
import { UrgentRow } from '../components/UrgentRow';
import { SubscriptionCard } from '../components/SubscriptionCard';
import { WarrantyCard } from '../components/WarrantyCard';
import { noScrollbarProps } from '../utils/scrollStyles';

interface Props {
  onNavigateTab: (tab: 'subscriptions' | 'warranties' | 'analytics') => void;
}

export const DashboardScreen: React.FC<Props> = ({ onNavigateTab }) => {
  const { subscriptions, warranties, setIsAddSubModalOpen, setIsAddWarModalOpen } = useApp();

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      {...noScrollbarProps}
    >
      {/* Metrics Carousel */}
      <MetricCard />

      {/* Immediate Attention Horizon */}
      <UrgentRow />

      {/* Quick Actions Bar */}
      <View style={styles.quickActionsSection}>
        <Text style={styles.sectionTitle}>Security Controls</Text>
        <View style={styles.quickActionsGrid}>
          <TouchableOpacity
            style={styles.actionTile}
            onPress={() => setIsAddSubModalOpen(true)}
            activeOpacity={0.7}
          >
            <View style={[styles.tileIcon, { backgroundColor: COLORS.overlayEmerald }]}>
              <Feather name="plus-circle" size={18} color={COLORS.accentEmerald} />
            </View>
            <Text style={styles.tileLabel}>Add Sub</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.actionTile}
            onPress={() => setIsAddWarModalOpen(true)}
            activeOpacity={0.7}
          >
            <View style={[styles.tileIcon, { backgroundColor: COLORS.overlayBlue }]}>
              <Feather name="camera" size={18} color={COLORS.accentBlue} />
            </View>
            <Text style={styles.tileLabel}>Scan Receipt</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.actionTile}
            onPress={() => onNavigateTab('warranties')}
            activeOpacity={0.7}
          >
            <View style={[styles.tileIcon, { backgroundColor: 'rgba(168, 85, 247, 0.15)' }]}>
              <Feather name="file-text" size={18} color={COLORS.accentPurple} />
            </View>
            <Text style={styles.tileLabel}>Claim Dossier</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.actionTile}
            onPress={() => onNavigateTab('analytics')}
            activeOpacity={0.7}
          >
            <View style={[styles.tileIcon, { backgroundColor: COLORS.overlayAmber }]}>
              <Feather name="pie-chart" size={18} color={COLORS.accentAmber} />
            </View>
            <Text style={styles.tileLabel}>Burn Stats</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Recent Subscriptions Section */}
      <View style={styles.feedSection}>
        <View style={styles.feedHeader}>
          <Text style={styles.sectionTitle}>Active Subscriptions</Text>
          <TouchableOpacity onPress={() => onNavigateTab('subscriptions')}>
            <Text style={styles.seeAllText}>View All ({subscriptions.length})</Text>
          </TouchableOpacity>
        </View>
        {subscriptions.slice(0, 3).map((sub) => (
          <SubscriptionCard key={sub.id} subscription={sub} />
        ))}
      </View>

      {/* Protected Warranties Section */}
      <View style={styles.feedSection}>
        <View style={styles.feedHeader}>
          <Text style={styles.sectionTitle}>Protected Hardware</Text>
          <TouchableOpacity onPress={() => onNavigateTab('warranties')}>
            <Text style={styles.seeAllText}>View All ({warranties.length})</Text>
          </TouchableOpacity>
        </View>
        {warranties.slice(0, 2).map((war) => (
          <WarrantyCard key={war.id} warranty={war} />
        ))}
      </View>

      {/* Bottom padding for floating navigation */}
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
    paddingTop: 10,
  },
  quickActionsSection: {
    paddingHorizontal: 16,
    marginTop: 20,
  },
  sectionTitle: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
    marginBottom: 12,
  },
  quickActionsGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  actionTile: {
    flex: 1,
    backgroundColor: COLORS.bgCard,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingVertical: 12,
    alignItems: 'center',
    gap: 6,
  },
  tileIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileLabel: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  feedSection: {
    paddingHorizontal: 16,
    marginTop: 22,
  },
  feedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  seeAllText: {
    color: COLORS.accentEmerald,
    fontSize: 12,
    fontWeight: '600',
  },
});
