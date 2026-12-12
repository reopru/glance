// Ask the browser to keep the screen on while the dashboard is visible.
// Browsers without the Screen Wake Lock API (such as iOS 12) ignore this.
export function keepScreenOn(): void {
  var nav = navigator as any;
  if (!nav.wakeLock || !nav.wakeLock.request) return;

  var lock: any = null;
  var pending = false;

  function request() {
    if (pending || lock || document.visibilityState !== 'visible') return;
    pending = true;
    nav.wakeLock.request('screen').then(
      function (sentinel: any) {
        pending = false;
        lock = sentinel;
        sentinel.addEventListener('release', function () {
          lock = null;
        });
      },
      function () {
        // Refused, for example in battery saver. Retried below.
        pending = false;
      }
    );
  }

  document.addEventListener('visibilitychange', request);
  document.addEventListener('click', request);
  window.setInterval(request, 60000);
  request();
}
