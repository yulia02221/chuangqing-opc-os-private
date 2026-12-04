import { MessageSquareText } from 'lucide-react'
import douyinIcon from './platforms/douyin.svg'
import xiaohongshuIcon from './platforms/xiaohongshu.svg'
import bilibiliIcon from './platforms/bilibili.svg'
import kuaishouIcon from './platforms/kuaishou.svg'
import xIcon from './platforms/x.svg'

export type LeadPlatform = '抖音' | '小红书' | 'B站' | '快手' | 'X'

export const PLATFORM_ORDER: LeadPlatform[] = ['抖音', '小红书', 'B站', '快手', 'X']

const PLATFORM_ICONS: Record<string, string> = {
  抖音: douyinIcon,
  小红书: xiaohongshuIcon,
  B站: bilibiliIcon,
  快手: kuaishouIcon,
  X: xIcon,
}

export function PlatformIcon({ platform, size = 20 }: { platform: string; size?: number }) {
  const icon = PLATFORM_ICONS[platform]
  if (!icon) return <MessageSquareText size={size} strokeWidth={1.8} aria-hidden="true" />
  return <span className={`ld-brand-icon ld-brand-icon--${PLATFORM_TONES[platform] || 'green'}`} style={{ width: size, height: size }} aria-hidden="true"><img src={icon} alt="" width={size} height={size} /></span>
}

const PLATFORM_TONES: Record<string, string> = {
  抖音: 'douyin',
  小红书: 'xiaohongshu',
  B站: 'bilibili',
  快手: 'kuaishou',
  X: 'x',
}
