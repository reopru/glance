// Official NIMH warnings (through MeteoAlarm), shared by every screen
import { useEffect, useState } from 'preact/hooks';

export interface OfficialAlert {
  cityId: string;
  level: 'yellow' | 'orange' | 'red';
  kind: string;
  onsetMs: number;
  expiresMs: number;
}

var LEVEL_NAMES = { yellow: 'Жълт код', orange: 'Оранжев код', red: 'Червен код' };
var LEVEL_RANK = { yellow: 1, orange: 2, red: 3 };
var POLL_MS = 5 * 60 * 1000;

var current: OfficialAlert[] = [];
var listeners: Array<() => void> = [];
var started = false;

function load(): void {
  fetch('/api/alerts', { cache: 'no-cache', credentials: 'same-origin' })
    .then(function (resp) {
      return resp.ok ? resp.json() : null;
    })
    .then(function (json: { ok: boolean; alerts: OfficialAlert[] } | null) {
      // Show nothing rather than an old warning when the source fails
      current = json && json.ok ? json.alerts : [];
      for (var i = 0; i < listeners.length; i++) listeners[i]();
    })
    .catch(function () {});
}

export function useOfficialAlerts(cityId: string): OfficialAlert[] {
  var tick = useState<number>(0)[1];
  useEffect(function () {
    function update() {
      tick(function (n) {
        return n + 1;
      });
    }
    listeners.push(update);
    if (!started) {
      started = true;
      load();
      window.setInterval(load, POLL_MS);
    } else {
      update();
    }
    return function () {
      listeners.splice(listeners.indexOf(update), 1);
    };
  }, []);

  var now = Date.now();
  return current
    .filter(function (a) {
      return a.cityId === cityId && a.expiresMs > now;
    })
    .sort(function (a, b) {
      return LEVEL_RANK[b.level] - LEVEL_RANK[a.level];
    });
}

// One line for the highest level: "Жълт код: поледица, вятър"
export function formatOfficial(alerts: OfficialAlert[]): string {
  if (!alerts.length) return '';
  var level = alerts[0].level;
  var kinds: string[] = [];
  for (var i = 0; i < alerts.length; i++) {
    if (alerts[i].level === level && kinds.indexOf(alerts[i].kind) === -1) kinds.push(alerts[i].kind);
  }
  return LEVEL_NAMES[level] + ': ' + kinds.join(', ');
}
