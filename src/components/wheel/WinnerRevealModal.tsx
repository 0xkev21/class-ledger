import React, { useEffect } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { PressableScale } from '@/src/components/animated/PressableScale';
import { StatusPill } from '@/src/components/StatusPill';
import { useAppTheme, useTranslation } from '@/src/context/TreasuryContext';
import { fonts } from '@/src/theme';
import { Student } from '@/src/types';
import { EASE_OUT } from '@/src/utils/motion';
import { ConfettiBurst } from './ConfettiBurst';

export interface WinnerRevealModalProps {
  visible: boolean;
  student: Student | null;
  removeAfterPick: boolean;
  remainingAfterPick: number;
  onClose: () => void;
  onSpinAgain: () => void;
  onResetAndSpin: () => void;
}

export const WinnerRevealModal: React.FC<WinnerRevealModalProps> = ({
  visible,
  student,
  removeAfterPick,
  remainingAfterPick,
  onClose,
  onSpinAgain,
  onResetAndSpin,
}) => {
  const { palette, themeColor } = useAppTheme();
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();

  const scale = useSharedValue(0.92);
  const opacity = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      if (reducedMotion) {
        scale.set(1);
        opacity.set(1);
      } else {
        scale.set(0.92);
        opacity.set(0);
        opacity.set(withTiming(1, { duration: 220, easing: EASE_OUT }));
        scale.set(withSpring(1, { duration: 340, dampingRatio: 0.82 }));
      }
    } else {
      opacity.set(0);
      scale.set(0.92);
    }
  }, [visible, reducedMotion]);

  const cardAnimatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ scale: scale.get() }],
  }));

  if (!visible || !student) return null;

  const canSpinDirectly = !removeAfterPick || remainingAfterPick > 0;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

        <ConfettiBurst active={visible} accentColor={themeColor.primary} />

        <Animated.View
          style={[
            styles.card,
            {
              backgroundColor: palette.card,
              borderColor: palette.line,
            },
            cardAnimatedStyle,
          ]}
        >
          <View
            style={[
              styles.topAccentBar,
              { backgroundColor: themeColor.primary },
            ]}
          />

          <View style={styles.cardInner}>
            <Text
              style={[
                styles.eyebrow,
                { color: themeColor.text, fontFamily: fonts.monoMedium },
              ]}
            >
              {t.wheel.selectedLabel}
            </Text>

            {student.rollNumber ? (
              <View style={styles.rollWrap}>
                <StatusPill variant="neutral" mono label={student.rollNumber} />
              </View>
            ) : null}

            <Text
              selectable
              style={[
                styles.winnerName,
                { color: palette.ink, fontFamily: fonts.bold },
              ]}
            >
              {student.name}
            </Text>

            {removeAfterPick ? (
              <Text
                style={[
                  styles.noteText,
                  { color: palette.muted, fontFamily: fonts.regular },
                ]}
              >
                {t.wheel.removedFromWheelNote(remainingAfterPick)}
              </Text>
            ) : null}

            <View style={styles.actionsRow}>
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel={t.common.done}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  {
                    backgroundColor: palette.surface,
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.secondaryBtnText,
                    { color: palette.ink, fontFamily: fonts.medium },
                  ]}
                >
                  {t.common.done}
                </Text>
              </Pressable>

              <PressableScale
                onPress={canSpinDirectly ? onSpinAgain : onResetAndSpin}
                hapticFeedback="light"
                style={[
                  styles.primaryBtn,
                  { backgroundColor: themeColor.primary },
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    styles.primaryBtnText,
                    { color: themeColor.onPrimary, fontFamily: fonts.semibold },
                  ]}
                >
                  {canSpinDirectly ? t.wheel.spinAgain : t.wheel.resetAndSpin}
                </Text>
              </PressableScale>
            </View>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(22, 35, 42, 0.56)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 18,
    borderCurve: 'continuous',
    borderWidth: 1,
    overflow: 'hidden',
    zIndex: 20,
  },
  topAccentBar: {
    width: '100%',
    height: 3,
  },
  cardInner: {
    paddingHorizontal: 24,
    paddingTop: 22,
    paddingBottom: 22,
    alignItems: 'flex-start',
  },
  eyebrow: {
    fontSize: 11,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  rollWrap: {
    marginBottom: 8,
  },
  winnerName: {
    fontSize: 30,
    lineHeight: 40,
    marginBottom: 8,
  },
  noteText: {
    fontSize: 13,
    lineHeight: 20,
    marginBottom: 22,
  },
  actionsRow: {
    width: '100%',
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 12,
    borderCurve: 'continuous',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  secondaryBtnText: {
    fontSize: 14,
  },
  primaryBtn: {
    flex: 1.4,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 12,
    borderCurve: 'continuous',
  },
  primaryBtnText: {
    fontSize: 14,
  },
});
