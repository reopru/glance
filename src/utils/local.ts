// Bulgarian extras for the Weather screen: ice and wind warnings,
// next non-working day, and the main name days.
import type { CityWeather, TempUnit } from '../types';
import { describeWMO, formatTemp } from './weather';
import { MONTHS_LONG, formatHourlyLabel } from './time';

var DAY_MS = 86400000;

// Thresholds. These are indicators from the forecast, not official warnings.
var LOOK_AHEAD_HOURS = 12;
var STRONG_GUST_KMH = 60;
var HEAT_C = 35;
var COLD_C = -10;
var HEAVY_RAIN_MM = 20;
var BAD_AIR_AQI = 101;
var HIGH_UV = 6;
// High pollen load in grains/m3: trees 90, grass 20, weeds 50
var HIGH_POLLEN: { [kind: string]: number } = {
  alder: 90, birch: 90, olive: 90, grass: 20, mugwort: 50, ragweed: 50,
};
var POLLEN_NAMES: { [kind: string]: string } = {
  alder: 'елша', birch: 'бреза', olive: 'маслина', grass: 'треви', mugwort: 'пелин', ragweed: 'амброзия',
};
// Freezing drizzle and freezing rain
var FREEZING_CODES = [56, 57, 66, 67];
// Fog, drizzle, rain, snow and showers: the road can be wet
var WET_CODES = [45, 48, 51, 53, 55, 61, 63, 65, 71, 73, 75, 77, 80, 81, 82, 85, 86];
var STORM_CODES = [95, 96, 99];
var HAIL_CODES = [96, 99];
var SNOW_CODES = [71, 73, 75, 77, 85, 86];
var FOG_CODES = [45, 48];

export interface Hazard {
  short: string; // badge on a city card
  long: string; // top of the screen and night clock
}

// All current hazards, most urgent first
export function getHazards(weather: CityWeather | undefined): Hazard[] {
  var list: Hazard[] = [];
  if (!weather) return list;
  var hours = (weather.hourly || []).slice(0, LOOK_AHEAD_HOURS);
  var today = weather.daily ? weather.daily[0] : undefined;

  function add(short: string, long: string): void {
    list.push({ short: short, long: long });
  }
  function firstHour(codes: number[]): string | null {
    if (codes.indexOf(weather!.weatherCode) !== -1) return '';
    for (var k = 0; k < hours.length; k++) {
      if (codes.indexOf(hours[k].weatherCode) !== -1) {
        return ' от ' + formatHourlyLabel(hours[k].time, '24h');
      }
    }
    return null;
  }

  var wet = (weather.precipSumMm || 0) > 0.2 || WET_CODES.indexOf(weather.weatherCode) !== -1;
  var gust = 0;
  var ice: string | null = null;
  for (var i = 0; i < hours.length; i++) {
    gust = Math.max(gust, hours[i].gustKmh || 0);
    if (WET_CODES.indexOf(hours[i].weatherCode) !== -1) wet = true;
    var freezing = FREEZING_CODES.indexOf(hours[i].weatherCode) !== -1;
    if (ice === null && (freezing || (wet && hours[i].tempC <= 0.5))) {
      ice = formatHourlyLabel(hours[i].time, '24h');
    }
  }
  if (ice !== null) add('Поледица', 'Поледица от ' + ice);

  var hail = firstHour(HAIL_CODES);
  var storm = firstHour(STORM_CODES);
  if (hail !== null) add('Градушка', 'Буря с градушка' + hail);
  else if (storm !== null) add('Буря', 'Гръмотевична буря' + storm);

  if (today && today.highC >= HEAT_C) add('Жега', 'Жега до ' + Math.round(today.highC) + '°C');
  if (today && today.lowC <= COLD_C) add('Студ', 'Силен студ до ' + Math.round(today.lowC) + '°C');
  if (gust >= STRONG_GUST_KMH) add('Вятър', 'Силни пориви до ' + Math.round(gust) + ' км/ч');
  if (today && (today.precipSumMm || 0) >= HEAVY_RAIN_MM) {
    if (SNOW_CODES.indexOf(today.weatherCode) !== -1) add('Силен сняг', 'Силен снеговалеж днес');
    else add('Силен дъжд', 'Обилни валежи днес');
  } else {
    var snow = firstHour(SNOW_CODES);
    if (snow !== null) add('Сняг', 'Сняг' + snow);
  }
  var fog = firstHour(FOG_CODES);
  if (fog !== null) add('Мъгла', 'Мъгла' + fog);
  if (typeof weather.usAqi === 'number' && weather.usAqi >= BAD_AIR_AQI) {
    add('Лош въздух', 'Мръсен въздух, AQI ' + weather.usAqi);
  }
  if (typeof weather.uvIndex === 'number' && weather.uvIndex >= HIGH_UV) {
    add('Силно UV', 'Силно UV лъчение: ' + Math.round(weather.uvIndex));
  }
  var pollen = weather.pollen || {};
  var high: string[] = [];
  for (var kind in HIGH_POLLEN) {
    if ((pollen[kind] || 0) >= HIGH_POLLEN[kind]) high.push(POLLEN_NAMES[kind]);
  }
  if (high.length) add('Полени', 'Полени: ' + high.join(', '));
  return list;
}

function serial(year: number, month: number, day: number): number {
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}

function isWeekend(daySerial: number): boolean {
  var wd = new Date(daySerial * DAY_MS).getUTCDay();
  return wd === 0 || wd === 6;
}

// Orthodox Easter Sunday, valid for 1900-2099
function easterSerial(year: number): number {
  var d = (19 * (year % 19) + 15) % 30;
  var e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7;
  var month = Math.floor((d + e + 114) / 31);
  var day = ((d + e + 114) % 31) + 1;
  return serial(year, month, day) + 13;
}

// Labour Code art. 154: a holiday (except Easter) on a weekend moves
// to the first free working day after it.
export function getHolidaySerials(year: number): { [daySerial: number]: boolean } {
  var fixed = [[1, 1], [3, 3], [5, 1], [5, 6], [5, 24], [9, 6], [9, 22], [12, 24], [12, 25], [12, 26]];
  var easter = easterSerial(year);
  var days: { [daySerial: number]: boolean } = {};
  var i: number;
  for (i = -2; i <= 1; i++) days[easter + i] = true;
  for (i = 0; i < fixed.length; i++) days[serial(year, fixed[i][0], fixed[i][1])] = true;
  for (i = 0; i < fixed.length; i++) {
    var holiday = serial(year, fixed[i][0], fixed[i][1]);
    if (!isWeekend(holiday)) continue;
    var next = holiday + 1;
    while (isWeekend(next) || days[next]) next++;
    days[next] = true;
  }
  return days;
}

export function formatNextDayOff(todaySerial: number): string {
  var year = new Date(todaySerial * DAY_MS).getUTCFullYear();
  var days = getHolidaySerials(year);
  var nextYear = getHolidaySerials(year + 1);
  if (days[todaySerial] && !isWeekend(todaySerial)) return 'Днес е почивен ден';
  for (var s = todaySerial + 1; s < todaySerial + 370; s++) {
    if ((days[s] || nextYear[s]) && !isWeekend(s)) {
      var date = new Date(s * DAY_MS);
      return 'Следващ почивен ден: ' + String(date.getUTCDate()) + ' ' + MONTHS_LONG[date.getUTCMonth()];
    }
  }
  return '';
}

// Main name days only. Keys are MM-DD.
var NAME_DAYS: { [key: string]: string } = {
  '01-01': 'Васил, Василка, Веселин',
  '01-06': 'Йордан, Йорданка, Богдан',
  '01-07': 'Иван, Иванка, Йоан',
  '01-17': 'Антон, Антоанета',
  '01-18': 'Атанас, Атанаска',
  '01-25': 'Григор',
  '02-01': 'Трифон',
  '02-03': 'Симеон',
  '03-25': 'Благовест, Благовеста',
  '03-26': 'Гаврил, Габриела',
  '05-05': 'Ирина, Мирослав',
  '05-06': 'Георги, Гергана',
  '05-11': 'Кирил, Методи',
  '05-21': 'Константин, Елена',
  '06-29': 'Петър, Павел',
  '07-15': 'Владимир',
  '07-17': 'Марина',
  '07-20': 'Илия',
  '07-25': 'Ана',
  '08-15': 'Мария',
  '08-30': 'Александър, Александра',
  '09-17': 'София, Вяра, Надежда, Любов',
  '10-14': 'Петко, Петка',
  '10-18': 'Злата',
  '10-26': 'Димитър, Димитрина',
  '11-08': 'Михаил, Ангел, Ангелина',
  '11-11': 'Мина, Виктор, Виктория',
  '11-25': 'Климент',
  '11-26': 'Стилиян',
  '11-30': 'Андрей',
  '12-04': 'Варвара',
  '12-05': 'Сава',
  '12-06': 'Никола, Николай, Николина',
  '12-09': 'Анна',
  '12-20': 'Игнат, Пламен',
  '12-22': 'Анастасия',
  '12-24': 'Евгения, Евгени',
  '12-25': 'Христо, Христина, Божидар',
  '12-27': 'Стефан, Стефка',
};

// Days that move with Easter: offset from Easter Sunday
var MOVABLE_NAME_DAYS: { [offset: number]: string } = {
  '-43': 'Тодор, Теодора',
  '-8': 'Лазар',
  '-7': 'Имена на цветя',
  '0': 'Велико, Велислава',
  '39': 'Спас',
};

export function formatNameDay(todaySerial: number): string {
  var date = new Date(todaySerial * DAY_MS);
  var month = date.getUTCMonth() + 1;
  var day = date.getUTCDate();
  var key = (month < 10 ? '0' : '') + month + '-' + (day < 10 ? '0' : '') + day;
  var names: string[] = [];
  if (NAME_DAYS[key]) names.push(NAME_DAYS[key]);
  var movable = MOVABLE_NAME_DAYS[todaySerial - easterSerial(date.getUTCFullYear())];
  if (movable) names.push(movable);
  return names.length ? 'Имен ден: ' + names.join(', ') : '';
}

export function formatTomorrow(weather: CityWeather | undefined, units: TempUnit): string | null {
  var day = weather && weather.daily ? weather.daily[1] : undefined;
  if (!day) return null;
  return (
    'Утре: ' +
    formatTemp(day.lowC, units) +
    ' / ' +
    formatTemp(day.highC, units) +
    ', ' +
    describeWMO(day.weatherCode).label.toLowerCase()
  );
}
