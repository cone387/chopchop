import React from 'react';
import { AbsoluteFill } from 'remotion';
import { BRAND, FONT_MONO, FONT_SANS } from '../../theme';
import { fadeSlideUp, range, sceneOpacity, staggerItem, useAnim } from '../../anim';
import { DotBackdrop, VideoIcon, VideoIconName } from '../../components/ChopChopIcons';

const DURATION = 205;

interface PillarCard {
  title: string;
  desc: string;
  badge: string;
  icon: VideoIconName;
  tint: string;
  soft: string;
  border: string;
}

const PILLARS: PillarCard[] = [
  {
    title: '法定工作日 & 调休',
    desc: '自动跟随国务院放假与周末补班安排，遇节假日可跳过或自动顺延。',
    badge: '含调休补班',
    icon: 'calendar',
    tint: BRAND.red,
    soft: BRAND.redSoft,
    border: BRAND.redBorder,
  },
  {
    title: '传统农历循环',
    desc: '农历生日、初一十五原生排期，自动处理大小月与闰月换算。',
    badge: '农历八月十五',
    icon: 'moon',
    tint: BRAND.amber,
    soft: BRAND.amberSoft,
    border: BRAND.amberBorder,
  },
  {
    title: '艾宾浩斯记忆曲线',
    desc: '内置 +1 / 2 / 4 / 7 / 15 / 30 天科学复习节点，背词备考自动推进。',
    badge: '6 轮科学复习',
    icon: 'brain',
    tint: BRAND.violet,
    soft: BRAND.violetSoft,
    border: BRAND.violetBorder,
  },
  {
    title: '离线优先 & 数据自主',
    desc: '免注册本地试用、断网照常读写同步；0 广告无追踪，JSON 一键备份。',
    badge: '零门槛 · 随时带走',
    icon: 'shield',
    tint: BRAND.mint,
    soft: BRAND.mintSoft,
    border: BRAND.mintBorder,
  },
];

const spotlight = (frame: number, index: number, start = 62, step = 30) => {
  const s = start + index * step;
  return Math.min(
    range(frame, [s - 8, s + 4], [0, 1]),
    range(frame, [s + step - 8, s + step + 6], [1, 0]),
  );
};

export const Scene4Engine: React.FC = () => {
  const { frame, isPortrait } = useAnim();
  const opacity = sceneOpacity(frame, DURATION);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: BRAND.bg,
        opacity,
        fontFamily: FONT_SANS,
        overflow: 'hidden',
        padding: isPortrait ? '175px 68px 235px' : '86px 140px',
        flexDirection: 'column',
        justifyContent: 'center',
      }}
    >
      <DotBackdrop accent="rgba(124, 58, 237, 0.09)" />

      {/* Header */}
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
          <span>03 硬核调度 · 离线自主</span>
        </div>

        <h2
          style={{
            margin: '14px 0 0',
            fontSize: isPortrait ? 64 : 62,
            fontWeight: 850,
            letterSpacing: -1.4,
            lineHeight: 1.18,
            color: BRAND.ink,
            ...fadeSlideUp(frame, 10, 18, 22),
          }}
        >
          懂中国日历，
          {isPortrait ? <br /> : null}
          更尊重你的数据
        </h2>
      </div>

      {/* 2x2 Grid (16:9) or 4-row Stack (9:16) */}
      <div
        style={{
          position: 'relative',
          marginTop: isPortrait ? 40 : 42,
          display: 'grid',
          gridTemplateColumns: isPortrait ? '1fr' : 'repeat(2, 1fr)',
          gap: isPortrait ? 22 : 26,
        }}
      >
        {PILLARS.map((card, i) => {
          const entry = staggerItem(frame, i, 16, 9, 18, 34);
          const hi = spotlight(frame, i);
          return (
            <div
              key={card.title}
              style={{
                ...entry,
                backgroundColor: BRAND.surface,
                borderRadius: 24,
                padding: isPortrait ? '28px 30px' : '34px 36px',
                border: `2px solid ${hi > 0.35 ? card.tint : BRAND.border}`,
                boxShadow:
                  hi > 0.05
                    ? `0 ${14 + hi * 16}px ${36 + hi * 24}px rgba(20, 20, 22, ${0.06 + hi * 0.08})`
                    : '0 8px 24px rgba(20, 20, 22, 0.05)',
                transform: `${entry.transform} translateY(${-hi * 7}px) scale(${1 + hi * 0.022})`,
                display: 'flex',
                flexDirection: isPortrait ? 'row' : 'column',
                alignItems: isPortrait ? 'flex-start' : 'stretch',
                gap: isPortrait ? 22 : 16,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexShrink: 0,
                }}
              >
                <div
                  style={{
                    width: isPortrait ? 62 : 64,
                    height: isPortrait ? 62 : 64,
                    borderRadius: 18,
                    backgroundColor: hi > 0.45 ? card.tint : card.soft,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <VideoIcon
                    name={card.icon}
                    size={30}
                    color={hi > 0.45 ? '#FFFFFF' : card.tint}
                  />
                </div>

                {!isPortrait && (
                  <span
                    style={{
                      padding: '6px 14px',
                      borderRadius: 999,
                      backgroundColor: card.soft,
                      border: `1px solid ${card.border}`,
                      color: card.tint,
                      fontSize: 17,
                      fontWeight: 700,
                    }}
                  >
                    {card.badge}
                  </span>
                )}
              </div>

              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <strong
                    style={{
                      fontSize: isPortrait ? 30 : 30,
                      fontWeight: 800,
                      color: BRAND.ink,
                      letterSpacing: -0.4,
                    }}
                  >
                    {card.title}
                  </strong>
                  {isPortrait && (
                    <span
                      style={{
                        padding: '4px 12px',
                        borderRadius: 999,
                        backgroundColor: card.soft,
                        color: card.tint,
                        fontSize: 16,
                        fontWeight: 700,
                      }}
                    >
                      {card.badge}
                    </span>
                  )}
                </div>
                <p
                  style={{
                    margin: '10px 0 0',
                    fontSize: isPortrait ? 22 : 21,
                    lineHeight: 1.55,
                    color: BRAND.inkSub,
                  }}
                >
                  {card.desc}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
