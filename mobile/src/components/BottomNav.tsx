import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons, Feather } from '@expo/vector-icons';
import { COLORS } from '../theme/colors';

export type NavTab = 'dashboard' | 'subscriptions' | 'warranties' | 'analytics';

interface BottomNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onPressAdd: () => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({ activeTab, onSelectTab, onPressAdd }) => {
  return (
    <View style={styles.container}>
      <View style={styles.bar}>
        {/* Dashboard Tab */}
        <TouchableOpacity
          style={styles.tab}
          onPress={() => onSelectTab('dashboard')}
          activeOpacity={0.7}
        >
          <Ionicons
            name={activeTab === 'dashboard' ? 'grid' : 'grid-outline'}
            size={22}
            color={activeTab === 'dashboard' ? COLORS.accentEmerald : COLORS.textMuted}
          />
          <Text
            style={[
              styles.tabLabel,
              { color: activeTab === 'dashboard' ? COLORS.accentEmerald : COLORS.textMuted },
            ]}
          >
            Warranties
          </Text>
        </TouchableOpacity>

        {/* Subscriptions Tab */}
        <TouchableOpacity
          style={styles.tab}
          onPress={() => onSelectTab('subscriptions')}
          activeOpacity={0.7}
        >
          <Feather
            name="repeat"
            size={21}
            color={activeTab === 'subscriptions' ? COLORS.accentEmerald : COLORS.textMuted}
          />
          <Text
            style={[
              styles.tabLabel,
              { color: activeTab === 'subscriptions' ? COLORS.accentEmerald : COLORS.textMuted },
            ]}
          >
            SubTrack
          </Text>
        </TouchableOpacity>

        {/* Center Floating [+] Button */}
        <View style={styles.fabWrapper}>
          <TouchableOpacity style={styles.fab} onPress={onPressAdd} activeOpacity={0.85}>
            <Feather name="plus" size={26} color="#0A0E17" />
          </TouchableOpacity>
        </View>

        {/* Warranties Tab */}
        <TouchableOpacity
          style={styles.tab}
          onPress={() => onSelectTab('warranties')}
          activeOpacity={0.7}
        >
          <Feather
            name="shield"
            size={22}
            color={activeTab === 'warranties' ? COLORS.accentEmerald : COLORS.textMuted}
          />
          <Text
            style={[
              styles.tabLabel,
              { color: activeTab === 'warranties' ? COLORS.accentEmerald : COLORS.textMuted },
            ]}
          >
            Warranties
          </Text>
        </TouchableOpacity>

        {/* Analytics Tab */}
        <TouchableOpacity
          style={styles.tab}
          onPress={() => onSelectTab('analytics')}
          activeOpacity={0.7}
        >
          <Feather
            name="pie-chart"
            size={21}
            color={activeTab === 'analytics' ? COLORS.accentEmerald : COLORS.textMuted}
          />
          <Text
            style={[
              styles.tabLabel,
              { color: activeTab === 'analytics' ? COLORS.accentEmerald : COLORS.textMuted },
            ]}
          >
            Burn Rate
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingBottom: 22,
    backgroundColor: 'transparent',
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: 'rgba(19, 26, 41, 0.95)',
    borderRadius: 28,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    height: 64,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.5,
    shadowRadius: 20,
    elevation: 10,
    paddingHorizontal: 8,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: '100%',
  },
  tabLabel: {
    fontSize: 10,
    fontWeight: '600',
    marginTop: 3,
  },
  fabWrapper: {
    width: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fab: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.accentEmerald,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: COLORS.accentEmerald,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 10,
    elevation: 8,
  },
});
