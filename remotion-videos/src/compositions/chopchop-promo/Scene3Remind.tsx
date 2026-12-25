import React from 'react';
import { AbsoluteFill } from 'remotion';
import { BRAND, FONT_MONO, FONT_SANS } from '../../theme';
import { fadeSlideUp, range, sceneOpacity, springScale, useAnim } from '../../anim';
import { DotBackdrop, PointerCursor, VideoIcon, VideoIconName } from '../../components/ChopChopIcons';

const DURATION = 245;

const DEVICES: {
  id: string;
  name: string;
  sub: string;
  icon: VideoIconName;
  syncDelay: number;
}[] = [
  { id: 'desktop', name: '桌面端', sub: 'Windows / macOS 托盘弹窗', icon: 'desktop', syncDelay: 0 },
  { id: 'mobile', name: '移动端', sub: 'iOS 时效性通知 / Android', icon: 'phone', syncDelay: 7 },
  { id: 'web', name: 'Web 网页端', sub: '右侧持续提醒抽屉', icon: 'globe', syncDelay: 14 },
];

export const Scene3Remind: React.FC = () => {
  const { frame, fps, isPortrait } = useAnim();
  const opacity = sceneOpacity(frame, DURATION);

  // Beat timeline:
  // 0..64:   1st alert (14:00)
  // 64..142: 2nd persistent follow-up (14:05)
  // 118..142: cursor moves to Desktop "完成" button & clicks at frame 142
  // 142..245: emerald sync wave silences all 3 devices
  const resolvedFrame = 142;
  const ringCount = frame < 64 ? 1 : 2;
  const isResolved = frame >= resolvedFrame;

  const pulseCycle = ((frame % 26) / 26);
  const pulseRingScale = 1 + pulseCycle * 0.9;
  const pulseRingOpacity = isResolved ? 0 : (1 - pulseCycle) * 0.55;

  // Pointer targeting Desktop card's "完成" button
  const cursorVisible = Math.min(
    range(frame, [112, 120], [0, 1]),
    range(frame, [156, 166], [1, 0]),
  );
  const cursorX = isPortrait
    ? range(frame, [114, 136], [620, 162])
    : range(frame, [114, 136], [560, 228]);
  const cursorY = isPortrait
    ? range(frame, [114, 136], [1020, 842])
    : range(frame, [114, 136], [820, 706]);
  const clickPress = frame >= 139 && frame <= 146 ? 0.86 : 1;

  const syncBannerSpring = springScale(frame, fps, resolvedFrame, { damping: 75, stiffness: 220 });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: BRAND.bg,
        opacity,
        fontFamily: FONT_SANS,
        overflow: 'hidden',
        padding: isPortrait ? '170px 64px 230px' : '78px 132px',
        flexDirection: 'column',
        justifyContent: 'center',
      }}
    >
      <DotBackdrop accent={isResolved ? 'rgba(21, 128, 61, 0.11)' : 'rgba(214, 40, 47, 0.13)'} />

      {/* Header */}
      <div style={{ position: 'relative' }}>
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
            fontSize: isPortrait ? 24 : 21,
            fontWeight: 700,
            color: isResolved ? BRAND.mint : BRAND.red,
            letterSpacing: 1,
            ...fadeSlideUp(frame, 4, 16, 18),
          }}
        >
          <span style={{ fontFamily: FONT_MONO, fontWeight: 900 }}>//</span>
          <span>02 多端统一持续提醒</span>
        </div>

        <h2
          style={{
            margin: '14px 0 0',
            fontSize: isPortrait ? 64 : 60,
            fontWeight: 850,
            letterSpacing: -1.4,
            lineHeight: 1.18,
            color: BRAND.ink,
            ...fadeSlideUp(frame, 10, 18, 22),
          }}
        >
          追着你办完，
          {isPortrait ? <br /> : null}
          <span style={{ color: isResolved ? BRAND.mint : BRAND.red }}>一端处理全端静默</span>
        </h2>
      </div>

      {/* Live Timeline Status Strip */}
      <div
        style={{
          position: 'relative',
          marginTop: isPortrait ? 34 : 28,
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: isPortrait ? 12 : 16,
          padding: isPortrait ? '18px 24px' : '16px 24px',
          borderRadius: 18,
          backgroundColor: isResolved ? BRAND.mintSoft : BRAND.redSoft,
          border: `1.5px solid ${isResolved ? BRAND.mintBorder : BRAND.redBorder}`,
          ...fadeSlideUp(frame, 18, 16, 16),
        }}
      >
        <div style={{ position: 'relative', width: 16, height: 16, flexShrink: 0 }}>
          {!isResolved && (
            <div
              style={{
                position: 'absolute',
                inset: -4,
                borderRadius: '50%',
                backgroundColor: BRAND.red,
                transform: `scale(${pulseRingScale})`,
                opacity: pulseRingOpacity,
              }}
            />
          )}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              borderRadius: '50%',
              backgroundColor: isResolved ? BRAND.mint : BRAND.red,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {isResolved && <VideoIcon name="check" size={11} color="#FFFFFF" strokeWidth={3} />}
          </div>
        </div>

        <span
          style={{
            fontSize: isPortrait ? 23 : 22,
            fontWeight: 700,
            color: isResolved ? BRAND.mint : BRAND.red,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {isResolved
            ? '已在桌面端标记完成 · WebSocket 实时广播全端静默'
            : ringCount === 1
            ? '14:00 · 第 1 次到点提醒（设定每 5 分钟持续跟进）'
            : '14:05 · 第 2 次持续跟进中 — 未处理前绝不轻易消失'}
        </span>
      </div>

      {/* 3 Synced Device Cards */}
      <div
        style={{
          position: 'relative',
          marginTop: isPortrait ? 32 : 30,
          display: 'grid',
          gridTemplateColumns: isPortrait ? '1fr' : 'repeat(3, 1fr)',
          gap: isPortrait ? 22 : 26,
        }}
      >
        {DEVICES.map((dev, idx) => {
          const devSilent = frame >= resolvedFrame + dev.syncDelay;
          const devFlip = springScale(frame, fps, resolvedFrame + dev.syncDelay, {
            damping: 72,
            stiffness: 230,
          });
          const entry = fadeSlideUp(frame, 20 + idx * 8, 18, 28);
          const btnScale = dev.id === 'desktop' && frame >= 139 && frame <= 145 ? 0.92 : 1;

          return (
            <div
              key={dev.id}
              style={{
                ...entry,
                backgroundColor: BRAND.surface,
                borderRadius: 24,
                padding: isPortrait ? '26px 28px' : '28px 26px',
                border: `2px solid ${devSilent ? BRAND.mintBorder : BRAND.redBorder}`,
                boxShadow: devSilent
                  ? '0 14px 36px rgba(21, 128, 61, 0.10)'
                  : '0 18px 44px rgba(214, 40, 47, 0.12)',
                display: 'flex',
                flexDirection: 'column',
                gap: isPortrait ? 18 : 20,
                transform: `${entry.transform} scale(${
                  devSilent ? 0.985 + devFlip * 0.015 : 1
                })`,
              }}
            >
              {/* Device header */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <div
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: 15,
                    backgroundColor: devSilent ? BRAND.mintSoft : BRAND.bgSubtle,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <VideoIcon
                    name={dev.icon}
                    size={26}
                    color={devSilent ? BRAND.mint : BRAND.ink}
                  />
                </div>
                <div>
                  <div style={{ fontSize: 24, fontWeight: 800, color: BRAND.ink }}>{dev.name}</div>
                  <div style={{ fontSize: 17, color: BRAND.inkMuted, marginTop: 2 }}>{dev.sub}</div>
                </div>
                <div
                  style={{
                    marginLeft: 'auto',
                    padding: '5px 12px',
                    borderRadius: 999,
                    fontSize: 15,
                    fontWeight: 700,
                    backgroundColor: devSilent ? BRAND.mintSoft : BRAND.redSoft,
                    color: devSilent ? BRAND.mint : BRAND.red,
                  }}
                >
                  {devSilent ? '已静默' : `第 ${ringCount} 次`}
                </div>
              </div>

              {/* Notification Screen Body */}
              <div
                style={{
                  borderRadius: 16,
                  padding: isPortrait ? '20px 22px' : '22px 20px',
                  backgroundColor: devSilent ? BRAND.mintSoft : BRAND.bg,
                  border: `1px solid ${devSilent ? BRAND.mintBorder : BRAND.border}`,
                  minHeight: isPortrait ? 128 : 172,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                }}
              >
                {devSilent ? (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 12,
                      color: BRAND.mint,
                      fontSize: 22,
                      fontWeight: 700,
                      transform: `scale(${0.86 + devFlip * 0.14})`,
                    }}
                  >
                    <div
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: '50%',
                        backgroundColor: BRAND.mint,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <VideoIcon name="check" size={19} color="#FFFFFF" strokeWidth={3} />
                    </div>
                    <span>已同步静默 · 徽标已清除</span>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: 16,
                        fontWeight: 700,
                        color: BRAND.red,
                      }}
                    >
                      <VideoIcon name="bell" size={16} color={BRAND.red} />
                      <span>ChopChop 持续提醒 · 每 5 分钟</span>
                    </div>
                    <div style={{ fontSize: 22, fontWeight: 750, color: BRAND.ink }}>
                      提交 Q1 产品路线图评审稿
                    </div>
                    {dev.id === 'desktop' && (
                      <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
                        <div
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '9px 18px',
                            borderRadius: 10,
                            background: BRAND.gradient,
                            color: '#FFFFFF',
                            fontSize: 18,
                            fontWeight: 700,
                            transform: `scale(${btnScale})`,
                            boxShadow: '0 6px 16px rgba(214, 40, 47, 0.30)',
                          }}
                        >
                          <VideoIcon name="check" size={16} color="#FFFFFF" strokeWidth={2.8} />
                          <span>完成</span>
                        </div>
                        <div
                          style={{
                            padding: '9px 16px',
                            borderRadius: 10,
                            backgroundColor: BRAND.surface,
                            border: `1px solid ${BRAND.borderStrong}`,
                            color: BRAND.inkSub,
                            fontSize: 18,
                            fontWeight: 600,
                          }}
                        >
                          延后 15 分
                        </div>
                      </div>
                    )}
                    {dev.id !== 'desktop' && (
                      <div style={{ fontSize: 17, color: BRAND.inkMuted }}>
                        到点未处理，等待任意一端确认…
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom reassurance pill */}
      <div
        style={{
          position: 'relative',
          marginTop: isPortrait ? 34 : 28,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 14,
          ...fadeSlideUp(frame, 36, 18, 16),
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div
            style={{
              width: 30,
              height: 4,
              borderRadius: 99,
              background: isResolved ? BRAND.mint : BRAND.gradient,
            }}
          />
          <span style={{ fontSize: isPortrait ? 24 : 22, fontWeight: 600, color: BRAND.inkSub }}>
            关闭桌面窗口仍驻留托盘 · 断网时由本机兜底提醒
          </span>
        </div>

        {isResolved && (
          <div
            style={{
              padding: '8px 18px',
              borderRadius: 999,
              backgroundColor: BRAND.mint,
              color: '#FFFFFF',
              fontSize: 19,
              fontWeight: 700,
              transform: `scale(${0.85 + syncBannerSpring * 0.15})`,
            }}
          >
            全端已同步 ✓
          </div>
        )}
      </div>

      {/* Animated Pointer clicking Desktop "完成" */}
      <PointerCursor x={cursorX} y={cursorY} opacity={cursorVisible} scale={clickPress} />
    </AbsoluteFill>
  );
};
