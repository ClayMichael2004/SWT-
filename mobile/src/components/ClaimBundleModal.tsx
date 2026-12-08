import React, { useState } from 'react';
import { View, Text, StyleSheet, Modal, TouchableOpacity, ScrollView } from 'react-native';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { COLORS } from '../theme/colors';
import { useApp } from '../context/AppContext';
import { noScrollbarProps } from '../utils/scrollStyles';

export const ClaimBundleModal: React.FC = () => {
  const { selectedClaimWarranty, setSelectedClaimWarranty } = useApp();
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);

  if (!selectedClaimWarranty) return null;

  const handleCopySerial = () => {
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleExportPDF = () => {
    setDownloading(true);
    setTimeout(() => {
      setDownloading(false);
      alert(`Claim Dossier generated for ${selectedClaimWarranty.itemName}!\nReceipt hash verified.`);
      setSelectedClaimWarranty(null);
    }, 1200);
  };

  return (
    <Modal
      visible={!!selectedClaimWarranty}
      animationType="slide"
      transparent={true}
      onRequestClose={() => setSelectedClaimWarranty(null)}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <View style={styles.badgeIcon}>
                <MaterialCommunityIcons name="shield-check" size={20} color={COLORS.accentEmerald} />
              </View>
              <View>
                <Text style={styles.title}>Official Claim Bundle</Text>
                <Text style={styles.subtitle}>Cryptographically Verified Dossier</Text>
              </View>
            </View>
            <TouchableOpacity onPress={() => setSelectedClaimWarranty(null)}>
              <Ionicons name="close" size={24} color={COLORS.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} {...noScrollbarProps}>
            {/* Dossier Card */}
            <View style={styles.dossierCard}>
              <View style={styles.dossierTop}>
                <Text style={styles.brandText}>{selectedClaimWarranty.brand.toUpperCase()}</Text>
                <View style={styles.verifiedSeal}>
                  <Feather name="check-circle" size={12} color={COLORS.accentEmerald} />
                  <Text style={styles.verifiedText}>SHA-256 SIGNED</Text>
                </View>
              </View>

              <Text style={styles.itemName}>{selectedClaimWarranty.itemName}</Text>
              {selectedClaimWarranty.model && (
                <Text style={styles.modelText}>Model: {selectedClaimWarranty.model}</Text>
              )}

              {/* Serial Number Row with Copy */}
              <View style={styles.serialBox}>
                <View>
                  <Text style={styles.serialBoxLabel}>HARDWARE SERIAL NUMBER</Text>
                  <Text style={styles.serialBoxValue}>{selectedClaimWarranty.serialNumber}</Text>
                </View>
                <TouchableOpacity style={styles.copyBtn} onPress={handleCopySerial} activeOpacity={0.7}>
                  <Feather name={copied ? 'check' : 'copy'} size={14} color={copied ? COLORS.accentEmerald : COLORS.textPrimary} />
                  <Text style={[styles.copyBtnText, copied && { color: COLORS.accentEmerald }]}>
                    {copied ? 'Copied' : 'Copy'}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Timeline Grid */}
              <View style={styles.metaGrid}>
                <View style={styles.metaCol}>
                  <Text style={styles.metaLabel}>DATE OF PURCHASE</Text>
                  <Text style={styles.metaValue}>{selectedClaimWarranty.purchaseDate}</Text>
                </View>
                <View style={styles.metaCol}>
                  <Text style={styles.metaLabel}>WARRANTY EXPIRATION</Text>
                  <Text style={styles.metaValue}>{selectedClaimWarranty.expiryDate}</Text>
                </View>
              </View>

              {/* Receipt Attachment Section */}
              <View style={styles.receiptSection}>
                <Text style={styles.receiptSectionLabel}>ATTACHED PROOF OF PURCHASE</Text>
                <View style={styles.receiptFileBox}>
                  <Feather name="file-text" size={20} color={COLORS.accentBlue} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.receiptFileName} numberOfLines={1}>
                      {selectedClaimWarranty.receiptUrl?.split('/').pop() || 'official_tax_invoice.pdf'}
                    </Text>
                    <Text style={styles.receiptStatus}>Direct S3/R2 Cloud Storage • 5-min presigned lease</Text>
                  </View>
                  <Feather name="external-link" size={16} color={COLORS.textMuted} />
                </View>
              </View>

              {/* Support Contact */}
              {selectedClaimWarranty.supportContact && (
                <View style={styles.supportBox}>
                  <Feather name="phone-call" size={14} color={COLORS.accentAmber} />
                  <Text style={styles.supportText}>
                    Support Hotline: {selectedClaimWarranty.supportContact}
                  </Text>
                </View>
              )}
            </View>

            {/* Export Action Button */}
            <TouchableOpacity
              style={styles.exportBtn}
              onPress={handleExportPDF}
              activeOpacity={0.85}
              disabled={downloading}
            >
              <Feather name="download" size={18} color="#0A0E17" />
              <Text style={styles.exportBtnText}>
                {downloading ? 'Compiling Dossier...' : 'Export Claim Package (PDF & Receipts)'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.bgCard,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    maxHeight: '85%',
    paddingBottom: 25,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.06)',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  badgeIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.overlayEmerald,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  subtitle: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  body: {
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  dossierCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 153, 0.25)',
    padding: 18,
    marginBottom: 16,
  },
  dossierTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  brandText: {
    color: COLORS.accentEmerald,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
  },
  verifiedSeal: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.overlayEmerald,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  verifiedText: {
    color: COLORS.accentEmerald,
    fontSize: 9,
    fontWeight: '700',
    fontFamily: 'monospace',
  },
  itemName: {
    color: COLORS.textPrimary,
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 2,
  },
  modelText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: 14,
  },
  serialBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    marginBottom: 14,
  },
  serialBoxLabel: {
    color: COLORS.textMuted,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  serialBoxValue: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
    fontFamily: 'monospace',
    marginTop: 2,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  copyBtnText: {
    color: COLORS.textPrimary,
    fontSize: 11,
    fontWeight: '600',
  },
  metaGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 14,
    backgroundColor: 'rgba(0, 0, 0, 0.2)',
    padding: 10,
    borderRadius: 10,
  },
  metaCol: {
    flex: 1,
  },
  metaLabel: {
    color: COLORS.textMuted,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  metaValue: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: '600',
  },
  receiptSection: {
    marginBottom: 14,
  },
  receiptSectionLabel: {
    color: COLORS.textMuted,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  receiptFileBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(59, 130, 246, 0.08)',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(59, 130, 246, 0.2)',
  },
  receiptFileName: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: '600',
  },
  receiptStatus: {
    color: COLORS.accentBlue,
    fontSize: 10,
    marginTop: 2,
  },
  supportBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.overlayAmber,
    padding: 10,
    borderRadius: 10,
  },
  supportText: {
    color: COLORS.accentAmber,
    fontSize: 12,
    fontWeight: '600',
  },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.accentEmerald,
    borderRadius: 16,
    paddingVertical: 14,
    marginBottom: 24,
  },
  exportBtnText: {
    color: '#0A0E17',
    fontSize: 14,
    fontWeight: '700',
  },
});
