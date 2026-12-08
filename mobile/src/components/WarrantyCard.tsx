import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { Warranty } from '../types';
import { COLORS } from '../theme/colors';
import { useApp } from '../context/AppContext';

interface Props {
  warranty: Warranty;
  onPress?: () => void;
}

export const WarrantyCard: React.FC<Props> = ({ warranty, onPress }) => {
  const { setSelectedClaimWarranty, deleteWarranty } = useApp();

  const isExpired = warranty.daysRemaining <= 0;
  const isExpiringSoon = !isExpired && warranty.daysRemaining <= 30;

  // Calculate percentage of elapsed warranty
  const elapsedDays = Math.max(0, warranty.totalDurationDays - Math.max(0, warranty.daysRemaining));
  const elapsedPercent = Math.min(100, Math.round((elapsedDays / warranty.totalDurationDays) * 100));

  return (
    <View style={styles.card}>
      <TouchableOpacity onPress={onPress} activeOpacity={0.8} style={styles.topSection}>
        <View style={styles.left}>
          {/* Thumbnail / Receipt icon */}
          <View style={styles.thumbWrapper}>
            <MaterialCommunityIcons name="file-certificate-outline" size={24} color={COLORS.accentBlue} />
            <View style={styles.receiptCheck}>
              <Feather name="check" size={9} color="#FFF" />
            </View>
          </View>

          <View style={styles.info}>
            <Text style={styles.name} numberOfLines={1}>
              {warranty.itemName}
            </Text>
            <Text style={styles.brand}>
              {warranty.brand} {warranty.model ? `• ${warranty.model}` : ''}
            </Text>

            {/* Serial number chip */}
            <View style={styles.serialChip}>
              <Text style={styles.serialText}>SN: {warranty.serialNumber}</Text>
            </View>
          </View>
        </View>

        <View style={styles.rightStatus}>
          {isExpired ? (
            <View style={[styles.statusBadge, styles.badgeExpired]}>
              <Text style={styles.textExpired}>Expired</Text>
            </View>
          ) : isExpiringSoon ? (
            <View style={[styles.statusBadge, styles.badgeAmber]}>
              <Text style={styles.textAmber}>{warranty.daysRemaining}d Left</Text>
            </View>
          ) : (
            <View style={[styles.statusBadge, styles.badgeActive]}>
              <Text style={styles.textActive}>Active</Text>
            </View>
          )}

          <TouchableOpacity
            style={styles.deleteBtn}
            onPress={() => deleteWarranty(warranty.id)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Feather name="trash-2" size={14} color={COLORS.textDim} />
          </TouchableOpacity>
        </View>
      </TouchableOpacity>

      {/* Warranty Lifespan Progress Bar */}
      <View style={styles.progressContainer}>
        <View style={styles.progressHeader}>
          <Text style={styles.progressLabel}>
            Warranty Coverage: {elapsedPercent}% Elapsed
          </Text>
          <Text style={styles.expiryDateText}>
            Expires: {warranty.expiryDate}
          </Text>
        </View>
        <View style={styles.progressBarTrack}>
          <View
            style={[
              styles.progressBarFill,
              {
                width: `${elapsedPercent}%`,
                backgroundColor: isExpired
                  ? COLORS.accentRose
                  : isExpiringSoon
                  ? COLORS.accentAmber
                  : COLORS.accentEmerald,
              },
            ]}
          />
        </View>
      </View>

      {/* One-Tap Claim Export Action Bar */}
      <View style={styles.footerBar}>
        <Text style={styles.footerCloudText}>
          <Feather name="lock" size={10} color={COLORS.accentBlue} /> Cloud Presigned
        </Text>

        <TouchableOpacity
          style={styles.claimButton}
          onPress={() => setSelectedClaimWarranty(warranty)}
          activeOpacity={0.7}
        >
          <Feather name="file-text" size={13} color={COLORS.accentEmerald} />
          <Text style={styles.claimButtonText}>Claim Bundle</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.bgCard,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 15,
    marginBottom: 12,
  },
  topSection: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  left: {
    flexDirection: 'row',
    gap: 12,
    flex: 1,
  },
  thumbWrapper: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: COLORS.overlayBlue,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  receiptCheck: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: COLORS.accentEmerald,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: {
    flex: 1,
  },
  name: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 2,
  },
  brand: {
    color: COLORS.textSecondary,
    fontSize: 11,
    marginBottom: 6,
  },
  serialChip: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  serialText: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontFamily: 'monospace',
  },
  rightStatus: {
    alignItems: 'flex-end',
    gap: 10,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 9999,
  },
  badgeActive: {
    backgroundColor: COLORS.overlayEmerald,
  },
  textActive: {
    color: COLORS.accentEmerald,
    fontSize: 10,
    fontWeight: '700',
  },
  badgeAmber: {
    backgroundColor: COLORS.overlayAmber,
  },
  textAmber: {
    color: COLORS.accentAmber,
    fontSize: 10,
    fontWeight: '700',
  },
  badgeExpired: {
    backgroundColor: COLORS.overlayRose,
  },
  textExpired: {
    color: COLORS.accentRose,
    fontSize: 10,
    fontWeight: '700',
  },
  deleteBtn: {
    padding: 2,
  },
  progressContainer: {
    marginTop: 12,
    marginBottom: 10,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 5,
  },
  progressLabel: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  expiryDateText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '500',
  },
  progressBarTrack: {
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  footerBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.05)',
    paddingTop: 10,
  },
  footerCloudText: {
    color: COLORS.accentBlue,
    fontSize: 11,
    fontWeight: '500',
  },
  claimButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.overlayEmerald,
    paddingHorizontal: 12,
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
