import { t } from './i18n.js';
const update = () => {
  const status = document.getElementById('connection-status');
  const offline = navigator.onLine === false;
  status.textContent = offline ? t('Perangkat offline') : t('Perangkat online');
  status.parentElement.classList.toggle('is-offline', offline);
};
window.addEventListener('online', update);
window.addEventListener('offline', update);
window.addEventListener('pageshow', update);
update();
