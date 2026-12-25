import React from 'react';
import { AbsoluteFill } from 'remotion';
import { BRAND, FONT_SANS } from '../../theme';
import { fadeSlideUp, float, range, sceneOpacity, springScale, useAnim } from '../../anim';
import { ChopChopLogoMark, DotBackdrop, VideoIcon } from '../../components/ChopChopIcons';

const DURATION = 115;

export const Scene1Brand: React.FC = () => {
  const { frame, fps, isPortrait } = useAnim();
  const opacity = sceneOpacity(frame, DURATION, 0);

  // Beat 1 (0..46f): pain-point ordinary notification gets swiped away
  const hookOut = range(frame, [38, 48], [1, 0]);
  const notifSlideIn = range(frame, [2, 14], [-36, 0]);
  const notifSwipeX = range(frame, [20, 35], [0, isPortrait ? 520 : 620]);
  const notifAlpha = Math.min(range(frame, [2, 12], [0, 1]), range(frame, [22, 34], [1, 0]));
  const questionAlpha = Math.min(range(frame, [16, 26], [0, 1]), hookOut);

  // Diagonal slash sweep transition (36..54f)
  const slashProgress = range(frame, [36, 54], [-1.2, 1.4]);
  const slashVisible = frame >= 35 && frame <= 56;

  // Beat 2 (45..115f): ChopChop brand reveal
  const brandIn = range(frame, [45, 56], [0, 1]);
  const logoSpring = springScale(frame, fps, 46, { damping: 58, stiffness: 210 });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: BRAND.bg,
        opacity,
        fontFamily: FONT_SANS,
        overflow: 'hidden',
      }}
    >
      <DotBackdrop accent="rgba(214, 40, 47, 0.12)" />

      {/* Subtle ambient red glow */}
      <div
        style={{
          position: 'absolute',
          width: isPortrait ? 900 : 1100,
          height: isPortrait ? 900 : 720,
          left: '50%',
          top: '50%',
          marginLeft: isPortrait ? -450 : -550,
          marginTop: (isPortrait ? -480 : -380) + float(frame, 18, 180, 0),
          borderRadius: '50%',
          background:
            'radial-gradient(circle, rgba(234,28,36,0.14) 0%, rgba(234,28,36,0) 68%)',
          filter: 'blur(36px)',
          opacity: brandIn,
        }}
      />

      {/* Beat 1: Pain-point hook */}
      <AbsoluteFill
        style={{
          justifyContent: 'center',
          alignItems: 'center',
          padding: isPortrait ? '0 76px' : '0 180px',
          opacity: hookOut,
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: isPortrait ? 44 : 36,
          }}
        >
          {/* Ordinary notification that gets swiped away */}
          <div
            style={{
              width: isPortrait ? 780 : 680,
              padding: isPortrait ? '28px 32px' : '24px 30px',
              borderRadius: 24,
              backgroundColor: BRAND.surface,
              border: `1.5px solid ${BRAND.borderStrong}`,
              boxShadow: '0 18px 44px rgba(20, 20, 22, 0.08)',
              display: 'flex',
              alignItems: 'center',
              gap: 22,
              opacity: notifAlpha,
              transform: `translateY(${notifSlideIn}px) translateX(${notifSwipeX}px) rotate(${range(
                frame,
                [20, 35],
                [0, 5],
              )}deg)`,
            }}
          >
            <div
              style={{
                width: 58,
                height: 58,
                borderRadius: 16,
                backgroundColor: BRAND.bgSubtle,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <VideoIcon name="bell" size={28} color={BRAND.inkMuted} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 20, color: BRAND.inkMuted, fontWeight: 600 }}>
                普通提醒 · 14:00
              </div>
              <div
                style={{
                  marginTop: 4,
                  fontSize: isPortrait ? 28 : 26,
                  fontWeight: 700,
                  color: BRAND.ink,
                }}
              >
                提交 Q1 产品路线图评审稿
              </div>
            </div>
            <div
              style={{
                padding: '6px 14px',
                borderRadius: 999,
                backgroundColor: BRAND.bgSubtle,
                fontSize: 18,
                color: BRAND.inkMuted,
                fontWeight: 600,
              }}
            >
              已划掉
            </div>
          </div>

          <div
            style={{
              fontSize: isPortrait ? 58 : 64,
              fontWeight: 800,
              letterSpacing: -1.2,
              color: BRAND.ink,
              textAlign: 'center',
              lineHeight: 1.25,
              opacity: questionAlpha,
              transform: `translateY(${range(frame, [16, 28], [22, 0])}px)`,
            }}
          >
            提醒只响一次，
            {isPortrait ? <br /> : null}
            <span style={{ color: BRAND.red }}>划掉就彻底忘了？</span>
          </div>
        </div>
      </AbsoluteFill>

      {/* Beat 2: Brand reveal */}
      <AbsoluteFill
        style={{
          justifyContent: 'center',
          alignItems: 'center',
          flexDirection: 'column',
          padding: isPortrait ? '0 72px' : '0 140px',
          opacity: brandIn,
        }}
      >
        <div
          style={{
            transform: `scale(${logoSpring})`,
            filter: 'drop-shadow(0 22px 46px rgba(214, 40, 47, 0.28))',
          }}
        >
          <ChopChopLogoMark size={isPortrait ? 148 : 134} gradientId="s1-brand-red" />
        </div>

        <h1
          style={{
            margin: isPortrait ? '42px 0 0' : '34px 0 0',
            fontSize: isPortrait ? 104 : 96,
            fontWeight: 850,
            letterSpacing: -2.4,
            color: BRAND.ink,
            ...fadeSlideUp(frame, 52, 18, 28),
          }}
        >
          ChopChop
        </h1>

        <div
          style={{
            marginTop: 22,
            padding: isPortrait ? '13px 34px' : '11px 30px',
            borderRadius: 999,
            backgroundColor: BRAND.redSoft,
            border: `1.5px solid ${BRAND.redBorder}`,
            ...fadeSlideUp(frame, 62, 18, 22),
          }}
        >
          <span
            style={{
              fontSize: isPortrait ? 34 : 30,
              fontWeight: 700,
              color: BRAND.red,
              letterSpacing: 1.2,
            }}
          >
            一个接一个，麻溜搞定。
          </span>
        </div>

        <p
          style={{
            margin: '26px 0 0',
            fontSize: isPortrait ? 32 : 28,
            fontWeight: 500,
            color: BRAND.inkSub,
            textAlign: 'center',
            lineHeight: 1.5,
            ...fadeSlideUp(frame, 72, 18, 18),
          }}
        >
          跨端个人待办与持续提醒助手
        </p>

        <div
          style={{
            marginTop: 36,
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            fontSize: isPortrait ? 22 : 20,
            fontWeight: 600,
            color: BRAND.inkMuted,
            ...fadeSlideUp(frame, 80, 18, 14),
          }}
        >
          <span>Desktop</span>
          <span>·</span>
          <span>Web</span>
          <span>·</span>
          <span>iOS</span>
          <span>·</span>
          <span>Android</span>
        </div>
      </AbsoluteFill>

      {/* Kinetic signature twin slash wipe (//) */}
      {slashVisible && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            transform: `translateX(${slashProgress * (isPortrait ? 1300 : 2100)}px) skewX(-20deg)`,
            display: 'flex',
            justifyContent: 'center',
            gap: 36,
          }}
        >
          <div
            style={{
              width: isPortrait ? 160 : 210,
              height: '140%',
              marginTop: '-20%',
              background: BRAND.gradient,
              boxShadow: '0 0 60px rgba(214,40,47,0.35)',
            }}
          />
          <div
            style={{
              width: isPortrait ? 90 : 120,
              height: '140%',
              marginTop: '-20%',
              background: BRAND.gradient,
              opacity: 0.85,
            }}
          />
        </div>
      )}
    </AbsoluteFill>
  );
};
