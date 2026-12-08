import React, { useMemo, useState } from 'react';
import {
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Icon } from '../icons/Icon';
import { Theme } from '../theme/theme';
import { formatLocalIsoDate, parseLocalDate } from '../services/reminderScheduler';
import { normalizeFlexibleDate } from '../services/financeMath';

export interface DatePresetOption {
  label: string;
  isoDate: string;
}

interface DatePickerFieldProps {
  label: string;
  value: string;
  onChange: (isoDate: string) => void;
  theme: Theme;
  presets?: DatePresetOption[];
  helperText?: string;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const DatePickerField: React.FC<DatePickerFieldProps> = ({
  label,
  value,
  onChange,
  theme,
  presets,
  helperText,
}) => {
  const [open, setOpen] = useState(false);
  const parsedCurrent = parseLocalDate(value, 0, 0) || new Date();
  const [viewYear, setViewYear] = useState(parsedCurrent.getFullYear());
  const [viewMonth, setViewMonth] = useState(parsedCurrent.getMonth());
  const [manualDraft, setManualDraft] = useState(value);
  const [manualError, setManualError] = useState('');

  const todayIso = formatLocalIsoDate(new Date());

  const handleOpen = () => {
    const base = parseLocalDate(value, 0, 0) || new Date();
    setViewYear(base.getFullYear());
    setViewMonth(base.getMonth());
    setManualDraft(value || todayIso);
    setManualError('');
    setOpen(true);
  };

  const formattedDisplay = useMemo(() => {
    const d = parseLocalDate(value, 0, 0);
    if (!d) return 'Select date (YYYY-MM-DD)';
    const monthShort = MONTH_NAMES[d.getMonth()].slice(0, 3);
    return `${monthShort} ${d.getDate()}, ${d.getFullYear()} · ${formatLocalIsoDate(d)}`;
  }, [value]);

  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ day: number | null; iso: string | null }> = [];
    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ day: null, iso: null });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      cells.push({ day, iso });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ day: null, iso: null });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    const total = viewYear * 12 + viewMonth + delta;
    setViewYear(Math.floor(total / 12));
    setViewMonth(((total % 12) + 12) % 12);
  };

  const applyManualDate = () => {
    const normalized = normalizeFlexibleDate(manualDraft);
    if (!normalized) {
      setManualError('Use valid YYYY-MM-DD format (e.g. 2026-12-08)');
      return;
    }
    setManualError('');
    onChange(normalized);
    setOpen(false);
  };

  return (
    <View>
      <Text style={[styles.label, { color: theme.text2 }]}>{label}</Text>

      <TouchableOpacity
        style={[
          styles.fieldBtn,
          { backgroundColor: theme.surface2, borderColor: theme.line },
        ]}
        onPress={handleOpen}
        activeOpacity={0.75}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Icon name="clock" size={16} color="#00e599" />
          <Text
            style={[
              styles.fieldValue,
              { color: parseLocalDate(value, 0, 0) ? theme.text : theme.text3 },
            ]}
          >
            {formattedDisplay}
          </Text>
        </View>
        <Text style={[styles.changeLabel, { color: '#00e599' }]}>Pick</Text>
      </TouchableOpacity>

      {presets && presets.length > 0 && (
        <View style={styles.presetsRow}>
          {presets.map((p) => {
            const isSelected = value === p.isoDate;
            return (
              <TouchableOpacity
                key={p.label}
                style={[
                  styles.presetPill,
                  isSelected
                    ? { backgroundColor: theme.accent, borderColor: theme.accent }
                    : { backgroundColor: theme.surface2, borderColor: theme.line },
                ]}
                onPress={() => onChange(p.isoDate)}
                activeOpacity={0.75}
              >
                <Text
                  style={[
                    styles.presetText,
                    { color: isSelected ? theme.accentText : theme.text2 },
                  ]}
                >
                  {p.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {helperText ? (
        <Text style={[styles.helperText, { color: theme.text3 }]}>{helperText}</Text>
      ) : null}

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.modalOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setOpen(false)}
          />
          <View
            style={[
              styles.calendarCard,
              { backgroundColor: theme.surface, borderColor: theme.line },
            ]}
          >
            <View style={styles.calendarHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <TouchableOpacity
                  style={[styles.navBtn, { backgroundColor: theme.surface2, borderColor: theme.line }]}
                  onPress={() => setViewYear((y) => y - 1)}
                >
                  <Text style={[styles.navBtnText, { color: theme.text2 }]}>-1y</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.navBtn, { backgroundColor: theme.surface2, borderColor: theme.line }]}
                  onPress={() => shiftMonth(-1)}
                >
                  <Icon name="arrowLeft" size={14} color={theme.text} />
                </TouchableOpacity>
              </View>

              <Text style={[styles.monthTitle, { color: theme.text }]}>
                {MONTH_NAMES[viewMonth]} {viewYear}
              </Text>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <TouchableOpacity
                  style={[styles.navBtn, { backgroundColor: theme.surface2, borderColor: theme.line }]}
                  onPress={() => shiftMonth(1)}
                >
                  <Icon name="chevron" size={14} color={theme.text} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.navBtn, { backgroundColor: theme.surface2, borderColor: theme.line }]}
                  onPress={() => setViewYear((y) => y + 1)}
                >
                  <Text style={[styles.navBtnText, { color: theme.text2 }]}>+1y</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.weekdaysRow}>
              {WEEKDAYS.map((wd) => (
                <Text key={wd} style={[styles.weekdayText, { color: theme.text3 }]}>
                  {wd}
                </Text>
              ))}
            </View>

            <View style={styles.gridWrap}>
              {calendarCells.map((cell, idx) => {
                if (!cell.day || !cell.iso) {
                  return <View key={`empty_${idx}`} style={styles.dayCell} />;
                }
                const isSelected = cell.iso === value;
                const isToday = cell.iso === todayIso;
                return (
                  <TouchableOpacity
                    key={cell.iso}
                    style={[
                      styles.dayCell,
                      isSelected && { backgroundColor: '#00e599', borderRadius: 10 },
                      !isSelected && isToday && {
                        borderWidth: 1,
                        borderColor: '#00e599',
                        borderRadius: 10,
                      },
                    ]}
                    onPress={() => {
                      onChange(cell.iso!);
                      setOpen(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.dayText,
                        { color: isSelected ? '#051a12' : theme.text },
                        isSelected && { fontWeight: '800' },
                      ]}
                    >
                      {cell.day}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Quick YYYY-MM-DD manual fallback */}
            <View style={[styles.manualRow, { borderTopColor: theme.line }]}>
              <TextInput
                style={[
                  styles.manualInput,
                  {
                    backgroundColor: theme.surface2,
                    color: theme.text,
                    borderColor: manualError ? '#ef4444' : theme.line,
                  },
                ]}
                value={manualDraft}
                onChangeText={(t) => {
                  setManualDraft(t);
                  if (manualError) setManualError('');
                }}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={theme.text3}
                autoCapitalize="none"
              />
              <TouchableOpacity
                style={[styles.applyBtn, { backgroundColor: theme.accent }]}
                onPress={applyManualDate}
              >
                <Text style={[styles.applyBtnText, { color: theme.accentText }]}>Apply</Text>
              </TouchableOpacity>
            </View>
            {manualError ? <Text style={styles.errorText}>{manualError}</Text> : null}

            <TouchableOpacity
              style={[styles.closeBtn, { backgroundColor: theme.surface2, borderColor: theme.line }]}
              onPress={() => setOpen(false)}
            >
              <Text style={[styles.closeBtnText, { color: theme.text2 }]}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  label: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  fieldBtn: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fieldValue: {
    fontSize: 14,
    fontWeight: '600',
  },
  changeLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  presetsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  presetPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
  },
  presetText: {
    fontSize: 11,
    fontWeight: '600',
  },
  helperText: {
    fontSize: 11,
    marginTop: 5,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.68)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  calendarCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  navBtn: {
    paddingHorizontal: 8,
    height: 30,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  monthTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  weekdaysRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  weekdayText: {
    width: '14.2857%',
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '700',
  },
  gridWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.2857%',
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayText: {
    fontSize: 13,
    fontWeight: '500',
  },
  manualRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  manualInput: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    fontSize: 13,
  },
  applyBtn: {
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  applyBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  errorText: {
    color: '#ef4444',
    fontSize: 11,
    marginTop: 4,
  },
  closeBtn: {
    marginTop: 10,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
