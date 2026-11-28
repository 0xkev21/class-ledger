import {
  ArrowLeft,
  Check,
  Clock,
  RotateCcw,
  Shuffle,
  Users,
} from 'lucide-react-native';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { DesktopTopNav } from '@/src/components/DesktopTopNav';
import { EmptyState } from '@/src/components/EmptyState';
import { NativeIcon } from '@/src/components/NativeIcon';
import { SearchBar } from '@/src/components/SearchBar';
import { ToastNotification } from '@/src/components/ToastNotification';
import { AnimatedSegmentedControl } from '@/src/components/animated/AnimatedSegmentedControl';
import { DragDismissSheet } from '@/src/components/animated/DragDismissSheet';
import { PressableScale } from '@/src/components/animated/PressableScale';
import { SpinWheelCanvas } from '@/src/components/wheel/SpinWheelCanvas';
import { WinnerRevealModal } from '@/src/components/wheel/WinnerRevealModal';
import { useAppTheme, useTreasury } from '@/src/context/TreasuryContext';
import {
  INITIAL_WHEEL_STATE,
  loadWheelState,
  MAX_WHEEL_HISTORY,
  saveWheelState,
} from '@/src/storage/wheel';
import { fonts } from '@/src/theme';
import { Student, WheelPersistedState, WheelPickRecord } from '@/src/types';
import { Haptics } from '@/src/utils/haptics';
import { EASE_OUT } from '@/src/utils/motion';

function shuffleIds(ids: string[]): string[] {
  const copy = [...ids];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function formatPickTimestamp(iso: string): string {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    const now = new Date();
    const isSameDay =
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate();
    const timeStr = date.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
    if (isSameDay) return timeStr;
    const dateStr = date.toLocaleDateString([], {
      month: 'short',
      day: 'numeric',
    });
    return `${dateStr} • ${timeStr}`;
  } catch {
    return '';
  }
}

interface AnimatedToggleProps {
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  activeColor: string;
  inactiveColor: string;
  accessibilityLabel?: string;
}

const AnimatedToggle: React.FC<AnimatedToggleProps> = ({
  value,
  onValueChange,
  disabled = false,
  activeColor,
  inactiveColor,
  accessibilityLabel,
}) => {
  const reducedMotion = useReducedMotion();
  const offsetX = useSharedValue(value ? 20 : 0);

  useEffect(() => {
    offsetX.set(
      reducedMotion
        ? value
          ? 20
          : 0
        : withTiming(value ? 20 : 0, {
            duration: 180,
            easing: EASE_OUT,
          })
    );
  }, [value, reducedMotion, offsetX]);

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offsetX.get() }],
  }));

  return (
    <Pressable
      onPress={() => onValueChange(!value)}
      disabled={disabled}
      hitSlop={8}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled }}
      style={[
        styles.toggleTrack,
        {
          backgroundColor: value ? activeColor : inactiveColor,
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      <Animated.View style={[styles.toggleThumb, thumbStyle]} />
    </Pressable>
  );
};

export default function WheelScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const isWeb = Platform.OS === 'web';
  const reducedMotion = useReducedMotion();

  const { students, t } = useTreasury();
  const { palette, themeColor } = useAppTheme();

  // Mount guard on web keeps static SSR and client hydration identical
  const [hasMounted, setHasMounted] = useState(!isWeb);
  useEffect(() => {
    setHasMounted(true);
  }, []);
  const isDesktop = hasMounted && width >= 1024;

  const [wheelState, setWheelState] = useState<WheelPersistedState>(INITIAL_WHEEL_STATE);
  const hydratedRef = useRef(false);

  const [wheelOrderIds, setWheelOrderIds] = useState<string[]>(() =>
    students.map((s) => s.id)
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [desktopTab, setDesktopTab] = useState<'participants' | 'history'>('participants');
  const [showParticipantsSheet, setShowParticipantsSheet] = useState(false);
  const [showHistorySheet, setShowHistorySheet] = useState(false);

  const [isSpinning, setIsSpinning] = useState(false);
  const [winnerStudent, setWinnerStudent] = useState<Student | null>(null);
  const [showWinnerModal, setShowWinnerModal] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const rotation = useSharedValue(0);
  const isSpinningSV = useSharedValue(false);
  const pendingAutoSpinRef = useRef(false);

  // Load persisted wheel state on mount
  useEffect(() => {
    let cancelled = false;
    loadWheelState().then((loaded) => {
      if (cancelled) return;
      setWheelState(loaded);
      hydratedRef.current = true;
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist wheel state locally whenever it changes after initial hydration
  useEffect(() => {
    if (!hydratedRef.current) return;
    void saveWheelState(wheelState);
  }, [wheelState]);

  // Keep wheelOrderIds synced with Roster additions/deletions without losing shuffle order
  useEffect(() => {
    const validIds = new Set(students.map((s) => s.id));
    setWheelOrderIds((prev) => {
      const preserved = prev.filter((id) => validIds.has(id));
      const preservedSet = new Set(preserved);
      const added = students.filter((s) => !preservedSet.has(s.id)).map((s) => s.id);
      if (preserved.length === prev.length && added.length === 0) {
        return prev;
      }
      return [...preserved, ...added];
    });
  }, [students]);

  // Cancel any active animation cleanly on unmount
  useEffect(() => {
    return () => {
      cancelAnimation(rotation);
      isSpinningSV.set(false);
    };
  }, [rotation, isSpinningSV]);

  const studentById = useMemo(() => {
    const map = new Map<string, Student>();
    for (const s of students) {
      map.set(s.id, s);
    }
    return map;
  }, [students]);

  const orderedStudents = useMemo(() => {
    const result: Student[] = [];
    for (const id of wheelOrderIds) {
      const s = studentById.get(id);
      if (s) result.push(s);
    }
    return result;
  }, [wheelOrderIds, studentById]);

  const excludedSet = useMemo(
    () => new Set(wheelState.excludedStudentIds),
    [wheelState.excludedStudentIds]
  );

  const removedSet = useMemo(
    () => new Set(wheelState.removedStudentIds),
    [wheelState.removedStudentIds]
  );

  const presentStudents = useMemo(
    () => orderedStudents.filter((s) => !excludedSet.has(s.id)),
    [orderedStudents, excludedSet]
  );

  const activeStudents = useMemo(() => {
    if (!wheelState.removeAfterPick) return presentStudents;
    return presentStudents.filter((s) => !removedSet.has(s.id));
  }, [presentStudents, removedSet, wheelState.removeAfterPick]);

  const filteredRosterStudents = useMemo(() => {
    if (!searchQuery.trim()) return students;
    const q = searchQuery.toLowerCase().trim();
    return students.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.rollNumber?.toLowerCase().includes(q)
    );
  }, [students, searchQuery]);

  const handleBack = () => {
    Haptics.selectionAsync();
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/roster');
    }
  };

  const handleSpinComplete = useCallback(
    (winner: Student) => {
      isSpinningSV.set(false);
      setIsSpinning(false);
      void Haptics.notificationSuccessAsync();

      const record: WheelPickRecord = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        studentId: winner.id,
        studentName: winner.name,
        rollNumber: winner.rollNumber,
        pickedAt: new Date().toISOString(),
      };

      setWheelState((prev) => ({
        ...prev,
        removedStudentIds: prev.removeAfterPick
          ? prev.removedStudentIds.includes(winner.id)
            ? prev.removedStudentIds
            : [...prev.removedStudentIds, winner.id]
          : prev.removedStudentIds,
        history: [record, ...prev.history].slice(0, MAX_WHEEL_HISTORY),
      }));

      setWinnerStudent(winner);
      setShowWinnerModal(true);
    },
    [isSpinningSV]
  );

  const handleSpin = useCallback(() => {
    if (isSpinning || activeStudents.length === 0) return;

    setShowWinnerModal(false);
    setIsSpinning(true);
    isSpinningSV.set(true);
    void Haptics.impactMediumAsync();

    const count = activeStudents.length;
    const winnerIndex = Math.floor(Math.random() * count);
    const winner = activeStudents[winnerIndex];

    const sliceAngle = 360 / count;
    const margin = Math.min(sliceAngle * 0.18, 6);
    const offsetInSlice =
      count === 1
        ? Math.random() * 360
        : margin + Math.random() * (sliceAngle - 2 * margin);
    const targetWheelAngle = winnerIndex * sliceAngle + offsetInSlice;
    const targetMod = (((360 - targetWheelAngle) % 360) + 360) % 360;

    const currentR = rotation.get();
    const currentMod = ((currentR % 360) + 360) % 360;
    const deltaMod = (((targetMod - currentMod) % 360) + 360) % 360;

    let targetR: number;
    let duration: number;
    let easing: any;

    if (reducedMotion) {
      targetR = currentR + deltaMod;
      duration = 650;
      easing = EASE_OUT;
    } else {
      const fullSpins = 3 + Math.floor(Math.random() * 2);
      targetR = currentR + fullSpins * 360 + deltaMod;
      duration = 5200 + Math.floor(Math.random() * 600);
      easing = Easing.out(Easing.cubic);
    }

    rotation.set(
      withTiming(
        targetR,
        { duration, easing },
        (finished) => {
          if (finished) {
            scheduleOnRN(handleSpinComplete, winner);
          }
        }
      )
    );
  }, [isSpinning, activeStudents, isSpinningSV, rotation, reducedMotion, handleSpinComplete]);

  // Trigger auto-spin after Reset & Spin restores activeStudents
  useEffect(() => {
    if (pendingAutoSpinRef.current && !isSpinning && activeStudents.length > 0) {
      pendingAutoSpinRef.current = false;
      const timer = setTimeout(() => {
        handleSpin();
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [activeStudents.length, isSpinning, handleSpin]);

  const handleToggleRemoveAfterPick = (value: boolean) => {
    if (isSpinning) return;
    Haptics.selectionAsync();
    setWheelState((prev) => ({
      ...prev,
      removeAfterPick: value,
    }));
  };

  const handleShuffle = () => {
    if (isSpinning || activeStudents.length < 2) return;
    Haptics.impactLightAsync();
    setWheelOrderIds((prev) => shuffleIds(prev));
    setToastMessage(t.wheel.shuffledToast);
  };

  const handleResetRound = (silent = false) => {
    if (isSpinning) return;
    Haptics.impactLightAsync();
    setWheelState((prev) => ({
      ...prev,
      removedStudentIds: [],
    }));
    if (!silent) {
      setToastMessage(t.wheel.roundResetToast);
    }
  };

  const handleToggleStudentPresence = (studentId: string) => {
    if (isSpinning) return;
    Haptics.selectionAsync();
    setWheelState((prev) => {
      const exists = prev.excludedStudentIds.includes(studentId);
      return {
        ...prev,
        excludedStudentIds: exists
          ? prev.excludedStudentIds.filter((id) => id !== studentId)
          : [...prev.excludedStudentIds, studentId],
      };
    });
  };

  const handleIncludeAll = () => {
    if (isSpinning) return;
    Haptics.selectionAsync();
    setWheelState((prev) => ({
      ...prev,
      excludedStudentIds: [],
    }));
  };

  const handleExcludeAll = () => {
    if (isSpinning) return;
    Haptics.selectionAsync();
    setWheelState((prev) => ({
      ...prev,
      excludedStudentIds: students.map((s) => s.id),
    }));
  };

  const performClearHistory = () => {
    setWheelState((prev) => ({
      ...prev,
      history: [],
    }));
    setToastMessage(t.wheel.historyClearedToast);
  };

  const handleClearHistory = () => {
    if (wheelState.history.length === 0) return;
    Haptics.selectionAsync();
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (window.confirm(t.wheel.clearHistoryMsg)) {
        performClearHistory();
      }
      return;
    }
    Alert.alert(t.wheel.clearHistoryTitle, t.wheel.clearHistoryMsg, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.delete,
        style: 'destructive',
        onPress: performClearHistory,
      },
    ]);
  };

  const handleSpinAgainFromModal = () => {
    setShowWinnerModal(false);
    setTimeout(() => {
      handleSpin();
    }, 80);
  };

  const handleResetAndSpinFromModal = () => {
    setShowWinnerModal(false);
    pendingAutoSpinRef.current = true;
    handleResetRound(true);
  };

  const wheelSize = isDesktop
    ? Math.min(430, Math.max(290, Math.round(width * 0.34)))
    : Math.min(width - 44, 340);

  const hasPickedInRound = wheelState.removeAfterPick && wheelState.removedStudentIds.length > 0;
  const lastPick = wheelState.history[0] ?? null;

  const panelTabs = useMemo(
    () => [
      {
        id: 'participants' as const,
        label: t.wheel.participantsTab(presentStudents.length, students.length),
        icon: ({ size, color }: { size: number; color: string }) => (
          <NativeIcon
            sfSymbol="person.2.fill"
            materialName="people"
            FallbackIcon={Users}
            size={size}
            color={color}
          />
        ),
      },
      {
        id: 'history' as const,
        label: t.wheel.historyTab(wheelState.history.length),
        icon: ({ size, color }: { size: number; color: string }) => (
          <NativeIcon
            sfSymbol="clock.arrow.circlepath"
            materialName="history"
            FallbackIcon={Clock}
            size={size}
            color={color}
          />
        ),
      },
    ],
    [t, presentStudents.length, students.length, wheelState.history.length]
  );

  const renderParticipantsBody = (inSheet = false) => (
    <View style={styles.panelBody}>
      <View style={styles.panelHeaderRow}>
        <View style={styles.panelHeaderText}>
          <Text
            style={[
              styles.panelTitle,
              { color: palette.ink, fontFamily: fonts.semibold },
            ]}
          >
            {t.wheel.participantsTitle}
          </Text>
          <Text
            style={[
              styles.panelSub,
              { color: palette.muted, fontFamily: fonts.regular },
            ]}
          >
            {t.wheel.participantsSub}
          </Text>
        </View>
      </View>

      <View style={styles.quickActionRow}>
        <Pressable
          onPress={handleIncludeAll}
          disabled={isSpinning || wheelState.excludedStudentIds.length === 0}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.smallChipBtn,
            {
              backgroundColor: themeColor.surface,
              opacity:
                isSpinning || wheelState.excludedStudentIds.length === 0
                  ? 0.45
                  : pressed
                  ? 0.75
                  : 1,
            },
          ]}
        >
          <Text
            style={[
              styles.smallChipText,
              { color: themeColor.text, fontFamily: fonts.medium },
            ]}
          >
            {t.wheel.selectAll}
          </Text>
        </Pressable>

        <Pressable
          onPress={handleExcludeAll}
          disabled={isSpinning || presentStudents.length === 0}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.smallChipBtn,
            {
              backgroundColor: palette.surface,
              opacity:
                isSpinning || presentStudents.length === 0
                  ? 0.45
                  : pressed
                  ? 0.75
                  : 1,
            },
          ]}
        >
          <Text
            style={[
              styles.smallChipText,
              { color: palette.muted, fontFamily: fonts.medium },
            ]}
          >
            {t.wheel.clearAll}
          </Text>
        </Pressable>
      </View>

      <SearchBar
        value={searchQuery}
        onChangeText={setSearchQuery}
        placeholder={t.roster.searchStudents}
        style={styles.panelSearch}
      />

      {students.length === 0 ? (
        <EmptyState
          title={t.wheel.noRosterTitle}
          description={t.wheel.noRosterDesc}
          icon={Users}
          sfSymbol="person.2.fill"
          materialName="people"
          actionLabel={t.wheel.goToRoster}
          onActionPress={() => {
            setShowParticipantsSheet(false);
            router.replace('/(tabs)/roster');
          }}
        />
      ) : (
        <ScrollView
          style={inSheet ? styles.sheetScroll : styles.desktopListScroll}
          contentContainerStyle={styles.listContentContainer}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {filteredRosterStudents.map((student, index) => {
            const isPresent = !excludedSet.has(student.id);
            const isPicked = wheelState.removeAfterPick && removedSet.has(student.id);
            const isLast = index === filteredRosterStudents.length - 1;

            return (
              <Pressable
                key={student.id}
                onPress={() => handleToggleStudentPresence(student.id)}
                disabled={isSpinning}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isPresent, disabled: isSpinning }}
                style={({ pressed }) => [
                  styles.groupedRow,
                  {
                    backgroundColor:
                      pressed && !isSpinning ? palette.surface : 'transparent',
                    borderBottomWidth: isLast ? 0 : StyleSheet.hairlineWidth,
                    borderBottomColor: palette.line,
                    opacity: isPresent ? 1 : 0.55,
                  },
                ]}
              >
                <View
                  style={[
                    styles.checkbox,
                    {
                      backgroundColor: isPresent ? themeColor.primary : 'transparent',
                      borderColor: isPresent ? themeColor.primary : palette.lineStrong,
                    },
                  ]}
                >
                  {isPresent ? (
                    <NativeIcon
                      sfSymbol="checkmark"
                      materialName="check"
                      FallbackIcon={Check}
                      size={13}
                      color={themeColor.onPrimary}
                    />
                  ) : null}
                </View>

                <View style={styles.participantInfo}>
                  <View style={styles.participantNameRow}>
                    {student.rollNumber ? (
                      <Text
                        style={[
                          styles.inlineRollText,
                          { color: palette.muted, fontFamily: fonts.mono },
                        ]}
                      >
                        {student.rollNumber}
                      </Text>
                    ) : null}
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.participantName,
                        {
                          color: palette.ink,
                          fontFamily: fonts.medium,
                        },
                      ]}
                    >
                      {student.name}
                    </Text>
                  </View>
                </View>

                {!isPresent ? (
                  <Text
                    style={[
                      styles.rowStatusText,
                      { color: palette.unpaidText, fontFamily: fonts.medium },
                    ]}
                  >
                    {t.wheel.absent}
                  </Text>
                ) : isPicked ? (
                  <View style={styles.pickedIndicator}>
                    <View
                      style={[
                        styles.pickedDot,
                        { backgroundColor: themeColor.primary },
                      ]}
                    />
                    <Text
                      style={[
                        styles.rowStatusText,
                        { color: themeColor.text, fontFamily: fonts.medium },
                      ]}
                    >
                      {t.wheel.alreadyPicked}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );

  const renderHistoryBody = (inSheet = false) => (
    <View style={styles.panelBody}>
      <View style={styles.panelHeaderRow}>
        <View style={styles.panelHeaderText}>
          <Text
            style={[
              styles.panelTitle,
              { color: palette.ink, fontFamily: fonts.semibold },
            ]}
          >
            {t.wheel.historyTab(wheelState.history.length)}
          </Text>
        </View>

        {wheelState.history.length > 0 ? (
          <Pressable
            onPress={handleClearHistory}
            accessibilityRole="button"
            accessibilityLabel={t.wheel.clearHistory}
            hitSlop={6}
            style={({ pressed }) => [
              styles.clearHistoryBtn,
              {
                backgroundColor: palette.dangerBg,
                opacity: pressed ? 0.75 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.clearHistoryText,
                { color: palette.dangerText, fontFamily: fonts.medium },
              ]}
            >
              {t.wheel.clearHistory}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {wheelState.history.length === 0 ? (
        <EmptyState
          title={t.wheel.historyEmptyTitle}
          description={t.wheel.historyEmptyDesc}
          icon={Clock}
          sfSymbol="clock.arrow.circlepath"
          materialName="history"
        />
      ) : (
        <ScrollView
          style={inSheet ? styles.sheetScroll : styles.desktopListScroll}
          contentContainerStyle={styles.listContentContainer}
          showsVerticalScrollIndicator={false}
        >
          {wheelState.history.map((item, idx) => {
            const isLast = idx === wheelState.history.length - 1;
            return (
              <View
                key={item.id}
                style={[
                  styles.groupedHistoryRow,
                  {
                    borderBottomWidth: isLast ? 0 : StyleSheet.hairlineWidth,
                    borderBottomColor: palette.line,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.historyOrderNum,
                    {
                      color: idx === 0 ? themeColor.primary : palette.muted,
                      fontFamily: fonts.monoMedium,
                    },
                  ]}
                >
                  #{wheelState.history.length - idx}
                </Text>

                <View style={styles.historyCenter}>
                  <View style={styles.participantNameRow}>
                    {item.rollNumber ? (
                      <Text
                        style={[
                          styles.inlineRollText,
                          { color: palette.muted, fontFamily: fonts.mono },
                        ]}
                      >
                        {item.rollNumber}
                      </Text>
                    ) : null}
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.participantName,
                        { color: palette.ink, fontFamily: fonts.semibold },
                      ]}
                    >
                      {item.studentName}
                    </Text>
                  </View>
                </View>

                <Text
                  style={[
                    styles.historyTime,
                    { color: palette.muted, fontFamily: fonts.mono },
                  ]}
                >
                  {formatPickTimestamp(item.pickedAt)}
                </Text>
              </View>
            );
          })}
        </ScrollView>
      )}
    </View>
  );

  const renderRemoveAfterPickRow = () => (
    <Pressable
      onPress={() => handleToggleRemoveAfterPick(!wheelState.removeAfterPick)}
      disabled={isSpinning}
      accessibilityRole="switch"
      accessibilityLabel={t.wheel.removeAfterPick}
      accessibilityState={{ checked: wheelState.removeAfterPick, disabled: isSpinning }}
      style={[
        styles.settingRow,
        {
          borderTopColor: palette.line,
        },
      ]}
    >
      <View style={styles.settingTextCol}>
        <Text
          style={[
            styles.settingTitle,
            { color: palette.ink, fontFamily: fonts.semibold },
          ]}
        >
          {t.wheel.removeAfterPick}
        </Text>
        <Text
          style={[
            styles.settingDesc,
            { color: palette.muted, fontFamily: fonts.regular },
          ]}
        >
          {t.wheel.removeAfterPickDesc}
        </Text>
      </View>

      <AnimatedToggle
        value={wheelState.removeAfterPick}
        onValueChange={handleToggleRemoveAfterPick}
        disabled={isSpinning}
        activeColor={themeColor.primary}
        inactiveColor={palette.lineStrong}
        accessibilityLabel={t.wheel.removeAfterPick}
      />
    </Pressable>
  );

  const renderWheelStage = () => {
    if (students.length === 0) {
      return (
        <EmptyState
          title={t.wheel.noRosterTitle}
          description={t.wheel.noRosterDesc}
          icon={Users}
          sfSymbol="person.2.fill"
          materialName="people"
          actionLabel={t.wheel.goToRoster}
          onActionPress={() => router.replace('/(tabs)/roster')}
        />
      );
    }

    if (presentStudents.length === 0) {
      return (
        <EmptyState
          title={t.wheel.allExcludedTitle}
          description={t.wheel.allExcludedDesc}
          icon={Users}
          sfSymbol="person.2.fill"
          materialName="people"
          actionLabel={t.wheel.selectAll}
          onActionPress={handleIncludeAll}
        />
      );
    }

    if (activeStudents.length === 0) {
      return (
        <EmptyState
          title={t.wheel.roundCompleteTitle}
          description={t.wheel.roundCompleteDesc}
          icon={RotateCcw}
          sfSymbol="arrow.counterclockwise"
          materialName="refresh"
          actionIcon={RotateCcw}
          actionSfSymbol="arrow.counterclockwise"
          actionMaterialName="refresh"
          actionLabel={t.wheel.resetRound}
          onActionPress={() => handleResetRound(false)}
        />
      );
    }

    return (
      <View style={styles.wheelStage}>
        <SpinWheelCanvas
          students={activeStudents}
          size={wheelSize}
          rotation={rotation}
          isSpinning={isSpinning}
          isSpinningSV={isSpinningSV}
          onSpinPress={handleSpin}
          spinLabel={isSpinning ? t.wheel.spinning : t.wheel.spin}
        />

        <View style={styles.controlsCluster}>
          <PressableScale
            onPress={handleSpin}
            disabled={isSpinning}
            hapticFeedback="medium"
            style={[
              styles.spinPrimaryBtn,
              {
                backgroundColor: themeColor.primary,
                opacity: isSpinning ? 0.78 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.spinPrimaryText,
                { color: themeColor.onPrimary, fontFamily: fonts.semibold },
              ]}
            >
              {isSpinning ? t.wheel.spinning : t.wheel.spin}
            </Text>
          </PressableScale>

          <View style={styles.secondaryControlsRow}>
            <Pressable
              onPress={handleShuffle}
              disabled={isSpinning || activeStudents.length < 2}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.secondaryActionBtn,
                {
                  backgroundColor: palette.surface,
                  opacity:
                    isSpinning || activeStudents.length < 2
                      ? 0.45
                      : pressed
                      ? 0.75
                      : 1,
                },
              ]}
            >
              <NativeIcon
                sfSymbol="shuffle"
                materialName="shuffle"
                FallbackIcon={Shuffle}
                size={15}
                color={palette.ink}
              />
              <Text
                style={[
                  styles.secondaryActionText,
                  { color: palette.ink, fontFamily: fonts.medium },
                ]}
              >
                {t.wheel.shuffle}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => handleResetRound(false)}
              disabled={isSpinning || !hasPickedInRound}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.secondaryActionBtn,
                {
                  backgroundColor: palette.surface,
                  opacity:
                    isSpinning || !hasPickedInRound
                      ? 0.45
                      : pressed
                      ? 0.75
                      : 1,
                },
              ]}
            >
              <NativeIcon
                sfSymbol="arrow.counterclockwise"
                materialName="refresh"
                FallbackIcon={RotateCcw}
                size={15}
                color={palette.ink}
              />
              <Text
                style={[
                  styles.secondaryActionText,
                  { color: palette.ink, fontFamily: fonts.medium },
                ]}
              >
                {t.wheel.resetRound}
              </Text>
            </Pressable>
          </View>

          {renderRemoveAfterPickRow()}
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.screenRoot, { backgroundColor: palette.bg }]}>
      <ToastNotification
        message={toastMessage}
        onHide={() => setToastMessage(null)}
      />

      {isDesktop ? <DesktopTopNav /> : null}

      {!isDesktop ? (
        <View
          style={[
            styles.mobileHeader,
            {
              paddingTop: insets.top + 8,
              backgroundColor: palette.headerBg,
              borderBottomColor: palette.line,
            },
          ]}
        >
          <Pressable
            onPress={handleBack}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t.common.back}
            style={({ pressed }) => [
              styles.backBtn,
              {
                backgroundColor: palette.surface,
                opacity: pressed ? 0.72 : 1,
              },
            ]}
          >
            <NativeIcon
              sfSymbol="arrow.left"
              materialName="arrow-back"
              FallbackIcon={ArrowLeft}
              size={18}
              color={palette.ink}
            />
          </Pressable>

          <View style={styles.mobileHeaderTitleWrap}>
            <Text
              numberOfLines={1}
              style={[
                styles.mobileHeaderTitle,
                { color: palette.ink, fontFamily: fonts.bold },
              ]}
            >
              {t.wheel.title}
            </Text>
          </View>

          <View style={styles.mobileHeaderActions}>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync();
                setShowParticipantsSheet(true);
              }}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={t.wheel.participantsTitle}
              style={({ pressed }) => [
                styles.headerActionBtn,
                {
                  backgroundColor: themeColor.surface,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              <NativeIcon
                sfSymbol="person.2.fill"
                materialName="people"
                FallbackIcon={Users}
                size={14}
                color={themeColor.text}
              />
              <Text
                style={[
                  styles.headerActionText,
                  { color: themeColor.text, fontFamily: fonts.monoMedium },
                ]}
              >
                {presentStudents.length}/{students.length}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                Haptics.selectionAsync();
                setShowHistorySheet(true);
              }}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={t.wheel.historyTab(wheelState.history.length)}
              style={({ pressed }) => [
                styles.headerActionBtn,
                {
                  backgroundColor: palette.surface,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              <NativeIcon
                sfSymbol="clock.arrow.circlepath"
                materialName="history"
                FallbackIcon={Clock}
                size={14}
                color={palette.subtle}
              />
              <Text
                style={[
                  styles.headerActionText,
                  { color: palette.ink, fontFamily: fonts.monoMedium },
                ]}
              >
                {wheelState.history.length}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingHorizontal: isDesktop ? 24 : 20,
            paddingTop: isDesktop ? 24 : 18,
            paddingBottom: isDesktop ? 40 : Math.max(insets.bottom + 24, 36),
          },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View
          style={[
            styles.container,
            { maxWidth: isDesktop ? 1280 : 720 },
          ]}
        >
          {isDesktop ? (
            <View style={styles.desktopWrapper}>
              {/* Full-width Header matching Roster & equal container edges */}
              <View style={styles.desktopHeaderRow}>
                <View style={styles.desktopHeaderText}>
                  <Text
                    selectable
                    style={[
                      styles.pageTitle,
                      { color: palette.ink, fontFamily: fonts.bold },
                    ]}
                  >
                    {t.wheel.title}
                  </Text>
                  <Text
                    style={[
                      styles.pageSubtitle,
                      { color: palette.muted, fontFamily: fonts.regular },
                    ]}
                  >
                    {t.wheel.subtitle}
                  </Text>
                </View>

                <View style={styles.statusReadout}>
                  <View
                    style={[
                      styles.statusDot,
                      { backgroundColor: themeColor.primary },
                    ]}
                  />
                  <Text
                    style={[
                      styles.statusReadoutText,
                      { color: palette.muted, fontFamily: fonts.monoMedium },
                    ]}
                  >
                    {t.wheel.remainingCount(
                      activeStudents.length,
                      presentStudents.length
                    )}
                  </Text>
                </View>
              </View>

              <View style={styles.desktopGrid}>
                {/* Left Column: Unboxed Wheel & Controls */}
                <View style={styles.desktopLeftCol}>
                  {renderWheelStage()}
                </View>

                {/* Right Column: Participants & History */}
                <View
                  style={[
                    styles.desktopRightCol,
                    {
                      backgroundColor: palette.card,
                      borderColor: palette.line,
                    },
                  ]}
                >
                  <AnimatedSegmentedControl<'participants' | 'history'>
                    tabs={panelTabs}
                    activeId={desktopTab}
                    onChange={setDesktopTab}
                    activeColor={palette.ink}
                    onActiveColor={palette.bg}
                    backgroundColor={palette.surface}
                    inactiveTextColor={palette.muted}
                  />

                  <View style={styles.desktopTabContent}>
                    {desktopTab === 'participants'
                      ? renderParticipantsBody(false)
                      : renderHistoryBody(false)}
                  </View>
                </View>
              </View>
            </View>
          ) : (
            <View style={styles.mobileBody}>
              <View style={styles.mobileRemainingRow}>
                <Text
                  style={[
                    styles.mobileSubtitle,
                    { color: palette.muted, fontFamily: fonts.regular },
                  ]}
                >
                  {t.wheel.subtitle}
                </Text>
                <View style={styles.statusReadout}>
                  <View
                    style={[
                      styles.statusDot,
                      { backgroundColor: themeColor.primary },
                    ]}
                  />
                  <Text
                    style={[
                      styles.statusReadoutText,
                      { color: palette.muted, fontFamily: fonts.monoMedium },
                    ]}
                  >
                    {t.wheel.remainingCount(
                      activeStudents.length,
                      presentStudents.length
                    )}
                  </Text>
                </View>
              </View>

              {renderWheelStage()}

              {lastPick ? (
                <Pressable
                  onPress={() => {
                    Haptics.selectionAsync();
                    setShowHistorySheet(true);
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.lastPickedBar,
                    {
                      borderTopColor: palette.line,
                      backgroundColor: pressed ? palette.surface : 'transparent',
                    },
                  ]}
                >
                  <View style={styles.lastPickedTextCol}>
                    <Text
                      style={[
                        styles.lastPickedLabel,
                        { color: palette.muted, fontFamily: fonts.monoMedium },
                      ]}
                    >
                      {t.wheel.lastPicked}
                    </Text>
                    <View style={styles.participantNameRow}>
                      {lastPick.rollNumber ? (
                        <Text
                          style={[
                            styles.inlineRollText,
                            { color: palette.muted, fontFamily: fonts.mono },
                          ]}
                        >
                          {lastPick.rollNumber}
                        </Text>
                      ) : null}
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.lastPickedName,
                          { color: palette.ink, fontFamily: fonts.semibold },
                        ]}
                      >
                        {lastPick.studentName}
                      </Text>
                    </View>
                  </View>
                  <Text
                    style={[
                      styles.historyTime,
                      { color: palette.muted, fontFamily: fonts.mono },
                    ]}
                  >
                    {formatPickTimestamp(lastPick.pickedAt)}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Mobile Sheets */}
      <DragDismissSheet
        visible={showParticipantsSheet}
        onClose={() => setShowParticipantsSheet(false)}
        maxHeight={Math.min(height * 0.82, 640)}
      >
        {renderParticipantsBody(true)}
      </DragDismissSheet>

      <DragDismissSheet
        visible={showHistorySheet}
        onClose={() => setShowHistorySheet(false)}
        maxHeight={Math.min(height * 0.78, 580)}
      >
        {renderHistoryBody(true)}
      </DragDismissSheet>

      <WinnerRevealModal
        visible={showWinnerModal}
        student={winnerStudent}
        removeAfterPick={wheelState.removeAfterPick}
        remainingAfterPick={activeStudents.length}
        onClose={() => setShowWinnerModal(false)}
        onSpinAgain={handleSpinAgainFromModal}
        onResetAndSpin={handleResetAndSpinFromModal}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screenRoot: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  container: {
    width: '100%',
    alignSelf: 'center',
  },
  mobileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  mobileHeaderTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  mobileHeaderTitle: {
    fontSize: 18,
    lineHeight: 28,
    ...(Platform.OS === 'android' ? { includeFontPadding: true } : {}),
  },
  mobileHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  headerActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9999,
  },
  headerActionText: {
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  mobileBody: {
    gap: 16,
  },
  mobileRemainingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    flexWrap: 'wrap',
  },
  mobileSubtitle: {
    fontSize: 13,
    lineHeight: 20,
    flexShrink: 1,
  },
  desktopWrapper: {
    gap: 20,
  },
  desktopHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 16,
  },
  desktopHeaderText: {
    flex: 1,
    minWidth: 0,
  },
  pageTitle: {
    fontSize: 26,
    lineHeight: 38,
    letterSpacing: -0.3,
  },
  pageSubtitle: {
    fontSize: 13,
    lineHeight: 20,
    marginTop: 2,
  },
  statusReadout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingBottom: 4,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  statusReadoutText: {
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  desktopGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 28,
  },
  desktopLeftCol: {
    flex: 1.1,
    minWidth: 0,
    alignItems: 'center',
    paddingTop: 8,
  },
  desktopRightCol: {
    flex: 0.9,
    minWidth: 340,
    borderRadius: 16,
    borderCurve: 'continuous',
    borderWidth: 1,
    padding: 18,
    gap: 16,
  },
  wheelStage: {
    width: '100%',
    alignItems: 'center',
    gap: 20,
  },
  controlsCluster: {
    width: '100%',
    maxWidth: 400,
    gap: 10,
  },
  spinPrimaryBtn: {
    width: '100%',
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    paddingHorizontal: 20,
    borderRadius: 12,
    borderCurve: 'continuous',
  },
  spinPrimaryText: {
    fontSize: 15,
  },
  secondaryControlsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryActionBtn: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderCurve: 'continuous',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  secondaryActionText: {
    fontSize: 13,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    paddingTop: 14,
    marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  settingTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  settingTitle: {
    fontSize: 14,
  },
  settingDesc: {
    fontSize: 12,
    lineHeight: 18,
  },
  lastPickedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 14,
    paddingBottom: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  lastPickedTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  lastPickedLabel: {
    fontSize: 11,
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  lastPickedName: {
    fontSize: 15,
    flexShrink: 1,
  },
  desktopTabContent: {
    minHeight: 430,
  },
  panelBody: {
    flex: 1,
    gap: 12,
  },
  panelHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  panelHeaderText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  panelTitle: {
    fontSize: 16,
  },
  panelSub: {
    fontSize: 12,
    lineHeight: 18,
  },
  quickActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  smallChipBtn: {
    minHeight: 34,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  smallChipText: {
    fontSize: 12,
  },
  panelSearch: {
    marginBottom: 2,
  },
  desktopListScroll: {
    maxHeight: 470,
  },
  sheetScroll: {
    flex: 1,
  },
  listContentContainer: {
    paddingBottom: 12,
  },
  groupedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: 8,
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  participantInfo: {
    flex: 1,
    minWidth: 0,
  },
  participantNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
  },
  inlineRollText: {
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    flexShrink: 0,
  },
  participantName: {
    fontSize: 14,
    flexShrink: 1,
  },
  rowStatusText: {
    fontSize: 12,
    flexShrink: 0,
  },
  pickedIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 0,
  },
  pickedDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  clearHistoryBtn: {
    minHeight: 32,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  clearHistoryText: {
    fontSize: 12,
  },
  groupedHistoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingVertical: 10,
    paddingHorizontal: 4,
  },
  historyOrderNum: {
    minWidth: 28,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    flexShrink: 0,
  },
  historyCenter: {
    flex: 1,
    minWidth: 0,
  },
  historyTime: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    flexShrink: 0,
  },
  toggleTrack: {
    width: 48,
    height: 28,
    borderRadius: 14,
    padding: 3,
    justifyContent: 'center',
    flexShrink: 0,
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  toggleThumb: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#ffffff',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 2,
  },
});
