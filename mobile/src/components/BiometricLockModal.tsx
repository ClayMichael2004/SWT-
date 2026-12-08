import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Modal, TouchableOpacity } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import * as LocalAuthentication from 'expo-local-authentication';
import { COLORS } from '../theme/colors';
import { useApp } from '../context/AppContext';
import { storage } from '../services/storage';

export const BiometricLockModal: React.FC = () => {
  const { isLocked, unlockApp } = useApp();
  const [pin, setPin] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [failedAttempts, setFailedAttempts] = useState<number>(0);
  const [isLockedOut, setIsLockedOut] = useState<boolean>(false);
  const [lockoutSeconds, setLockoutSeconds] = useState<number>(0);

  useEffect(() => {
    let timer: any;
    if (lockoutSeconds > 0) {
      timer = setInterval(() => {
        setLockoutSeconds((prev) => {
          if (prev <= 1) {
            setIsLockedOut(false);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [lockoutSeconds]);

  if (!isLocked) return null;

  const handleKeyPress = async (num: string) => {
    if (isLockedOut) return;

    if (pin.length < 6) {
      const nextPin = pin + num;
      setPin(nextPin);
      if (nextPin.length === 6) {
        // Authenticate against stored user credentials
        const auth = await storage.loadAuth();
        const users = await storage.loadRegisteredUsers();
        const targetUser = auth.user || (users.length > 0 ? users[0] : null);

        if (targetUser && storage.verifyUserPin(targetUser, nextPin)) {
          // Success: reset attempts and unlock
          setFailedAttempts(0);
          setErrorMessage('');
          setPin('');
          unlockApp();
        } else {
          // Failure: register failed attempt
          const newAttempts = failedAttempts + 1;
          setFailedAttempts(newAttempts);
          setPin('');

          if (newAttempts >= 5) {
            setIsLockedOut(true);
            setLockoutSeconds(30);
            setErrorMessage('Too many failed attempts. Locked for 30s.');
          } else {
            setErrorMessage(`Incorrect PIN. ${5 - newAttempts} attempt(s) remaining.`);
          }
        }
      }
    }
  };

  const handleDelete = () => {
    if (isLockedOut) return;
    setPin((prev) => prev.slice(0, -1));
    if (errorMessage) setErrorMessage('');
  };

  const handleBiometricTouch = async () => {
    if (isLockedOut) return;

    try {
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();

      if (!hasHardware || !isEnrolled) {
        setErrorMessage('Biometrics unavailable on this device. Use PIN.');
        return;
      }

      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Unlock SWT',
        fallbackLabel: 'Enter 6-digit PIN',
        cancelLabel: 'Cancel',
        disableDeviceFallback: false,
      });

      if (result.success) {
        setFailedAttempts(0);
        setErrorMessage('');
        setPin('');
        unlockApp();
      } else {
        setErrorMessage('Biometric verification failed.');
      }
    } catch (err: any) {
      setErrorMessage('Biometric authentication could not be completed.');
    }
  };

  return (
    <Modal visible={isLocked} animationType="fade" transparent={false}>
      <View style={styles.container}>
        {/* Shield Header */}
        <View style={styles.header}>
          <View style={styles.shieldWrapper}>
            <MaterialCommunityIcons name="shield-lock" size={44} color={COLORS.accentEmerald} />
          </View>
          <Text style={styles.title}>SWT</Text>
          <Text style={styles.subtitle}>Protected App Locked</Text>
          <Text style={styles.tenantText}>tenant: usr_0d9af02c • Argon2id</Text>
        </View>

        {/* Biometric Trigger */}
        <TouchableOpacity style={styles.bioRing} onPress={handleBiometricTouch} activeOpacity={0.7}>
          <MaterialCommunityIcons name="face-recognition" size={48} color={COLORS.accentEmerald} />
          <Text style={styles.bioText}>Touch for Face ID / Biometrics</Text>
        </TouchableOpacity>

        {/* 6-Digit PIN Dots */}
        <View style={styles.pinDotsRow}>
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <View
              key={idx}
              style={[
                styles.pinDot,
                pin.length > idx && styles.pinDotFilled,
              ]}
            />
          ))}
        </View>

        {/* Error / Lockout Notice */}
        {errorMessage ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>
              {isLockedOut ? `Locked out (${lockoutSeconds}s)` : errorMessage}
            </Text>
          </View>
        ) : null}

        {/* Keypad */}
        <View style={styles.keypad}>
          {[
            ['1', '2', '3'],
            ['4', '5', '6'],
            ['7', '8', '9'],
            ['bio', '0', 'del'],
          ].map((row, rIdx) => (
            <View key={rIdx} style={styles.keyRow}>
              {row.map((item, cIdx) => {
                if (item === 'bio') {
                  return (
                    <TouchableOpacity
                      key={cIdx}
                      style={styles.keyBtn}
                      onPress={handleBiometricTouch}
                    >
                      <Feather name="shield" size={20} color={COLORS.accentEmerald} />
                    </TouchableOpacity>
                  );
                }
                if (item === 'del') {
                  return (
                    <TouchableOpacity
                      key={cIdx}
                      style={styles.keyBtn}
                      onPress={handleDelete}
                    >
                      <Feather name="delete" size={20} color={COLORS.textSecondary} />
                    </TouchableOpacity>
                  );
                }
                return (
                  <TouchableOpacity
                    key={cIdx}
                    style={styles.keyBtn}
                    onPress={() => handleKeyPress(item)}
                  >
                    <Text style={styles.keyText}>{item}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
        </View>

        {/* Footer */}
        <Text style={styles.footerText}>
          Offline SQLite local cipher • Zero telemetry leaks
        </Text>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bgPrimary,
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 50,
    paddingHorizontal: 20,
  },
  header: {
    alignItems: 'center',
    marginTop: 20,
  },
  shieldWrapper: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLORS.overlayEmerald,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 153, 0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  subtitle: {
    color: COLORS.accentEmerald,
    fontSize: 13,
    fontWeight: '600',
    marginTop: 4,
  },
  tenantText: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontFamily: 'monospace',
    marginTop: 6,
  },
  bioRing: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 20,
    backgroundColor: COLORS.bgCard,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    gap: 8,
  },
  bioText: {
    color: COLORS.accentEmerald,
    fontSize: 12,
    fontWeight: '600',
  },
  pinDotsRow: {
    flexDirection: 'row',
    gap: 16,
    marginVertical: 10,
  },
  pinDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: COLORS.borderSubtle,
    backgroundColor: 'transparent',
  },
  pinDotFilled: {
    backgroundColor: COLORS.accentEmerald,
    borderColor: COLORS.accentEmerald,
  },
  keypad: {
    width: '100%',
    maxWidth: 280,
    gap: 14,
  },
  keyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  keyBtn: {
    width: 65,
    height: 65,
    borderRadius: 32.5,
    backgroundColor: COLORS.bgCard,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: {
    color: COLORS.textPrimary,
    fontSize: 22,
    fontWeight: '600',
  },
  footerText: {
    color: COLORS.textMuted,
    fontSize: 11,
    textAlign: 'center',
  },
  errorBox: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.3)',
    marginVertical: 4,
  },
  errorText: {
    color: '#EF4444',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
});
