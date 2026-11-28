import React, { useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

export interface ConfettiBurstProps {
  active: boolean;
  accentColor: string;
}

interface ParticleSpec {
  id: number;
  dx: number;
  dy: number;
  spinDeg: number;
  width: number;
  height: number;
  color: string;
  isCircle: boolean;
}

const PARTICLE_COLORS = [
  '#9E6B38',
  '#3D5866',
  '#C8D8DF',
  '#2E6B62',
  '#D4A36A',
];

const ConfettiParticle: React.FC<{
  spec: ParticleSpec;
  progress: SharedValue<number>;
}> = ({ spec, progress }) => {
  const animatedStyle = useAnimatedStyle(() => {
    const p = progress.get();
    const tx = interpolate(p, [0, 1], [0, spec.dx]);
    const ty = interpolate(p, [0, 0.25, 1], [0, -32, spec.dy]);
    const rot = interpolate(p, [0, 1], [0, spec.spinDeg]);
    const opacity = interpolate(p, [0, 0.1, 0.72, 1], [0, 1, 1, 0]);

    return {
      opacity,
      transform: [
        { translateX: tx },
        { translateY: ty },
        { rotate: `${rot}deg` },
      ],
    };
  });

  return (
    <Animated.View
      style={[
        styles.particle,
        {
          width: spec.width,
          height: spec.height,
          borderRadius: spec.isCircle ? spec.width / 2 : 2,
          backgroundColor: spec.color,
        },
        animatedStyle,
      ]}
    />
  );
};

export const ConfettiBurst: React.FC<ConfettiBurstProps> = ({
  active,
  accentColor,
}) => {
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(0);

  const particles = useMemo<ParticleSpec[]>(() => {
    const palette = [accentColor, ...PARTICLE_COLORS];
    return Array.from({ length: 22 }, (_, i) => {
      const spreadAngle = ((i / 21) - 0.5) * Math.PI * 1.15;
      const distance = 90 + ((i * 37) % 110);
      return {
        id: i,
        dx: Math.sin(spreadAngle) * distance,
        dy: 85 + ((i * 29) % 140),
        spinDeg: (i % 2 === 0 ? 1 : -1) * (180 + ((i * 43) % 240)),
        width: i % 3 === 0 ? 7 : 9,
        height: i % 3 === 0 ? 7 : 5,
        color: palette[i % palette.length],
        isCircle: i % 3 === 0,
      };
    });
  }, [accentColor]);

  useEffect(() => {
    if (active && !reducedMotion) {
      progress.set(0);
      progress.set(
        withTiming(1, {
          duration: 1350,
          easing: Easing.bezier(0.22, 1, 0.36, 1),
        })
      );
    } else {
      progress.set(0);
    }
  }, [active, reducedMotion]);

  if (!active || reducedMotion) return null;

  return (
    <View pointerEvents="none" style={styles.overlay}>
      <View style={styles.emitter}>
        {particles.map((spec) => (
          <ConfettiParticle key={spec.id} spec={spec} progress={progress} />
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 120,
    zIndex: 30,
  },
  emitter: {
    width: 1,
    height: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  particle: {
    position: 'absolute',
  },
});
