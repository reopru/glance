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
      return 'Следващ празник: ' + String(date.getUTCDate()) + ' ' + MONTHS_LONG[date.getUTCMonth()];
    }
  }
  return '';
}

// Main name days, from imenidni.bg and imenata.com. Keys are MM-DD.
var NAME_DAYS: { [key: string]: string } = {
  '01-01': 'Васил, Василка, Веселин, Василен, Василена, Василия',
  '01-02': 'Силва, Силвана, Горан, Огнян, Огняна, Пламен',
  '01-04': 'Тихомир, Тихомира, Тихомирка, Клео, Клеопатра',
  '01-05': 'Кръстьо, Кръстана, Кръстена, Кръстенка',
  '01-06': 'Йордан, Йорданка, Богдан, Богдана, Боголюб, Банчо',
  '01-07': 'Иван, Иванка, Йоан, Ваньо, Ваня, Еньо',
  '01-11': 'Теодоси, Теодора, Теодор, Теодосий, Богдан',
  '01-12': 'Таня, Татяна, Татияна, Таньо, Траяна',
  '01-14': 'Нина, Нино, Адам, Калчо, Адамина',
  '01-15': 'Гавраил, Гаврил',
  '01-16': 'Ромил',
  '01-17': 'Антон, Антоанета, Андон, Антоан, Антонина, Антоанела',
  '01-18': 'Атанас, Атанаска, Атанасия, Наска, Наско',
  '01-19': 'Макари, Макарина',
  '01-20': 'Евтим, Евтимия, Ефтим, Евтима, Евтимий, Евта',
  '01-21': 'Максим, Валери, Валерия, Максимилиян, Агнеса, Валерий',
  '01-22': 'Тимотей, Тимон',
  '01-24': 'Ксения, Аксиния, Оксана',
  '01-25': 'Григор, Горан, Горица, Горяна, Гриша, Гаро',
  '01-26': 'Живко, Живка, Жива, Зоя, Жишо',
  '02-01': 'Трифон, Лозан, Лозана, Трифонка, Лоза, Секул',
  '02-02': 'Радост, Радостин, Сретен, Драго, Драгомира, Сретка',
  '02-03': 'Симеон, Симо, Симеона, Сима, Симеонка',
  '02-04': 'Жеко, Желка',
  '02-05': 'Агата, Добри, Добрил, Добрин, Добринка, Агатия',
  '02-06': 'Фотий, Фотка, Фоти, Искра, Искрен',
  '02-08': 'Захари, Захарина, Захарий, Захарин',
  '02-09': 'Никифор',
  '02-10': 'Харалампи, Харалампий, Харалам',
  '02-11': 'Влас, Власи, Власена, Власенка',
  '02-12': 'Антон, Антония, Мелетий, Мелетина',
  '02-13': 'Евлоги, Зоя, Евлогий, Евлогия',
  '02-14': 'Валентин, Валентина, Вальо, Валя',
  '02-21': 'Евстати, Евстатия, Евстатий, Евстрати',
  '03-01': 'Евдокия, Марта, Мартин, Евдоксия, Евдокси',
  '03-04': 'Герасим, Герас, Герчо',
  '03-06': 'Красимир, Красимира, Красен, Краса, Красима',
  '03-09': 'Младен, Младена, Вивиан, Вивиана',
  '03-10': 'Галина, Галя, Гален, Галимир, Галентин',
  '03-17': 'Алекс, Алекси, Алеко, Алекса, Алексей, Алексий',
  '03-19': 'Дара, Дарина, Найден, Дарен, Дарена, Дария',
  '03-20': 'Светла, Светлана, Светлан, Светлена',
  '03-22': 'Росен, Росица, Росина, Росена',
  '03-23': 'Лидия, Лида',
  '03-24': 'Захари, Захарина, Захарий, Захарин, Зарко',
  '03-25': 'Благовест, Благовеста, Блага, Благо, Благой',
  '03-26': 'Гаврил, Габриела, Габриел, Гавраил',
  '03-28': 'Боян, Бояна, Албена, Баян, Бойко, Бойка',
  '04-06': 'Страхил',
  '04-14': 'Мартин, Мартина',
  '04-18': 'Виктор, Виктория',
  '04-23': 'Александра, Александър, Александрина, Александрия',
  '04-25': 'Марко',
  '04-28': 'Витан, Виталий, Виталия, Витали',
  '05-01': 'Тамара, Ермен, Ермелина, Ермена',
  '05-02': 'Борис, Борислав, Борислава, Бориса, Богорис, Боряна',
  '05-05': 'Ирина, Ирен, Мира, Ириней, Иринка',
  '05-06': 'Георги, Гергана, Гергина, Герган, Герго, Ганка',
  '05-11': 'Кирил, Методи, Кира, Киро, Кирилка, Кирчо',
  '05-12': 'Герасим, Герман, Герда, Герана, Гераско',
  '05-21': 'Константин, Елена, Елеонора, Костадин, Константина, Еленка',
  '05-30': 'Емил, Емилия, Емилиан, Емилиана',
  '06-07': 'Валери, Валерия, Валерий',
  '06-11': 'Вартоломей',
  '06-15': 'Видин, Вида, Виденка, Августин',
  '06-21': 'Юлиян, Юлий',
  '06-24': 'Еньо, Биляна, Денислав, Дениза, Денис, Деница',
  '06-29': 'Петър, Петранка, Павел, Камен, Кремена, Павлин',
  '06-30': 'Павел, Апостол, Павла, Павлета',
  '07-01': 'Дамян, Дамяна, Дамянка, Даме, Кузман',
  '07-05': 'Атанас, Атанаска, Атанасия, Наса',
  '07-07': 'Неделчо, Недялка, Делчо, Недялко, Неделин, Дельо',
  '07-08': 'Прокопи, Теофил',
  '07-11': 'Олга, Олег',
  '07-15': 'Владимир, Влада, Владимира, Владена, Господин',
  '07-16': 'Юлия, Юлиян, Юлиана, Юлита',
  '07-17': 'Марин, Марина, Маринела, Маринчо, Маринка',
  '07-18': 'Емил, Емилия, Емилиан, Емилиана',
  '07-20': 'Илия, Илиян, Илияна, Илиана, Илко, Илка',
  '07-22': 'Магдалена, Мадлен, Магда, Миглена, Лена',
  '07-24': 'Христина, Христа, Христиан, Христиана, Хриса',
  '07-25': 'Анна, Ана, Анелия, Анета, Анка, Яна',
  '07-26': 'Параскева, Параскев, Параско',
  '07-27': 'Панталей, Панко, Панталеймон, Панка',
  '07-29': 'Калин, Калина, Горан, Горица',
  '07-31': 'Евдоким, Евдокия, Евдоксия, Евдокси, Дочо',
  '08-01': 'Здравко, Здравка, Здравина, Макавей',
  '08-06': 'Светла, Светлана, Светлан, Светлена',
  '08-07': 'Валери, Валя, Валерий, Валерия',
  '08-13': 'Максим, Максимилиан',
  '08-15': 'Мария, Мариана, Мара, Мариела, Марио, Мариета',
  '08-18': 'Иван, Иванка, Ивана',
  '08-20': 'Самуил',
  '08-26': 'Адриан, Адриана, Наталия, Адрияна, Адриян',
  '08-29': 'Анастас, Анастасия, Анастасий, Анастаси',
  '08-30': 'Александър, Александра, Александрина, Алеко, Алек',
  '08-31': 'Гена, Генади, Гено, Генадий, Генадина',
  '09-01': 'Симеон, Симона, Сима, Симо',
  '09-05': 'Захари, Елисавета, Захарий, Ели, Бетина, Елза',
  '09-08': 'Богдан, Богомил, Богдана, Бого',
  '09-11': 'Теодора, Дора, Дориан, Дориана, Дориета',
  '09-14': 'Кръстьо, Кристина, Кръстана, Кръстена, Кръстина',
  '09-16': 'Людмил, Людмила',
  '09-17': 'София, Вяра, Надежда, Любов',
  '09-22': 'Гълъбин, Гълъбина, Гълъб',
  '09-24': 'Владислав, Влада, Владан, Владена',
  '09-25': 'Сергей, Ефросина, Серги, Сергий, Ефросиния',
  '09-26': 'Йоан, Йоана, Йоанна',
  '09-30': 'Григор, Гриша, Григорий',
  '10-01': 'Анани, Анания',
  '10-03': 'Денис, Денислава, Денислав',
  '10-06': 'Тома, Томислав, Томислава',
  '10-07': 'Сергей, Сергий',
  '10-09': 'Аврам, Авраам',
  '10-12': 'Мартин, Мартина',
  '10-14': 'Петко, Петка, Петкана, Петкан, Пенка, Пенко',
  '10-18': 'Злата, Златко, Лука, Златина, Златан, Златка',
  '10-19': 'Иван, Ваня, Ваньо, Вана, Ванина',
  '10-23': 'Яков',
  '10-26': 'Димитър, Димитрина, Димо, Дима, Диман, Митко',
  '10-27': 'Нестор',
  '10-28': 'Параскева, Лъчезар, Парашкев, Параско, Лъчезара',
  '10-30': 'Зоран, Зорица, Зорница, Зора, Зорка, Зорина',
  '11-01': 'Дамян, Дамяна, Даме, Дамянка, Аргир',
  '11-08': 'Михаил, Ангел, Ангелина, Гавраил, Архангел, Ангелинка',
  '11-11': 'Мина, Виктор, Виктория, Минка, Минко, Минчо',
  '11-13': 'Евлоги, Евлогий, Евлогия',
  '11-14': 'Филип, Филипа, Филимон, Филка',
  '11-16': 'Матей, Мата, Матея, Матко',
  '11-21': 'Вълко, Вълка, Въла, Вълкадин',
  '11-23': 'Александър, Александра, Алеко, Сашо, Сашка',
  '11-24': 'Екатерина, Катя, Катерина, Катрин, Ката',
  '11-25': 'Климент, Климентина, Клементина',
  '11-26': 'Стилиян, Стилияна, Стилян, Стиляна, Стелян',
  '11-30': 'Андрей, Андреана, Андрея, Андриана, Андриян',
  '12-04': 'Варвара, Барбара, Варвардан, Варадин',
  '12-05': 'Сава, Десислава, Владислав, Венцислав, Венцислава, Слава',
  '12-06': 'Никола, Николай, Николина, Нико, Николинка, Никол',
  '12-09': 'Анна, Ана, Яна, Анета, Анелия, Анка',
  '12-12': 'Спиридон, Спиро, Дара, Дарен, Дарена, Дариан',
  '12-14': 'Снежана, Белослава, Снежа, Снежка, Бела',
  '12-15': 'Елевтер, Свобода, Елевтерия, Елефтерия',
  '12-17': 'Даниел, Даниела, Данаил, Дана, Дани, Анани',
  '12-18': 'Модест, Модра, Модро',
  '12-20': 'Игнат, Искра, Пламен, Искрен, Огнян, Огняна',
  '12-22': 'Анастасия, Анастас, Ася, Сия, Сийка',
  '12-24': 'Евгения, Евгени, Бисер, Бисера, Бисерка, Бистра',
  '12-25': 'Христо, Христина, Божидар, Емил, Радослав, Младен',
  '12-26': 'Йосиф, Давид, Дачо, Дацо, Давина',
  '12-27': 'Стефан, Стефания, Стефка, Стефана, Венчо, Запрян',
};

// Days that move with Easter: offset from Easter Sunday
var MOVABLE_NAME_DAYS: { [offset: number]: string } = {
  '-43': 'Тодор, Теодора',
  '-8': 'Лазар, Лазарка',
  '-7': 'Цветан, Цветана, Цветелина, Виолета, Божура, Аглика',
  '0': 'Велико, Велислава, Велик, Велика, Велин',
  '5': 'Жива, Живко',
  '7': 'Тома, Томислав',
  '39': 'Спас, Спасимир',
  '63': 'Асен, Аспарух',
};

export function formatNameDay(todaySerial: number): string {
  var date = new Date(todaySerial * DAY_MS);
  var month = date.getUTCMonth() + 1;
  var day = date.getUTCDate();
  var key = (month < 10 ? '0' : '') + month + '-' + (day < 10 ? '0' : '') + day;
  // At most six names; a day that moves with Easter goes first
  var fixed = NAME_DAYS[key] ? NAME_DAYS[key].split(', ') : [];
  var movable = MOVABLE_NAME_DAYS[todaySerial - easterSerial(date.getUTCFullYear())];
  var names = movable ? movable.split(', ').slice(0, fixed.length ? 4 : 6) : [];
  for (var i = 0; i < fixed.length && names.length < 6; i++) {
    if (names.indexOf(fixed[i]) === -1) names.push(fixed[i]);
  }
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
