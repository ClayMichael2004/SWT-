import { Platform } from 'react-native';

export const noScrollbarProps = {
  showsVerticalScrollIndicator: false,
  showsHorizontalScrollIndicator: false,
  overScrollMode: 'never' as const,
  bounces: true,
};

// Inject global web CSS to suppress browser right-side scrollbars
export function injectGlobalScrollbarHiding() {
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    const styleId = 'swt-hide-scrollbar-style';
    if (!document.getElementById(styleId)) {
      const style = document.createElement('style');
      style.id = styleId;
      style.textContent = `
        /* Hide scrollbar for Chrome, Safari, Edge, Opera */
        *::-webkit-scrollbar {
          display: none !important;
          width: 0px !important;
          height: 0px !important;
          background: transparent !important;
        }
        /* Hide scrollbar for Firefox and IE */
        * {
          scrollbar-width: none !important;
          -ms-overflow-style: none !important;
        }
        html, body, #root {
          overflow-x: hidden !important;
          scrollbar-width: none !important;
          -ms-overflow-style: none !important;
        }
      `;
      document.head.appendChild(style);
    }
  }
}
