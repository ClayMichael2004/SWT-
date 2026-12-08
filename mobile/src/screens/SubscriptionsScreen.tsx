import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { COLORS } from '../theme/colors';
import { useApp } from '../context/AppContext';
import { SubscriptionCard } from '../components/SubscriptionCard';
import { noScrollbarProps } from '../utils/scrollStyles';

export const SubscriptionsScreen: React.FC = () => {
  const { subscriptions, setIsAddSubModalOpen, formatMoney, stats } = useApp();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'All' | 'Active' | 'Paused' | 'Streaming' | 'DevOps'>('All');

  const filteredSubs = subscriptions.filter((sub) => {
    const matchesSearch = sub.name.toLowerCase().includes(search.toLowerCase()) || sub.category.toLowerCase().includes(search.toLowerCase());
    if (!matchesSearch) return false;
    if (filter === 'Active') return sub.isActive;
    if (filter === 'Paused') return !sub.isActive;
    if (filter === 'Streaming') return sub.category === 'Streaming';
    if (filter === 'DevOps') return sub.category === 'DevOps';
    return true;
  });

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      {...noScrollbarProps}
    >
      {/* Top Banner */}
      <View style={styles.banner}>
        <View>
          <Text style={styles.bannerTitle}>Subscription Manager</Text>
          <Text style={styles.bannerSubtitle}>
            {stats.activeSubscriptionsCount} Commitments • {formatMoney(stats.monthlyBurn)}/month
          </Text>
        </View>
        <TouchableOpacity
          style={styles.addBtn}
          onPress={() => setIsAddSubModalOpen(true)}
          activeOpacity={0.8}
        >
          <Feather name="plus" size={16} color="#0A0E17" />
          <Text style={styles.addBtnText}>New</Text>
        </TouchableOpacity>
      </View>

      {/* Search Bar */}
      <View style={styles.searchBar}>
        <Feather name="search" size={16} color={COLORS.textMuted} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search subscriptions or categories..."
          placeholderTextColor={COLORS.textMuted}
          value={search}
          onChangeText={setSearch}
        />
        {search.length > 0 && (
          <TouchableOpacity onPress={() => setSearch('')}>
            <Feather name="x" size={16} color={COLORS.textSecondary} />
          </TouchableOpacity>
        )}
      </View>

      {/* Filter Chips */}
      <ScrollView
        horizontal
        style={styles.chipsScroll}
        contentContainerStyle={styles.chipsContainer}
        {...noScrollbarProps}
      >
        {(['All', 'Active', 'Paused', 'Streaming', 'DevOps'] as const).map((item) => (
          <TouchableOpacity
            key={item}
            style={[styles.chip, filter === item && styles.chipActive]}
            onPress={() => setFilter(item)}
            activeOpacity={0.7}
          >
            <Text style={[styles.chipText, filter === item && styles.chipTextActive]}>
              {item}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* List */}
      <View style={styles.list}>
        {filteredSubs.map((sub) => (
          <SubscriptionCard key={sub.id} subscription={sub} />
        ))}
        {filteredSubs.length === 0 && (
          <View style={styles.emptyState}>
            <Feather name="inbox" size={36} color={COLORS.textDim} />
            <Text style={styles.emptyText}>No subscriptions matching filters</Text>
          </View>
        )}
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
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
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
    color: COLORS.accentEmerald,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.accentEmerald,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  addBtnText: {
    color: '#0A0E17',
    fontSize: 12,
    fontWeight: '700',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bgCard,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingHorizontal: 14,
    height: 44,
    gap: 10,
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 14,
  },
  chipsScroll: {
    marginBottom: 14,
  },
  chipsContainer: {
    gap: 8,
  },
  chip: {
    backgroundColor: COLORS.bgCard,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  chipActive: {
    backgroundColor: COLORS.overlayEmerald,
    borderColor: COLORS.accentEmerald,
  },
  chipText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '500',
  },
  chipTextActive: {
    color: COLORS.accentEmerald,
    fontWeight: '700',
  },
  list: {
    gap: 2,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    gap: 8,
  },
  emptyText: {
    color: COLORS.textMuted,
    fontSize: 13,
  },
});
