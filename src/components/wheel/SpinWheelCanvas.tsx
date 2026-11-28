import { RotateCw } from 'lucide-react-native';
import React, { useCallback, useMemo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, G, Line, Path, Polygon, Text as SvgText } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';
import { PressableScale } from '@/src/components/animated/PressableScale';
import { NativeIcon } from '@/src/components/NativeIcon';
import { useAppTheme } from '@/src/context/TreasuryContext';
import { fonts } from '@/src/theme';
import { getContrastTextColor, normalizeHexColor, ThemeColorId } from '@/src/theme/themeColors';
import { Student } from '@/src/types';
import { Haptics } from '@/src/utils/haptics';

export interface SpinWheelCanvasProps {
  students: Student[];
  size: number;
  rotation: SharedValue<number>;
  isSpinning: boolean;
  isSpinningSV: SharedValue<boolean>;
  onSpinPress: () => void;
  spinLabel: string;
}

function buildEditorialTones(
  themeColorId: ThemeColorId | string,
  primaryHex: string,
  isDark: boolean
): [string, string, string, string] {
  const accent = normalizeHexColor(primaryHex);
  const isWarmTheme =
    themeColorId === 'amber' ||
    themeColorId === 'rose' ||
    themeColorId === 'crimson';

  if (isDark) {
    return [
      accent,
      '#20313A',
      isWarmTheme ? '#2E6B62' : '#9E6B38',
      '#3D5866',
    ];
  }

  return [
    accent,
    '#E5EDF0',
    isWarmTheme ? '#2F6F65' : '#B87D3E',
    '#2C414C',
  ];
}

function getSliceColors(
  count: number,
  themeColorId: ThemeColorId | string,
  primaryHex: string,
  isDark: boolean
): string[] {
  const tones = buildEditorialTones(themeColorId, primaryHex, isDark);
  if (count <= 1) return [tones[0]];
  if (count === 2) return [tones[0], tones[1]];

  const result: string[] = [];
  for (let i = 0; i < count; i++) {
    let color = tones[i % tones.length];
    if (i > 0 && color === result[i - 1]) {
      color = tones[(i + 1) % tones.length];
    }
    if (i === count - 1 && color === result[0]) {
      for (const candidate of tones) {
        if (candidate !== result[i - 1] && candidate !== result[0]) {
          color = candidate;
          break;
        }
      }
    }
    result.push(color);
  }
  return result;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function buildWedgePath(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
): string {
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, endAngle);
  const sweep = endAngle - startAngle;
  const largeArcFlag = sweep > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArcFlag} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)} Z`;
}

function getLabelMetrics(count: number) {
  if (count <= 8) return { fontSize: 13, maxChars: 14, preferRoll: false };
  if (count <= 16) return { fontSize: 11.5, maxChars: 12, preferRoll: false };
  if (count <= 28) return { fontSize: 10, maxChars: 10, preferRoll: false };
  if (count <= 42) return { fontSize: 8.5, maxChars: 8, preferRoll: false };
  return { fontSize: 7.5, maxChars: 7, preferRoll: true };
}

function formatSliceLabel(student: Student, maxChars: number, preferRoll: boolean): string {
  const raw =
    preferRoll && student.rollNumber?.trim()
      ? student.rollNumber.trim()
      : student.name.trim();
  if (raw.length <= maxChars) return raw;
  return `${raw.slice(0, Math.max(1, maxChars - 1))}…`;
}

export const SpinWheelCanvas: React.FC<SpinWheelCanvasProps> = ({
  students,
  size,
  rotation,
  isSpinning,
  isSpinningSV,
  onSpinPress,
  spinLabel,
}) => {
  const { palette, themeColor, themeColorId, isDark } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const pointerTilt = useSharedValue(0);
  const lastTickTimeRef = useRef(0);

  const count = students.length;
  const tickAngle = count > 1 ? 360 / count : 60;

  const fireTickHaptic = useCallback(() => {
    const now = Date.now();
    if (now - lastTickTimeRef.current < 45) return;
    lastTickTimeRef.current = now;
    void Haptics.selectionAsync();
  }, []);

  useAnimatedReaction(
    () => {
      if (!isSpinningSV.get()) return null;
      return Math.floor(rotation.get() / tickAngle);
    },
    (current, previous) => {
      if (current !== null && previous !== null && current !== previous) {
        if (!reducedMotion) {
          pointerTilt.set(
            withSequence(
              withTiming(-16, { duration: 35 }),
              withSpring(0, { duration: 160, dampingRatio: 0.65 })
            )
          );
        }
        scheduleOnRN(fireTickHaptic);
      }
    },
    [tickAngle, reducedMotion, fireTickHaptic]
  );

  const wheelAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.get()}deg` }],
  }));

  const pointerAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${pointerTilt.get()}deg` }],
  }));

  const cx = size / 2;
  const cy = size / 2;
  const outerR = size / 2 - 8;
  const wheelR = outerR - 9;
  const hubSize = Math.max(60, Math.min(72, Math.round(size * 0.19)));

  const sliceColors = useMemo(
    () =>
      getSliceColors(
        Math.max(1, count),
        themeColorId,
        themeColor.primary,
        isDark
      ),
    [count, themeColorId, themeColor.primary, isDark]
  );

  const labelMetrics = useMemo(() => getLabelMetrics(count), [count]);

  const notchAngles = useMemo(() => {
    if (count <= 1) {
      return Array.from({ length: 12 }, (_, i) => i * 30);
    }
    const notchCount = count <= 36 ? count : 24;
    const step = 360 / notchCount;
    return Array.from({ length: notchCount }, (_, i) => i * step);
  }, [count]);

  return (
    <View style={[styles.wrapper, { width: size, height: size + 14 }]}>
      {/* Sleek Architectural Top Pointer */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.pointerWrap,
          { left: size / 2 - 14 },
          pointerAnimatedStyle,
        ]}
      >
        <Svg width={28} height={30} viewBox="0 0 28 30">
          <Polygon
            points="14,28 4,6 24,6"
            fill={palette.ink}
            stroke={palette.bg}
            strokeWidth={2}
          />
          <Circle cx={14} cy={10} r={2.8} fill={themeColor.primary} />
        </Svg>
      </Animated.View>

      {/* Wheel Disc */}
      <View
        style={[
          styles.wheelFrame,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            marginTop: 14,
          },
        ]}
      >
        <Animated.View style={[{ width: size, height: size }, wheelAnimatedStyle]}>
          <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
            {/* Outer Bezel */}
            <Circle
              cx={cx}
              cy={cy}
              r={outerR}
              fill={palette.card}
              stroke={palette.lineStrong}
              strokeWidth={1.5}
            />

            {count === 1 ? (
              <G>
                <Circle
                  cx={cx}
                  cy={cy}
                  r={wheelR}
                  fill={sliceColors[0]}
                  stroke={palette.bg}
                  strokeWidth={1.75}
                />
                <SvgText
                  x={cx}
                  y={cy - wheelR * 0.56}
                  dy="0.35em"
                  textAnchor="middle"
                  fill={getContrastTextColor(sliceColors[0])}
                  fontSize={14}
                  fontFamily={fonts.semibold}
                >
                  {formatSliceLabel(students[0], 18, false)}
                </SvgText>
              </G>
            ) : (
              students.map((student, index) => {
                const sliceAngle = 360 / count;
                const startAngle = index * sliceAngle;
                const endAngle = (index + 1) * sliceAngle;
                const midAngle = startAngle + sliceAngle / 2;
                const fill = sliceColors[index];
                const textColor = getContrastTextColor(fill);
                const label = formatSliceLabel(
                  student,
                  labelMetrics.maxChars,
                  labelMetrics.preferRoll
                );

                return (
                  <G key={student.id}>
                    <Path
                      d={buildWedgePath(cx, cy, wheelR, startAngle, endAngle)}
                      fill={fill}
                      stroke={palette.bg}
                      strokeWidth={count > 24 ? 1.2 : 1.75}
                    />
                    <G transform={`rotate(${midAngle - 90}, ${cx}, ${cy})`}>
                      <SvgText
                        x={cx + wheelR * 0.85}
                        y={cy}
                        dy="0.35em"
                        textAnchor="end"
                        fill={textColor}
                        fontSize={labelMetrics.fontSize}
                        fontFamily={fonts.semibold}
                      >
                        {label}
                      </SvgText>
                    </G>
                  </G>
                );
              })
            )}

            {/* Inner Rim Outline */}
            <Circle
              cx={cx}
              cy={cy}
              r={wheelR}
              fill="none"
              stroke={palette.lineStrong}
              strokeWidth={1}
            />

            {/* Hairline Radial Rim Notches */}
            {notchAngles.map((angle, i) => {
              const innerPt = polarToCartesian(cx, cy, wheelR + 2, angle);
              const outerPt = polarToCartesian(cx, cy, outerR - 1, angle);
              return (
                <Line
                  key={`notch-${i}`}
                  x1={innerPt.x}
                  y1={innerPt.y}
                  x2={outerPt.x}
                  y2={outerPt.y}
                  stroke={palette.lineStrong}
                  strokeWidth={1.2}
                />
              );
            })}
          </Svg>
        </Animated.View>

        {/* Center Dial Cap (Count Readout & Tap-to-Spin Trigger) */}
        <View
          pointerEvents="box-none"
          style={[StyleSheet.absoluteFill, styles.hubOverlay]}
        >
          <PressableScale
            onPress={onSpinPress}
            disabled={isSpinning || count === 0}
            hapticFeedback="medium"
            targetScale={0.94}
            accessibilityRole="button"
            accessibilityLabel={spinLabel}
            accessibilityState={{ disabled: isSpinning || count === 0 }}
            style={[
              styles.hubOuter,
              {
                width: hubSize,
                height: hubSize,
                borderRadius: hubSize / 2,
                backgroundColor: palette.card,
                borderColor: palette.lineStrong,
              },
            ]}
          >
            <View
              style={[
                styles.hubInner,
                {
                  width: hubSize - 10,
                  height: hubSize - 10,
                  borderRadius: (hubSize - 10) / 2,
                  backgroundColor: themeColor.primary,
                  opacity: isSpinning ? 0.86 : 1,
                },
              ]}
            >
              {isSpinning ? (
                <NativeIcon
                  sfSymbol="arrow.triangle.2.circlepath"
                  materialName="autorenew"
                  FallbackIcon={RotateCw}
                  size={18}
                  color={themeColor.onPrimary}
                />
              ) : (
                <Text
                  numberOfLines={1}
                  style={[
                    styles.hubCount,
                    {
                      color: themeColor.onPrimary,
                      fontFamily: fonts.monoMedium,
                    },
                  ]}
                >
                  {count}
                </Text>
              )}
            </View>
          </PressableScale>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    justifyContent: 'flex-start',
    position: 'relative',
  },
  pointerWrap: {
    position: 'absolute',
    top: 0,
    zIndex: 20,
    width: 28,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    transformOrigin: '14px 7px',
  },
  wheelFrame: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hubOverlay: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  hubOuter: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  hubInner: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  hubCount: {
    fontSize: 16,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
});
