import React from 'react';
import { AbsoluteFill, Audio, interpolate, Sequence, staticFile } from 'remotion';
import { BRAND, SCENES, TIMING } from '../../theme';
import { Scene1Brand } from './Scene1Brand';
import { Scene2Nlp } from './Scene2Nlp';
import { Scene3Remind } from './Scene3Remind';
import { Scene4Engine } from './Scene4Engine';
import { Scene5Cta } from './Scene5Cta';

const BGM_PEAK = 0.36;

const bgmVolume = (frame: number) => {
  const fadeIn = interpolate(frame, [0, 40], [0, BGM_PEAK], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const fadeOut = interpolate(frame, [TIMING.total - 95, TIMING.total], [BGM_PEAK, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  return Math.min(fadeIn, fadeOut);
};

export const ChopChopPromo: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bg }}>
      <Audio src={staticFile('music/bgm-30s.m4a')} volume={bgmVolume} />

      <Sequence
        from={SCENES.s1_brand.from}
        durationInFrames={SCENES.s1_brand.duration}
        name="1 · 痛点开场与品牌亮相"
      >
        <Scene1Brand />
      </Sequence>

      <Sequence
        from={SCENES.s2_nlp.from}
        durationInFrames={SCENES.s2_nlp.duration}
        name="2 · 一句话自然语言快记"
      >
        <Scene2Nlp />
      </Sequence>

      <Sequence
        from={SCENES.s3_remind.from}
        durationInFrames={SCENES.s3_remind.duration}
        name="3 · 多端持续提醒一端静默"
      >
        <Scene3Remind />
      </Sequence>

      <Sequence
        from={SCENES.s4_engine.from}
        durationInFrames={SCENES.s4_engine.duration}
        name="4 · 中国日历重复引擎与离线安全"
      >
        <Scene4Engine />
      </Sequence>

      <Sequence
        from={SCENES.s5_cta.from}
        durationInFrames={SCENES.s5_cta.duration}
        name="5 · 全端生态与 CTA"
      >
        <Scene5Cta />
      </Sequence>
    </AbsoluteFill>
  );
};
