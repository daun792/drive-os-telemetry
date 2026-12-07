<script setup>
defineProps({ name: { type: String, default: 'home' } });
const paths = {
  home: 'M3 10 12 3l9 7v10H15v-7H9v7H3z',
  navigation: 'm12 3 8 18-8-5-8 5z',
  weather: 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7m10 10 1.4 1.4M5.6 18.4 7 17m10-10 1.4-1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  logs: 'M3 18 8 12l4 3 8-10M3 3v18h18',
  report: 'M5 20V11M11 20V4M17 20v-7M3 20h18',
  chat: 'M20 16H8l-5 4V5h17zM7 9h9M7 12h6',
  settings: 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2a8 8 0 0 1 16 0v2',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  back: 'M19 12H5m6-6-6 6 6 6',
  upload: 'M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6',
  warn: 'm12 3 10 18H2zM12 9v5M12 17v.5',
  bolt: 'm14 2-9 12h7l-2 8 9-12h-7z',
  temperature: 'M9 14V5a3 3 0 0 1 6 0v9a5 5 0 1 1-6 0M12 7v10',
  wifi: 'M3 8a14 14 0 0 1 18 0M6 12a9 9 0 0 1 12 0M9 16a4 4 0 0 1 6 0M12 20v.2',
  close: 'm5 5 14 14M19 5 5 19',
};
</script>
<template><svg class="app-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="paths[name] || paths.home" /></svg></template>
