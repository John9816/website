import { Popover } from 'antd'
import { SlidersHorizontal } from 'lucide-react'
import { useMusicAppearance } from '../../utils/musicAppearance'

/** 音乐页外观入口：仅保留有效的宋式界面动效开关。 */
export default function MusicAppearanceMenu() {
  const appearance = useMusicAppearance()

  const content = (
    <div className="music-appearance">
      <div className="music-appearance__head">
        <strong>界面偏好</strong>
        <span>宋式素笺 · 仅作用于音乐页</span>
      </div>

      <div className="music-appearance__group">
        <small>动效</small>
        <button
          type="button"
          className="music-appearance__row"
          onClick={() => appearance.setMotion(!appearance.motion)}
          aria-pressed={appearance.motion}
        >
          <span>
            <b>界面动效</b>
            <em>封面呼吸、切歌过渡与控件微动效</em>
          </span>
          <i
            className={`music-appearance__switch${
              appearance.motion ? ' is-on' : ''
            }`}
          />
        </button>
      </div>

      <div className="music-appearance__group">
        <small>皮肤帧率</small>
        <div className="music-appearance__fps">
          {([24, 60, 120] as const).map((v) => (
            <button key={v} type="button" className={appearance.fps === v ? 'is-active' : ''} onClick={() => appearance.setFps(v)}>{v}fps</button>
          ))}
        </div>
      </div>
      <p className="music-appearance__foot">
        设置保存在本机浏览器；系统开启「减少动态效果」时会自动降级为静态。
      </p>
    </div>
  )

  return (
    <Popover
      content={content}
      trigger="click"
      placement="bottomRight"
      overlayClassName="music-appearance-popover"
    >
      <button
        type="button"
        className="music-studio-icon"
        aria-label="界面偏好"
        title="界面偏好"
      >
        <SlidersHorizontal size={18} />
      </button>
    </Popover>
  )
}
