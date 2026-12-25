import { useRef, useState } from 'react'

export default function PromoFilmSection() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [started, setStarted] = useState(false)

  const handlePlay = () => {
    setStarted(true)
    const video = videoRef.current
    if (!video) return
    const playPromise = video.play()
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {})
    }
  }

  return (
    <section id="demo" className="section-block section-block--tinted">
      <div className="site-container">
        <div className="section-head section-head--center">
          <div className="section-kicker">
            <span className="section-kicker-slash">//</span>
            <span>PRODUCT FILM · 30S</span>
          </div>
          <h2 className="section-title">30 秒看懂 ChopChop</h2>
          <p className="section-desc">
            一句话自然语言快记、多端持续提醒一端静默，与中国日历重复调度，一次看完核心流程。
          </p>
        </div>

        <div className="film-card">
          <div className="film-frame">
            <video
              ref={videoRef}
              src="/media/promo-16x9.mp4"
              poster="/media/promo-poster.jpg"
              preload="none"
              playsInline
              controls={started}
              onPlay={() => setStarted(true)}
              aria-label="ChopChop 30 秒产品宣传视频"
              className="film-video"
            />

            {!started && (
              <button
                type="button"
                className="film-play-overlay"
                onClick={handlePlay}
                aria-label="播放 ChopChop 30 秒产品宣传视频"
              >
                <span className="film-play-circle">
                  <svg
                    width="30"
                    height="30"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                    focusable="false"
                  >
                    <path d="M8 5.14v14l11-7-11-7z" />
                  </svg>
                </span>
                <span className="film-play-pill tabular">播放宣传片 · 00:30</span>
              </button>
            )}
          </div>

          <div className="film-caption">
            <span>1080p 高清 · 点击播放后加载，不影响首屏打开速度</span>
            <span>自然语言快记 · 多端持续提醒 · 法定节假日与农历重复</span>
          </div>
        </div>
      </div>
    </section>
  )
}
