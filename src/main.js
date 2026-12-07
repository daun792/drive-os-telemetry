import { createApp } from 'vue';
import '../data/sample-driving-log.js';
import '../data/vehicle-profile.js';
import '../legacy/firebase.js';
import '../legacy/account.js';
import '../legacy/driving-analysis.js';
import '../legacy/ai-client.js';
import '../legacy/chat-store.js';
import '../legacy/speech.js';
import App from './App.vue';
import router from './router.js';
import './styles.css';
import { startAccount } from './composables/account.js';

startAccount();
createApp(App).use(router).mount('#app');
