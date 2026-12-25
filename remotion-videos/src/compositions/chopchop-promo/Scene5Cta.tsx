import React from 'react';
import { AbsoluteFill } from 'remotion';
import { BRAND, FONT_MONO, FONT_SANS, TIMING } from '../../theme';
import { fadeSlideUp, float, sceneOpacity, springScale, useAnim } from '../../anim';
import { ChopChopLogoMark, DotBackdrop, VideoIcon } from '../../components/ChopChopIcons';

const DURATION = 170;

const PLATFORMS = [
  { label: 'Web 网页版', status: '立即可用', live: true },
  { label: 'Windows', status: '直装可用', live: true },
  { label: 'macOS', status: '直装可用', live: true },
  { label: 'iOS', status: '即将上架', live: false },
  { label: 'Android', status: '即将上架', live: false },
] as const;

export const Scene5Cta: React.FC = () => {
  const { frame, fps, isPortrait } = useAnim();
  const opacity = sceneOpacity(frame, DURATION, TIMING.overlap, 14);

  const logoSpring = springScale(frame, fps, 6, { damping: 62, stiffness: 200 });
  const ctaSpring = springScale(frame, fps, 46, { damping: 68, stiffness: 210 });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: BRAND.bg,
        opacity,
        fontFamily: FONT_SANS,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'column',
        padding: isPortrait ? '170px 68px 240px' : '80px 140px',
      }}
    >
      <DotBackdrop accent="rgba(214, 40, 47, 0.14)" />

      {/* Ambient crimson glow */}
      <div
        style={{
          position: 'absolute',
          width: isPortrait ? 900 : 1260,
          height: isPortrait ? 900 : 780,
          top: '50%',
          left: '50%',
          marginLeft: isPortrait ? -450 : -630,
          marginTop: (isPortrait ? -480 : -400) + float(frame, 14, 180, 0),
          borderRadius: '50%',
          background:
            'radial-gradient(ellipse, rgba(234,28,36,0.16) 0%, rgba(234,28,36,0) 68%)',
          filter: 'blur(34px)',
        }}
      />

      {/* Brand Logo */}
      <div
        style={{
          position: 'relative',
          transform: `scale(${logoSpring})`,
          filter: 'drop-shadow(0 20px 44px rgba(214, 40, 47, 0.30))',
        }}
      >
        <ChopChopLogoMark size={isPortrait ? 132 : 118} gradientId="s5-cta-red" />
      </div>

      {/* Closing Headline */}
      <h2
        style={{
          position: 'relative',
          margin: isPortrait ? '42px 0 0' : '34px 0 0',
          fontSize: isPortrait ? 72 : 68,
          fontWeight: 850,
          letterSpacing: -1.8,
          lineHeight: 1.2,
          color: BRAND.ink,
          textAlign: 'center',
          ...fadeSlideUp(frame, 16, 18, 26),
        }}
      >
        别让重要的事，
        <br />
        止步于<span style={{ color: BRAND.red }}>「响过一次」</span>
      </h2>

      {/* Platform pills */}
      <div
        style={{
          position: 'relative',
          marginTop: isPortrait ? 44 : 36,
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: 14,
          maxWidth: isPortrait ? 860 : 1120,
          ...fadeSlideUp(frame, 28, 18, 20),
        }}
      >
        {PLATFORMS.map((p) => (
          <div
            key={p.label}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              padding: isPortrait ? '12px 22px' : '11px 20px',
              borderRadius: 999,
              backgroundColor: BRAND.surface,
              border: `1.5px solid ${p.live ? BRAND.borderStrong : BRAND.border}`,
              boxShadow: '0 4px 14px rgba(20, 20, 22, 0.05)',
              fontSize: isPortrait ? 22 : 20,
              fontWeight: 700,
              color: p.live ? BRAND.ink : BRAND.inkMuted,
            }}
          >
            {p.live && (
              <span
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: '50%',
                  backgroundColor: BRAND.mint,
                }}
              />
            )}
            <span>{p.label}</span>
            <span
              style={{
                fontSize: 16,
                fontWeight: 600,
                color: p.live ? BRAND.mint : BRAND.inkMuted,
              }}
            >
              {p.status}
            </span>
          </div>
        ))}
      </div>

      {/* Primary Domain CTA */}
      <div
        style={{
          position: 'relative',
          marginTop: isPortrait ? 52 : 44,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 18,
          padding: isPortrait ? '24px 48px' : '22px 44px',
          borderRadius: 999,
          background: BRAND.gradient,
          color: '#FFFFFF',
          boxShadow: '0 18px 46px rgba(214, 40, 47, 0.36)',
          transform: `scale(${0.86 + ctaSpring * 0.14})`,
          opacity: fadeSlideUp(frame, 44, 16, 18).opacity,
        }}
      >
        <span
          style={{
            fontFamily: FONT_MONO,
            fontSize: isPortrait ? 40 : 36,
            fontWeight: 800,
            letterSpacing: -0.5,
          }}
        >
          gochopchop.com
        </span>
        <div
          style={{
            width: 38,
            height: 38,
            borderRadius: '50%',
            backgroundColor: 'rgba(255,255,255,0.22)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <VideoIcon name="check" size={20} color="#FFFFFF" strokeWidth={3} />
        </div>
      </div>

      <p
        style={{
          position: 'relative',
          margin: '26px 0 0',
          fontSize: isPortrait ? 26 : 24,
          fontWeight: 600,
          color: BRAND.inkSub,
          letterSpacing: 0.4,
          ...fadeSlideUp(frame, 58, 18, 14),
        }}
      >
        免登录立即试用 · 一个接一个，麻溜搞定
      </p>
    </AbsoluteFill>
  );
};
