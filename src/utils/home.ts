import type { CityConfig } from '../types';

// Each device can have its own main city: open the page once with ?city=<id>.
// The choice is remembered on the device, for icons that open without it.
const STORAGE_KEY = 'glance_home_city';

function requestedCity(): string {
  try {
    var match = (window.location.search || '').match(/[?&]city=([a-z0-9_-]+)/i);
    return match ? match[1].toLowerCase() : '';
  } catch (e) {
    return '';
  }
}

export function orderByHomeCity(cities: CityConfig[]): CityConfig[] {
  var wanted = requestedCity();
  var fromAddress = Boolean(wanted);
  if (!wanted) {
    try {
      wanted = window.localStorage.getItem(STORAGE_KEY) || '';
    } catch (e) {
      wanted = '';
    }
  }

  for (var i = 0; i < cities.length; i++) {
    if (cities[i].id !== wanted) continue;
    if (fromAddress) {
      try {
        window.localStorage.setItem(STORAGE_KEY, wanted);
      } catch (e) {
        // Storage can be unavailable; the address still works.
      }
    }
    return [cities[i]].concat(cities.slice(0, i), cities.slice(i + 1));
  }
  return cities;
}
