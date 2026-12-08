import React from 'react';
import Svg, { Path, Rect, Circle } from 'react-native-svg';

export type IconName =
  | 'home'
  | 'card'
  | 'shield'
  | 'chart'
  | 'plus'
  | 'eye'
  | 'eyeOff'
  | 'sun'
  | 'moon'
  | 'search'
  | 'chevron'
  | 'arrowLeft'
  | 'clock'
  | 'copy'
  | 'file'
  | 'camera'
  | 'x'
  | 'check'
  | 'settings'
  | 'lock'
  | 'pause'
  | 'download'
  | 'bell'
  | 'trash'
  | 'refresh'
  | 'fingerprint';

interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
}

export const Icon: React.FC<IconProps> = ({ name, size = 20, color = 'currentColor' }) => {
  const stroke = color;

  const renderPaths = () => {
    switch (name) {
      case 'home':
        return (
          <>
            <Path d="m3 11 9-8 9 8" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M5 10v10h14V10M9 20v-6h6v6" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </>
        );
      case 'card':
        return (
          <>
            <Rect x="3" y="5" width="18" height="14" rx="3" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M3 10h18M7 15h3" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </>
        );
      case 'shield':
        return (
          <>
            <Path d="M12 3 4.5 6v5.3c0 4.7 3.2 8.2 7.5 9.7 4.3-1.5 7.5-5 7.5-9.7V6L12 3Z" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Path d="m9 12 2 2 4-5" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </>
        );
      case 'chart':
        return (
          <Path d="M4 20V10M10 20V4M16 20v-7M22 20H2" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        );
      case 'plus':
        return <Path d="M12 5v14M5 12h14" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />;
      case 'eye':
        return (
          <>
            <Path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Circle cx="12" cy="12" r="2.5" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </>
        );
      case 'eyeOff':
        return (
          <Path
            d="m3 3 18 18M10.5 6.1A9 9 0 0 1 12 6c6 0 9.5 6 9.5 6a15 15 0 0 1-2.1 2.8M6.2 6.2C3.8 8 2.5 12 2.5 12s3.5 6 9.5 6a9 9 0 0 0 3-.5"
            stroke={stroke}
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      case 'sun':
        return (
          <>
            <Circle cx="12" cy="12" r="4" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </>
        );
      case 'moon':
        return <Path d="M20 15.5A8 8 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5Z" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />;
      case 'search':
        return (
          <>
            <Circle cx="10.5" cy="10.5" r="6.5" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Path d="m16 16 5 5" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </>
        );
      case 'chevron':
        return <Path d="m9 18 6-6-6-6" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />;
      case 'arrowLeft':
        return <Path d="m15 18-6-6 6-6" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />;
      case 'clock':
        return (
          <>
            <Circle cx="12" cy="12" r="9" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M12 7v5l3 2" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </>
        );
      case 'copy':
        return (
          <>
            <Rect x="8" y="8" width="11" height="11" rx="2" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </>
        );
      case 'file':
        return (
          <>
            <Path d="M6 3h8l4 4v14H6z" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M14 3v5h5M9 13h6M9 17h4" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </>
        );
      case 'camera':
        return (
          <>
            <Path d="M4 7h3l2-3h6l2 3h3v13H4z" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Circle cx="12" cy="13" r="4" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </>
        );
      case 'x':
        return <Path d="m6 6 12 12M18 6 6 18" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />;
      case 'check':
        return <Path d="m5 12 4 4L19 6" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />;
      case 'settings':
        return (
          <>
            <Circle cx="12" cy="12" r="3" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Path
              d="M19 13.5v-3l-2-.7-.7-1.7.9-2-2.2-2.2-2 .9-1.7-.7-.7-2h-3l-.7 2-1.7.7-2-.9L2 6.1l.9 2-.7 1.7-2 .7v3l2 .7.7 1.7-.9 2 2.2 2.2 2-.9 1.7.7.7 2h3l.7-2 1.7-.7 2 .9 2.2-2.2-.9-2 .7-1.7Z"
              stroke={stroke}
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        );
      case 'lock':
        return (
          <>
            <Rect x="5" y="10" width="14" height="11" rx="3" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M8 10V7a4 4 0 0 1 8 0v3" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </>
        );
      case 'pause':
        return <Path d="M9 7v10M15 7v10" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />;
      case 'download':
        return (
          <>
            <Path d="M12 3v12m-4-4 4 4 4-4M5 21h14" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </>
        );
      case 'bell':
        return (
          <>
            <Path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </>
        );
      case 'trash':
        return (
          <>
            <Path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </>
        );
      case 'refresh':
        return (
          <>
            <Path d="M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.3" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </>
        );
      case 'fingerprint':
        return (
          <>
            <Path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M14 13.12c0 2.38 0 6.38-1 8.88" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M17.29 21.02c.12-.6.43-2.3.5-3.02" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M2 12a10 10 0 0 1 18-6" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M2 16h.01" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M21.8 16c.2-2 .131-5.354 0-6" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M8.65 22c.21-.66.45-1.32.57-2" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M9 6.8a6 6 0 0 1 9 5.2v2" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </>
        );
      default:
        return null;
    }
  };

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {renderPaths()}
    </Svg>
  );
};
