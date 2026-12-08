import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { COLORS } from '../theme/colors';
import { useApp } from '../context/AppContext';
import { WarrantyCard } from '../components/WarrantyCard';
import { noScrollbarProps } from '../utils/scrollStyles';

export const WarrantiesScreen: React.FC = () => {
  const { warranties, setIsAddWarModalOpen, stats } = useApp();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'All' | 'Active' | 'Expiring' | 'Expired'>('All');

  const filteredWarranties = warranties.filter((war) => {
    const matchesSearch =
      war.itemName.toLowerCase().includes(search.toLowerCase()) ||
      war.brand.toLowerCase().includes(search.toLowerCase()) ||
      war.serialNumber.toLowerCase().includes(search.toLowerCase());
    if (!matchesSearch) return false;

    if (filter === 'Active') return war.daysRemaining > 30;
    if (filter === 'Expiring') return war.daysRemaining > 0 && war.daysRemaining <= 30;
    if (filter === 'Expired') return war.daysRemaining <= 0;
    return true;
  });

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      {...noScrollbarProps}
    >
      {/* Hardware Banner */}
      <View style={styles.banner}>
        <View>
          <Text style={styles.bannerTitle}>Hardware Records</Text>
          <Text style={styles.bannerSubtitle}>
            {stats.activeWarrantiesCount} Protected • {stats.expiringWarrantiesCount} Expiring Soon
          </Text>
        </View>
        <TouchableOpacity
          style={styles.addBtn}
          onPress={() => setIsAddWarModalOpen(true)}
          activeOpacity={0.8}
        >
          <Feather name="camera" size={15} color="#FFF" />
          <Text style={styles.addBtnText}>Scan</Text>
        </TouchableOpacity>
      </View>

      {/* Search Bar */}
      <View style={styles.searchBar}>
        <Feather name="search" size={16} color={COLORS.textMuted} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search by brand, item, or serial number..."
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
        {(['All', 'Active', 'Expiring', 'Expired'] as const).map((item) => (
          <TouchableOpacity
            key={item}
            style={[styles.chip, filter === item && styles.chipActive]}
            onPress={() => setFilter(item)}
            activeOpacity={0.7}
          >
            <Text style={[styles.chipText, filter === item && styles.chipTextActive]}>
              {item === 'Expiring' ? 'Expiring < 30d' : item}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* List */}
      <View style={styles.list}>
        {filteredWarranties.map((war) => (
          <WarrantyCard key={war.id} warranty={war} />
        ))}
        {filteredWarranties.length === 0 && (
          <View style={styles.emptyState}>
            <MaterialCommunityIcons name="shield-off-outline" size={40} color={COLORS.textDim} />
            <Text style={styles.emptyText}>No warranty records matching filters</Text>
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
    color: COLORS.accentBlue,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.accentBlue,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  addBtnText: {
    color: '#FFF',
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
    backgroundColor: COLORS.overlayBlue,
    borderColor: COLORS.accentBlue,
  },
  chipText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '500',
  },
  chipTextActive: {
    color: COLORS.accentBlue,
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
