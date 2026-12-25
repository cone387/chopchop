import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { TIMING } from './theme';

export const SPRING = {
  smooth: { damping: 90, stiffness: 190 },
  snappy: { damping: 140, stiffness: 320 },
  bouncy: { damping: 52, stiffness: 260 },
} as const;

const clamp = {
  extrapolateLeft: 'clamp',
  extrapolateRight: 'clamp',
} as const;

export const range = (
  frame: number,
  input: [number, number],
  output: [number, number],
) => interpolate(frame, input, output, clamp);

export const sceneOpacity = (
  frame: number,
  duration: number,
  fadeIn = TIMING.overlap,
  fadeOut = 0,
) => {
  const entering = fadeIn > 0 ? range(frame, [0, fadeIn], [0, 1]) : 1;
  const leaving = fadeOut > 0 ? range(frame, [duration - fadeOut, duration], [1, 0]) : 1;
  return Math.min(entering, leaving);
};

export const fadeSlideUp = (
  frame: number,
  start: number,
  duration = 18,
  distance = 26,
) => ({
  opacity: range(frame, [start, start + duration], [0, 1]),
  transform: `translateY(${range(frame, [start, start + duration + 6], [distance, 0])}px)`,
});

export const staggerItem = (
  frame: number,
  index: number,
  startBase = 16,
  gap = 9,
  duration = 18,
  distance = 34,
) => {
  const start = startBase + index * gap;
  return {
    opacity: range(frame, [start, start + duration], [0, 1]),
    transform: `translateY(${range(frame, [start, start + duration + 6], [distance, 0])}px)`,
  };
};

export const springScale = (
  frame: number,
  fps: number,
  delay = 0,
  config: Parameters<typeof spring>[0]['config'] = SPRING.smooth,
) =>
  spring({
    frame: Math.max(0, frame - delay),
    fps,
    config,
  });

export const typewriter = (frame: number, text: string, framesPerChar = 1.4) => {
  const chars = Math.max(0, Math.floor(frame / framesPerChar));
  return text.slice(0, Math.min(chars, text.length));
};

export const cursorOpacity = (frame: number) =>
  interpolate(Math.sin(frame * 0.24), [-1, 1], [0.15, 1]);

export const float = (frame: number, amplitude = 14, period = 150, phase = 0) =>
  Math.sin((frame / period) * Math.PI * 2 + phase) * amplitude;

export const useAnim = () => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames, width, height } = useVideoConfig();
  return {
    frame,
    fps,
    durationInFrames,
    width,
    height,
    isPortrait: height > width,
  };
};
