import React, { useState } from 'react';
import { View, Text, StyleSheet, Modal, TextInput, TouchableOpacity, ScrollView } from 'react-native';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { COLORS } from '../theme/colors';
import { useApp } from '../context/AppContext';
import { noScrollbarProps } from '../utils/scrollStyles';

export const AddWarrantyModal: React.FC = () => {
  const { isAddWarModalOpen, setIsAddWarModalOpen, addWarranty } = useApp();

  const [itemName, setItemName] = useState('');
  const [brand, setBrand] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [supportContact, setSupportContact] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  const simulateOCRScan = () => {
    setIsScanning(true);
    setUploadProgress(15);

    setTimeout(() => setUploadProgress(55), 400);
    setTimeout(() => {
      setUploadProgress(100);
      setIsScanning(false);
      setItemName('iPad Pro 13" (M4 OLED)');
      setBrand('Apple');
      setSerialNumber('DLXR98402KP8');
      setSupportContact('+1 (800) 275-2273');
    }, 1000);
  };

  const handleSave = () => {
    if (!itemName.trim() || !brand.trim() || !serialNumber.trim()) return;

    addWarranty({
      itemName: itemName.trim(),
      brand: brand.trim(),
      serialNumber: serialNumber.trim(),
      purchaseDate: '2026-11-04',
      expiryDate: '2028-11-04', // 2 years
      receiptUrl: 'receipts/usr-101/scanned_proof_of_purchase.pdf',
      supportContact: supportContact.trim() || '+1 (800) 555-0199',
      supportUrl: 'https://support.manufacturer.com',
      notes: 'Hardware warranty certificate scanned and stored.',
    });

    setItemName('');
    setBrand('');
    setSerialNumber('');
    setSupportContact('');
    setUploadProgress(0);
    setIsAddWarModalOpen(false);
  };

  return (
    <Modal
      visible={isAddWarModalOpen}
      animationType="slide"
      transparent={true}
      onRequestClose={() => setIsAddWarModalOpen(false)}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.sheetHeader}>
            <View style={styles.titleRow}>
              <View style={[styles.iconCircle, { backgroundColor: COLORS.overlayBlue }]}>
                <Feather name="shield" size={18} color={COLORS.accentBlue} />
              </View>
              <Text style={styles.title}>Add Hardware Warranty</Text>
            </View>
            <TouchableOpacity onPress={() => setIsAddWarModalOpen(false)}>
              <Ionicons name="close" size={24} color={COLORS.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.formScroll} {...noScrollbarProps}>
            {/* Camera Edge-Detection Scanner Viewfinder */}
            <View style={styles.viewfinder}>
              <View style={styles.cornerTL} />
              <View style={styles.cornerTR} />
              <View style={styles.cornerBL} />
              <View style={styles.cornerBR} />

              <MaterialCommunityIcons name="line-scan" size={36} color={COLORS.accentBlue} />
              <Text style={styles.viewfinderText}>
                {isScanning ? 'Extracting OCR & Hash Signature...' : 'Align receipt or product serial number'}
              </Text>

              <TouchableOpacity style={styles.scanTriggerBtn} onPress={simulateOCRScan} activeOpacity={0.8}>
                <Feather name="camera" size={15} color="#FFF" />
                <Text style={styles.scanTriggerBtnText}>
                  {uploadProgress === 100 ? 'Re-Scan Receipt' : 'Scan & Auto-Extract'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Presigned Direct Cloud Upload Indicator */}
            {uploadProgress > 0 && (
              <View style={styles.uploadWidget}>
                <View style={styles.uploadWidgetHeader}>
                  <View style={styles.uploadTitleRow}>
                    <Feather name="lock" size={12} color={COLORS.accentBlue} />
                    <Text style={styles.uploadTitle}>
                      {uploadProgress < 100 ? 'Direct-to-Cloud Upload' : 'Document Saved & Hash Verified'}
                    </Text>
                  </View>
                  <Text style={styles.uploadPercent}>{uploadProgress}%</Text>
                </View>
                <View style={styles.uploadProgressBarTrack}>
                  <View style={[styles.uploadProgressBarFill, { width: `${uploadProgress}%` }]} />
                </View>
              </View>
            )}

            {/* Form Inputs */}
            <Text style={styles.inputLabel}>Product / Device Name</Text>
            <TextInput
              style={styles.textInput}
              placeholder="e.g. Sony WH-1000XM5, MacBook Pro"
              placeholderTextColor={COLORS.textMuted}
              value={itemName}
              onChangeText={setItemName}
            />

            <Text style={styles.inputLabel}>Brand / Manufacturer</Text>
            <TextInput
              style={styles.textInput}
              placeholder="e.g. Apple, Sony, Dyson"
              placeholderTextColor={COLORS.textMuted}
              value={brand}
              onChangeText={setBrand}
            />

            <Text style={styles.inputLabel}>Serial Number (Unique Identifier)</Text>
            <TextInput
              style={[styles.textInput, styles.monospaceInput]}
              placeholder="e.g. C02G401SMD6R"
              placeholderTextColor={COLORS.textMuted}
              value={serialNumber}
              onChangeText={setSerialNumber}
            />

            <Text style={styles.inputLabel}>Support Hotline or URL</Text>
            <TextInput
              style={styles.textInput}
              placeholder="e.g. +1 (800) 275-2273"
              placeholderTextColor={COLORS.textMuted}
              value={supportContact}
              onChangeText={setSupportContact}
            />

            {/* Save Button */}
            <TouchableOpacity style={styles.saveBtn} onPress={handleSave} activeOpacity={0.85}>
              <Text style={styles.saveBtnText}>Save Hardware Warranty</Text>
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
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.bgCard,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    maxHeight: '90%',
    paddingBottom: 30,
  },
  sheetHeader: {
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
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  formScroll: {
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  viewfinder: {
    height: 140,
    backgroundColor: 'rgba(59, 130, 246, 0.06)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(59, 130, 246, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    marginBottom: 14,
  },
  cornerTL: {
    position: 'absolute',
    top: 10,
    left: 10,
    width: 16,
    height: 16,
    borderTopWidth: 2,
    borderLeftWidth: 2,
    borderColor: COLORS.accentBlue,
  },
  cornerTR: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 16,
    height: 16,
    borderTopWidth: 2,
    borderRightWidth: 2,
    borderColor: COLORS.accentBlue,
  },
  cornerBL: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    width: 16,
    height: 16,
    borderBottomWidth: 2,
    borderLeftWidth: 2,
    borderColor: COLORS.accentBlue,
  },
  cornerBR: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    width: 16,
    height: 16,
    borderBottomWidth: 2,
    borderRightWidth: 2,
    borderColor: COLORS.accentBlue,
  },
  viewfinderText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 6,
    marginBottom: 8,
  },
  scanTriggerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.accentBlue,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
  },
  scanTriggerBtnText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '700',
  },
  uploadWidget: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
  },
  uploadWidgetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  uploadTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  uploadTitle: {
    color: COLORS.accentBlue,
    fontSize: 11,
    fontWeight: '600',
  },
  uploadPercent: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '700',
  },
  uploadProgressBarTrack: {
    height: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 2,
    overflow: 'hidden',
  },
  uploadProgressBarFill: {
    height: '100%',
    backgroundColor: COLORS.accentBlue,
  },
  inputLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
    marginTop: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  textInput: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    color: COLORS.textPrimary,
    fontSize: 15,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  monospaceInput: {
    fontFamily: 'monospace',
    letterSpacing: 1,
  },
  saveBtn: {
    backgroundColor: COLORS.accentBlue,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 22,
    marginBottom: 20,
  },
  saveBtnText: {
    color: '#FFF',
    fontSize: 15,
    fontWeight: '700',
  },
});
