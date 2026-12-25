import React from 'react';
import { AbsoluteFill } from 'remotion';
import { BRAND, FONT_MONO, FONT_SANS } from '../../theme';
import { ChopChopLogoMark, DotBackdrop, VideoIcon } from '../../components/ChopChopIcons';

/**
 * 1920x1080 static poster for the website video player (<video poster>).
 * Intentionally keeps the dead center calm so the circular Play button sits
 * cleanly between the headline and bottom highlight pills.
 */
export const PromoPoster: React.FC = () => {
  return (
    <AbsoluteFill
      style={{
        backgroundColor: BRAND.bg,
        fontFamily: FONT_SANS,
        overflow: 'hidden',
        padding: '84px 128px',
        flexDirection: 'column',
        justifyContent: 'space-between',
      }}
    >
      <DotBackdrop accent="rgba(214, 40, 47, 0.14)" />

      {/* Top row: brand + film tag */}
      <div
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          <ChopChopLogoMark size={64} gradientId="poster-logo-red" />
          <div>
            <div style={{ fontSize: 36, fontWeight: 850, letterSpacing: -1, color: BRAND.ink }}>
              ChopChop
            </div>
            <div style={{ fontSize: 19, fontWeight: 600, color: BRAND.inkMuted }}>
              一个接一个，麻溜搞定。
            </div>
          </div>
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
            padding: '10px 22px',
            borderRadius: 999,
            backgroundColor: BRAND.surface,
            border: `1.5px solid ${BRAND.borderStrong}`,
            fontFamily: FONT_MONO,
            fontSize: 20,
            fontWeight: 700,
            color: BRAND.red,
          }}
        >
          <span>PRODUCT FILM · 00:30</span>
        </div>
      </div>

      {/* Upper-center headline (leaving center clear for Play button) */}
      <div
        style={{
          position: 'relative',
          textAlign: 'center',
          marginTop: -270,
        }}
      >
        <h1
          style={{
            margin: 0,
            fontSize: 78,
            fontWeight: 850,
            letterSpacing: -2,
            lineHeight: 1.15,
            color: BRAND.ink,
          }}
        >
          待办不止记下来，更要追着你<span style={{ color: BRAND.red }}>麻溜搞定</span>
        </h1>
      </div>

      {/* Bottom 3 visual highlight cards */}
      <div
        style={{
          position: 'relative',
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: 24,
        }}
      >
        {[
          {
            icon: 'sparkle' as const,
            tint: BRAND.azure,
            soft: BRAND.azureSoft,
            title: '一句话自然语言快记',
            sub: '本地毫秒解析时间、提醒与重复规则',
          },
          {
            icon: 'bell' as const,
            tint: BRAND.red,
            soft: BRAND.redSoft,
            title: '多端持续提醒 · 一端静默',
            sub: '按设定间隔跟进，任一端处理全端同步',
          },
          {
            icon: 'repeat' as const,
            tint: BRAND.violet,
            soft: BRAND.violetSoft,
            title: '法定节假日 · 农历 · 艾宾浩斯',
            sub: '免登录本地试用，断网队列照常同步',
          },
        ].map((item) => (
          <div
            key={item.title}
            style={{
              backgroundColor: BRAND.surface,
              borderRadius: 22,
              padding: '26px 28px',
              border: `1.5px solid ${BRAND.border}`,
              boxShadow: '0 14px 36px rgba(20, 20, 22, 0.06)',
              display: 'flex',
              alignItems: 'center',
              gap: 20,
            }}
          >
            <div
              style={{
                width: 58,
                height: 58,
                borderRadius: 16,
                backgroundColor: item.soft,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <VideoIcon name={item.icon} size={28} color={item.tint} />
            </div>
            <div>
              <div style={{ fontSize: 24, fontWeight: 800, color: BRAND.ink }}>{item.title}</div>
              <div style={{ fontSize: 18, color: BRAND.inkMuted, marginTop: 4 }}>{item.sub}</div>
            </div>
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};
