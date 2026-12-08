export interface Theme {
  bg: string;
  surface: string;
  surface2: string;
  text: string;
  text2: string;
  text3: string;
  line: string;
  accent: string;
  accentText: string;
  soft: string;
  warning: string;
}

export const darkTheme: Theme = {
  bg: '#0f0f10',
  surface: '#19191b',
  surface2: '#242426',
  text: '#f5f5f5',
  text2: '#a7a7aa',
  text3: '#737378',
  line: 'rgba(255, 255, 255, 0.08)',
  accent: '#f1f1f2',
  accentText: '#111112',
  soft: '#242426',
  warning: '#d1a04b',
};

export const lightTheme: Theme = {
  bg: '#f5f6f8',
  surface: '#ffffff',
  surface2: '#eef1f5',
  text: '#151922',
  text2: '#697386',
  text3: '#8d96a5',
  line: 'rgba(17, 24, 39, 0.1)',
  accent: '#1d2939',
  accentText: '#ffffff',
  soft: '#edf0f4',
  warning: '#a86f10',
};
