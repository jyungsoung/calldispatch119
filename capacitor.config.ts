import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.drain119.calldispatch',
  appName: '콜배차119',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
    backgroundColor: '#f8fafc',
  },
};

export default config;
