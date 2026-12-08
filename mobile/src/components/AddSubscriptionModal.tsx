import React, { useState } from 'react';
import { View, Text, StyleSheet, Modal, TextInput, TouchableOpacity, ScrollView } from 'react-native';
import { Feather, Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme/colors';
import { useApp } from '../context/AppContext';
import { BillingCycle } from '../types';
import { noScrollbarProps } from '../utils/scrollStyles';

export const AddSubscriptionModal: React.FC = () => {
  const { isAddSubModalOpen, setIsAddSubModalOpen, addSubscription, activeCurrency } = useApp();

  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<'Streaming' | 'DevOps' | 'Productivity' | 'Fitness' | 'Utilities'>('Streaming');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [reminderDays, setReminderDays] = useState<number>(3);

  const categories: Array<'Streaming' | 'DevOps' | 'Productivity' | 'Fitness' | 'Utilities'> = [
    'Streaming',
    'DevOps',
    'Productivity',
    'Fitness',
    'Utilities',
  ];

  const cycles: BillingCycle[] = ['weekly', 'monthly', 'quarterly', 'yearly'];

  const handleSave = () => {
    if (!name.trim() || !amount.trim()) return;
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) return;

    addSubscription({
      name: name.trim(),
      category,
      amount: parsedAmount,
      currency: activeCurrency,
      billingCycle,
      nextBillingDate: '2026-11-20',
      reminderDaysBefore: reminderDays,
      isActive: true,
      brandColor: category === 'DevOps' ? '#3B82F6' : category === 'Streaming' ? '#E50914' : '#00E599',
    });

    // Reset & close
    setName('');
    setAmount('');
    setIsAddSubModalOpen(false);
  };

  return (
    <Modal
      visible={isAddSubModalOpen}
      animationType="slide"
      transparent={true}
      onRequestClose={() => setIsAddSubModalOpen(false)}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.sheetHeader}>
            <View style={styles.titleRow}>
              <View style={styles.iconCircle}>
                <Feather name="plus-circle" size={18} color={COLORS.accentEmerald} />
              </View>
              <Text style={styles.title}>Track New Subscription</Text>
            </View>
            <TouchableOpacity onPress={() => setIsAddSubModalOpen(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close" size={24} color={COLORS.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.formScroll} {...noScrollbarProps}>
            {/* Service Name Input */}
            <Text style={styles.inputLabel}>Service Name</Text>
            <TextInput
              style={styles.textInput}
              placeholder="e.g. OpenAI ChatGPT Plus, Figma, Netflix"
              placeholderTextColor={COLORS.textMuted}
              value={name}
              onChangeText={setName}
            />

            {/* Amount Input */}
            <Text style={styles.inputLabel}>Recurring Amount ({activeCurrency})</Text>
            <TextInput
              style={styles.textInput}
              placeholder="0.00"
              placeholderTextColor={COLORS.textMuted}
              keyboardType="decimal-pad"
              value={amount}
              onChangeText={setAmount}
            />

            {/* Category Select */}
            <Text style={styles.inputLabel}>Category</Text>
            <View style={styles.chipRow}>
              {categories.map((cat) => (
                <TouchableOpacity
                  key={cat}
                  style={[styles.chip, category === cat && styles.chipActive]}
                  onPress={() => setCategory(cat)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.chipText, category === cat && styles.chipTextActive]}>
                    {cat}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Billing Cycle */}
            <Text style={styles.inputLabel}>Billing Cycle</Text>
            <View style={styles.chipRow}>
              {cycles.map((cyc) => (
                <TouchableOpacity
                  key={cyc}
                  style={[styles.chip, billingCycle === cyc && styles.chipActive]}
                  onPress={() => setBillingCycle(cyc)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.chipText, billingCycle === cyc && styles.chipTextActive]}>
                    {cyc}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Reminder Days Before */}
            <Text style={styles.inputLabel}>Proactive Renewal Alert</Text>
            <View style={styles.chipRow}>
              {[1, 3, 5, 7].map((days) => (
                <TouchableOpacity
                  key={days}
                  style={[styles.chip, reminderDays === days && styles.chipActive]}
                  onPress={() => setReminderDays(days)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.chipText, reminderDays === days && styles.chipTextActive]}>
                    {days} days before
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Save Button */}
            <TouchableOpacity style={styles.saveBtn} onPress={handleSave} activeOpacity={0.85}>
              <Text style={styles.saveBtnText}>Save Subscription</Text>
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
    maxHeight: '85%',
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
    backgroundColor: COLORS.overlayEmerald,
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
    paddingTop: 16,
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
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  chip: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    paddingHorizontal: 12,
    paddingVertical: 8,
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
    textTransform: 'capitalize',
  },
  chipTextActive: {
    color: COLORS.accentEmerald,
    fontWeight: '700',
  },
  saveBtn: {
    backgroundColor: COLORS.accentEmerald,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 24,
    marginBottom: 20,
  },
  saveBtnText: {
    color: '#0A0E17',
    fontSize: 15,
    fontWeight: '700',
  },
});
