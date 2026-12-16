import { theme as antdTheme, type ThemeConfig } from 'antd'

/**
 * 宋式美学浅色（素笺 · 月白 · 徽墨 · 印泥朱砂 · 汝窑天青）
 * 独立作用于音乐页面及全屏播放页，避免主站切换到黑夜模式时出现深色浮层/弹窗割裂。
 */
export const MUSIC_SONG_ANTD_THEME: ThemeConfig = {
  algorithm: antdTheme.defaultAlgorithm,
  token: {
    colorPrimary: '#567266',
    colorPrimaryHover: '#466055',
    colorPrimaryActive: '#3a5047',
    colorInfo: '#567266',
    colorLink: '#567266',
    colorLinkHover: '#b03a2e',
    colorText: '#252b28',
    colorTextSecondary: '#5c6661',
    colorTextTertiary: '#858d87',
    colorTextQuaternary: '#a3aba5',
    colorTextLightSolid: '#f8f9f5',
    colorBgBase: '#f8f9f5',
    colorBgContainer: '#f8f9f5',
    colorBgElevated: '#fbfcf9',
    colorBgLayout: '#f2f4ef',
    colorBorder: 'rgba(37, 43, 40, 0.14)',
    colorBorderSecondary: 'rgba(37, 43, 40, 0.09)',
    colorFillSecondary: 'rgba(37, 43, 40, 0.05)',
    colorFillTertiary: '#edf1ed',
    borderRadius: 4,
    borderRadiusLG: 6,
    borderRadiusSM: 3,
    boxShadow: '0 10px 28px rgba(37, 43, 40, 0.08)',
    boxShadowSecondary: '0 6px 20px rgba(37, 43, 40, 0.08)',
  },
  components: {
    Button: {
      borderRadius: 4,
      defaultShadow: 'none',
      primaryShadow: 'none',
      defaultBg: '#f8f9f5',
      defaultBorderColor: 'rgba(37, 43, 40, 0.16)',
      defaultColor: '#252b28',
    },
    Segmented: {
      borderRadius: 4,
      trackBg: '#eaece6',
      itemSelectedBg: '#fbfcf9',
      itemSelectedColor: '#252b28',
      itemColor: '#5c6661',
      itemHoverColor: '#252b28',
    },
    Input: {
      borderRadius: 4,
      activeShadow: '0 0 0 3px rgba(86, 114, 102, 0.14)',
    },
    Modal: {
      borderRadiusLG: 6,
      contentBg: '#fbfcf9',
      headerBg: '#fbfcf9',
    },
    Drawer: {
      colorBgElevated: '#f8f9f5',
    },
    Popover: {
      colorBgElevated: '#fbfcf9',
    },
    Table: {
      headerBg: 'transparent',
      headerColor: '#858d87',
      rowHoverBg: 'rgba(37, 43, 40, 0.03)',
      borderColor: 'rgba(37, 43, 40, 0.1)',
    },
  },
}
