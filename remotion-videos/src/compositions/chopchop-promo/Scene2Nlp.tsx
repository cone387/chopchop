import React from 'react';
import { AbsoluteFill } from 'remotion';
import { BRAND, FONT_MONO, FONT_SANS } from '../../theme';
import {
  cursorOpacity,
  fadeSlideUp,
  range,
  sceneOpacity,
  springScale,
  typewriter,
  useAnim,
} from '../../anim';
import { DotBackdrop, VideoIcon, VideoIconName } from '../../components/ChopChopIcons';

const DURATION = 225;

interface TokenSpec {
  label: string;
  bg: string;
  color: string;
  icon?: VideoIconName;
}

const EXAMPLE_A = {
  prompt: '明天下午3点开周会 高优 提前15分钟提醒 #工作',
  title: '开周会',
  tokens: [
    { label: '截止：明天 15:00', bg: BRAND.azureSoft, color: BRAND.azure, icon: 'clock' as const },
    { label: '提醒：明天 14:45', bg: BRAND.redSoft, color: BRAND.red, icon: 'bell' as const },
    { label: '高优先级', bg: BRAND.red, color: '#FFFFFF' },
    { label: '#工作', bg: BRAND.mintSoft, color: BRAND.mint },
  ] satisfies TokenSpec[],
};

const EXAMPLE_B = {
  prompt: '每个法定工作日早上9点喝水 提醒我 #生活',
  title: '喝水',
  tokens: [
    { label: '法定工作日（含调休）', bg: BRAND.violetSoft, color: BRAND.violet, icon: 'repeat' as const },
    { label: '09:00 持续提醒', bg: BRAND.redSoft, color: BRAND.red, icon: 'bell' as const },
    { label: '#生活', bg: BRAND.mintSoft, color: BRAND.mint },
  ] satisfies TokenSpec[],
};

export const Scene2Nlp: React.FC = () => {
  const { frame, fps, isPortrait } = useAnim();
  const opacity = sceneOpacity(frame, DURATION);

  const isSecond = frame >= 118;
  const localFrame = isSecond ? frame - 118 : frame;
  const active = isSecond ? EXAMPLE_B : EXAMPLE_A;

  const typeStart = isSecond ? 6 : 16;
  const typed = typewriter(localFrame - typeStart, active.prompt, isSecond ? 1.35 : 1.45);
  const doneTypingFrame = typeStart + Math.ceil(active.prompt.length * (isSecond ? 1.35 : 1.45));
  const resultStart = doneTypingFrame + 4;
  const blink = cursorOpacity(frame);

  const cardSwitchOpacity = isSecond
    ? range(frame, [118, 128], [0, 1])
    : range(frame, [108, 118], [1, 0]);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: BRAND.bg,
        opacity,
        fontFamily: FONT_SANS,
        overflow: 'hidden',
        padding: isPortrait ? '185px 72px 240px' : '92px 150px',
        flexDirection: 'column',
        justifyContent: 'center',
      }}
    >
      <DotBackdrop accent="rgba(10, 116, 218, 0.08)" />

      {/* Section Header */}
      <div style={{ position: 'relative' }}>
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
            fontSize: isPortrait ? 24 : 21,
            fontWeight: 700,
            color: BRAND.red,
            letterSpacing: 1,
            ...fadeSlideUp(frame, 4, 16, 18),
          }}
        >
          <span style={{ fontFamily: FONT_MONO, fontWeight: 900 }}>//</span>
          <span>01 自然语言快记</span>
        </div>

        <h2
          style={{
            margin: '16px 0 0',
            fontSize: isPortrait ? 68 : 64,
            fontWeight: 850,
            letterSpacing: -1.5,
            lineHeight: 1.18,
            color: BRAND.ink,
            ...fadeSlideUp(frame, 10, 18, 24),
          }}
        >
          说一句大白话，
          {isPortrait ? <br /> : null}
          秒建完整任务
        </h2>
      </div>

      {/* Main Interactive Studio Card */}
      <div
        style={{
          position: 'relative',
          marginTop: isPortrait ? 52 : 44,
          backgroundColor: BRAND.surface,
          borderRadius: 28,
          border: `1.5px solid ${BRAND.borderStrong}`,
          boxShadow: '0 24px 64px rgba(20, 20, 22, 0.09)',
          padding: isPortrait ? '42px 36px' : '44px 48px',
          ...fadeSlideUp(frame, 14, 18, 30),
        }}
      >
        {/* Top live pill + example indicator */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 24,
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 9,
              padding: '7px 16px',
              borderRadius: 999,
              backgroundColor: BRAND.azureSoft,
              color: BRAND.azure,
              fontSize: isPortrait ? 21 : 18,
              fontWeight: 700,
            }}
          >
            <VideoIcon name="sparkle" size={18} color={BRAND.azure} />
            <span>ChopChop 本地解析引擎</span>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            {[0, 1].map((idx) => (
              <div
                key={idx}
                style={{
                  width: (isSecond ? idx === 1 : idx === 0) ? 34 : 10,
                  height: 10,
                  borderRadius: 999,
                  backgroundColor:
                    (isSecond ? idx === 1 : idx === 0) ? BRAND.red : BRAND.borderStrong,
                }}
              />
            ))}
          </div>
        </div>

        {/* Input box */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            padding: isPortrait ? '24px 26px' : '22px 28px',
            borderRadius: 18,
            backgroundColor: BRAND.bg,
            border: `2px solid ${BRAND.red}`,
            boxShadow: `0 0 0 6px ${BRAND.redSoft}`,
            minHeight: isPortrait ? 112 : 84,
            opacity: cardSwitchOpacity,
          }}
        >
          <span
            style={{
              fontFamily: FONT_MONO,
              fontSize: isPortrait ? 30 : 28,
              fontWeight: 900,
              color: BRAND.red,
              flexShrink: 0,
            }}
          >
            //
          </span>
          <div
            style={{
              fontSize: isPortrait ? 32 : 30,
              fontWeight: 600,
              color: BRAND.ink,
              lineHeight: 1.4,
            }}
          >
            {typed}
            <span
              style={{
                display: 'inline-block',
                width: 4,
                height: isPortrait ? 34 : 32,
                marginLeft: 4,
                verticalAlign: 'middle',
                borderRadius: 2,
                backgroundColor: BRAND.red,
                opacity: blink,
              }}
            />
          </div>
        </div>

        {/* Parsed Output Area */}
        <div
          style={{
            marginTop: 28,
            padding: isPortrait ? '30px 28px' : '28px 32px',
            borderRadius: 20,
            backgroundColor: BRAND.bgSubtle,
            border: `1px solid ${BRAND.border}`,
            opacity: Math.min(cardSwitchOpacity, range(localFrame, [resultStart, resultStart + 10], [0, 1])),
            transform: `translateY(${range(localFrame, [resultStart, resultStart + 14], [18, 0])}px)`,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 18,
            }}
          >
            <span style={{ fontSize: 18, fontWeight: 700, color: BRAND.inkMuted }}>
              自动拆解结果
            </span>
            <span
              style={{
                fontSize: 17,
                fontWeight: 700,
                color: BRAND.mint,
                backgroundColor: BRAND.mintSoft,
                padding: '4px 12px',
                borderRadius: 999,
              }}
            >
              &lt; 1ms · 断网可用
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'baseline',
              gap: 16,
              marginBottom: 22,
            }}
          >
            <span style={{ fontSize: 20, color: BRAND.inkMuted, fontWeight: 600 }}>任务标题</span>
            <strong
              style={{
                fontSize: isPortrait ? 40 : 36,
                fontWeight: 800,
                color: BRAND.ink,
              }}
            >
              {active.title}
            </strong>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
            {active.tokens.map((tok, i) => {
              const pop = springScale(localFrame, fps, resultStart + 4 + i * 4, {
                damping: 65,
                stiffness: 260,
              });
              return (
                <div
                  key={tok.label}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 9,
                    padding: isPortrait ? '12px 20px' : '11px 18px',
                    borderRadius: 12,
                    backgroundColor: tok.bg,
                    color: tok.color,
                    fontSize: isPortrait ? 24 : 22,
                    fontWeight: 700,
                    transform: `scale(${0.75 + pop * 0.25})`,
                    opacity: range(localFrame, [resultStart + 3 + i * 4, resultStart + 11 + i * 4], [0, 1]),
                  }}
                >
                  {tok.icon && <VideoIcon name={tok.icon} size={20} color={tok.color} />}
                  <span>{tok.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom takeaway */}
      <div
        style={{
          position: 'relative',
          marginTop: isPortrait ? 42 : 34,
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          fontSize: isPortrait ? 26 : 23,
          fontWeight: 600,
          color: BRAND.inkSub,
          ...fadeSlideUp(frame, 30, 20, 18),
        }}
      >
        <div style={{ width: 32, height: 4, borderRadius: 99, background: BRAND.gradient }} />
        <span>本地规则毫秒解析 · 联网可选 AI 语义增强</span>
      </div>
    </AbsoluteFill>
  );
};
