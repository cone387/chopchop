import React from 'react';
import { Composition, Still } from 'remotion';
import { ChopChopPromo } from './compositions/chopchop-promo/VideoComposition';
import { PromoPoster } from './compositions/chopchop-promo/PromoPoster';
import { TIMING } from './theme';

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="chopchop-promo-16x9"
        component={ChopChopPromo}
        durationInFrames={TIMING.total}
        fps={TIMING.fps}
        width={1920}
        height={1080}
      />
      <Composition
        id="chopchop-promo-9x16"
        component={ChopChopPromo}
        durationInFrames={TIMING.total}
        fps={TIMING.fps}
        width={1080}
        height={1920}
      />
      <Still
        id="chopchop-promo-poster"
        component={PromoPoster}
        width={1920}
        height={1080}
      />
    </>
  );
};
