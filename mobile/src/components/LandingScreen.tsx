import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
} from 'react-native';
import Svg, { Path, Circle, Line, Rect } from 'react-native-svg';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface LandingScreenProps {
  onLogin: () => void;
  onSignup: () => void;
}

export const LandingScreen: React.FC<LandingScreenProps> = ({
  onLogin,
  onSignup,
}) => {
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.root,
        {
          paddingTop: Math.max(insets.top + 28, Platform.OS === 'android' ? 56 : 52),
          paddingBottom: Math.max(insets.bottom + 24, 34),
        },
      ]}
    >
      <StatusBar style="dark" />

      {/* Top Brand Mark (matches existing SWT emblem with clean arc, rays & wave) */}
      <View style={styles.brandBlock}>
        <Svg width={120} height={64} viewBox="0 0 120 64" fill="none">
          <Path
            d="M24 14 Q45 6 62 12"
            stroke="#151922"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <Line x1="68" y1="10" x2="73" y2="2" stroke="#8E9AA8" strokeWidth="2" strokeLinecap="round" />
          <Line x1="76" y1="13" x2="86" y2="6" stroke="#8E9AA8" strokeWidth="2" strokeLinecap="round" />
          <Line x1="78" y1="19" x2="90" y2="17" stroke="#8E9AA8" strokeWidth="2" strokeLinecap="round" />
          <Path
            d="M32 54 Q45 48 59 54 T86 54"
            stroke="#151922"
            strokeWidth="2"
            strokeLinecap="round"
            fill="none"
          />
        </Svg>
        <Text style={styles.brandLetters}>SWT</Text>
        <Text style={styles.brandCaption}>Subscriptions &amp; warranties</Text>
      </View>

      {/* Centerpiece: Clock & Hourglass framed cleanly + Editorial Copy */}
      <View style={styles.centerBlock}>
        <View style={styles.emblemCard}>
          {/* Existing Green Clock (crisp vector) */}
          <View style={styles.emblemHalf}>
            <Svg width={86} height={86} viewBox="0 0 100 100" fill="none">
              <Circle cx="50" cy="50" r="44" fill="#67CE4A" stroke="#2A6B1F" strokeWidth="3.5" />
              <Circle cx="50" cy="50" r="34" fill="#FAFEEF" stroke="#2A6B1F" strokeWidth="2.5" />
              {/* Dial ticks */}
              <Line x1="50" y1="21" x2="50" y2="26" stroke="#2A6B1F" strokeWidth="2.5" strokeLinecap="round" />
              <Line x1="50" y1="74" x2="50" y2="79" stroke="#2A6B1F" strokeWidth="2.5" strokeLinecap="round" />
              <Line x1="21" y1="50" x2="26" y2="50" stroke="#2A6B1F" strokeWidth="2.5" strokeLinecap="round" />
              <Line x1="74" y1="50" x2="79" y2="50" stroke="#2A6B1F" strokeWidth="2.5" strokeLinecap="round" />
              <Line x1="65" y1="25" x2="62.5" y2="29.5" stroke="#2A6B1F" strokeWidth="2" strokeLinecap="round" />
              <Line x1="75" y1="35.5" x2="70.5" y2="38" stroke="#2A6B1F" strokeWidth="2" strokeLinecap="round" />
              <Line x1="75" y1="64.5" x2="70.5" y2="62" stroke="#2A6B1F" strokeWidth="2" strokeLinecap="round" />
              <Line x1="65" y1="75" x2="62.5" y2="70.5" stroke="#2A6B1F" strokeWidth="2" strokeLinecap="round" />
              <Line x1="35" y1="75" x2="37.5" y2="70.5" stroke="#2A6B1F" strokeWidth="2" strokeLinecap="round" />
              <Line x1="25" y1="64.5" x2="29.5" y2="62" stroke="#2A6B1F" strokeWidth="2" strokeLinecap="round" />
              <Line x1="25" y1="35.5" x2="29.5" y2="38" stroke="#2A6B1F" strokeWidth="2" strokeLinecap="round" />
              <Line x1="35" y1="25" x2="37.5" y2="29.5" stroke="#2A6B1F" strokeWidth="2" strokeLinecap="round" />
              {/* Hands */}
              <Line x1="50" y1="50" x2="50" y2="30" stroke="#1E4D16" strokeWidth="3.5" strokeLinecap="round" />
              <Line x1="50" y1="50" x2="66" y2="55" stroke="#1E4D16" strokeWidth="3.5" strokeLinecap="round" />
              <Circle cx="50" cy="50" r="4" fill="#1E4D16" />
            </Svg>
          </View>

          <View style={styles.emblemDivider} />

          {/* Existing Hourglass (crisp vector) */}
          <View style={styles.emblemHalf}>
            <Svg width={80} height={86} viewBox="0 0 90 100" fill="none">
              {/* Top & bottom caps */}
              <Rect x="16" y="10" width="58" height="8" rx="2" fill="#151922" />
              <Rect x="16" y="82" width="58" height="8" rx="2" fill="#151922" />
              {/* Outer glass */}
              <Path
                d="M23 18 C23 36 39 45 42 50 C39 55 23 64 23 82 L67 82 C67 64 51 55 48 50 C51 45 67 36 67 18 Z"
                stroke="#151922"
                strokeWidth="3.2"
                strokeLinejoin="round"
                fill="#FFFFFF"
              />
              {/* Top sand */}
              <Path
                d="M30 28 Q45 33 60 28 C58 37 49 43 45 45 C41 43 32 37 30 28 Z"
                fill="#151922"
              />
              {/* Falling sand grains */}
              <Circle cx="45" cy="54" r="1.8" fill="#151922" />
              <Circle cx="45" cy="61" r="1.8" fill="#151922" />
              {/* Bottom sand */}
              <Path
                d="M27 81 C29 69 38 66 45 66 C52 66 61 69 63 81 Z"
                fill="#151922"
              />
            </Svg>
          </View>
        </View>

        <Text style={styles.headlineDark}>We&apos;ll remind you</Text>
        <Text style={styles.headlineGreen}>before your time&apos;s up.</Text>
        <Text style={styles.subtitle}>
          Keep every bill and warranty in one calm place.
        </Text>
      </View>

      {/* Bottom Action Dock */}
      <View style={styles.actionsBlock}>
        <TouchableOpacity
          style={styles.signupBtn}
          onPress={onSignup}
          activeOpacity={0.85}
        >
          <Text style={styles.signupBtnText}>Sign Up</Text>
          <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
            <Path
              d="M5 12h14m-6-6 6 6-6 6"
              stroke="#FFFFFF"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.loginBtn}
          onPress={onLogin}
          activeOpacity={0.85}
        >
          <Text style={styles.loginBtnText}>Log In</Text>
          <View style={styles.loginIconCircle}>
            <Svg width={15} height={15} viewBox="0 0 24 24" fill="none">
              <Circle cx="12" cy="8" r="4" fill="#151922" />
              <Path
                d="M4 20c0-3.8 3.6-6 8-6s8 2.2 8 6"
                fill="#151922"
              />
            </Svg>
          </View>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 24,
    justifyContent: 'space-between',
  },
  brandBlock: {
    alignItems: 'center',
  },
  brandLetters: {
    marginTop: -46,
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: 3,
    color: '#151922',
  },
  brandCaption: {
    marginTop: 18,
    fontSize: 13,
    fontWeight: '500',
    color: '#697386',
  },
  centerBlock: {
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  emblemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    maxWidth: 320,
    backgroundColor: '#F6F8F6',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E5ECE7',
    paddingVertical: 22,
    paddingHorizontal: 14,
    marginBottom: 28,
  },
  emblemHalf: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemDivider: {
    width: 1,
    height: 76,
    backgroundColor: '#DCE4DE',
  },
  headlineDark: {
    fontSize: 28,
    fontWeight: '800',
    color: '#151922',
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  headlineGreen: {
    fontSize: 28,
    fontWeight: '800',
    color: '#2E9E3B',
    letterSpacing: -0.5,
    textAlign: 'center',
    marginTop: 2,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: '#5A6577',
    textAlign: 'center',
    marginTop: 12,
    maxWidth: 280,
  },
  actionsBlock: {
    width: '100%',
    maxWidth: 360,
    alignSelf: 'center',
    gap: 12,
  },
  signupBtn: {
    height: 54,
    borderRadius: 27,
    backgroundColor: '#3BB54A',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  signupBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  loginBtn: {
    height: 54,
    borderRadius: 27,
    backgroundColor: '#151922',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  loginBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  loginIconCircle: {
    position: 'absolute',
    right: 10,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
