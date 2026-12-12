import { formatOfficial, useOfficialAlerts } from '../utils/official';
import { formatHourlyLabel } from '../utils/time';
import type { CityConfig, CityWeather, TempUnit } from '../types';
import type { CityClockInfo } from '../utils/time';
import { formatHourOffset } from '../utils/time';
import {
  describeAQI,
  describeWMO,
  formatTemp,
  formatWind,
} from '../utils/weather';
import { WeatherIcon } from './WeatherIcon';
import { getHazards } from '../utils/local';

interface CityCardProps {
  city: CityConfig;
  weather: CityWeather | undefined;
  clock: CityClockInfo;
  homeDaySerial: number;
  homeOffsetSeconds: number;
  units: TempUnit;
  isHome: boolean;
  isSelected: boolean;
  compact: boolean;
  onSelect: (cityId: string) => void;
}

var REGION_ABBR_MAP: { [key: string]: string } = {
  china: 'CN',
  japan: 'JP',
  taiwan: 'TW',
  korea: 'KR',
  'south korea': 'KR',
  singapore: 'SG',
  'hong kong': 'HK',
  'united kingdom': 'UK',
  'united states': 'US',
  usa: 'US',
  canada: 'CA',
  australia: 'AU',
  france: 'FR',
  germany: 'DE',
  italy: 'IT',
  spain: 'ES',
  switzerland: 'CH',
  netherlands: 'NL',
  sweden: 'SE',
  india: 'IN',
  california: 'CA',
  'new york': 'NY',
  washington: 'WA',
  texas: 'TX',
};

function formatRegionAbbr(region: string): string {
  var trimmed = region ? region.trim() : '';
  if (!trimmed) return '';
  if (trimmed.length <= 3) {
    return trimmed.toUpperCase();
  }
  var mapped = REGION_ABBR_MAP[trimmed.toLowerCase()];
  return mapped || trimmed;
}

export function CityCard(props: CityCardProps) {
  var city = props.city;
  var weather = props.weather;
  var clock = props.clock;
  var units = props.units;

  var desc = weather ? describeWMO(weather.weatherCode) : null;
  var regionAbbr = formatRegionAbbr(city.region);
  var dayDiff = clock.daySerial - props.homeDaySerial;
  var dayBadge =
    dayDiff > 0 ? '+' + String(dayDiff) + 'д' : dayDiff < 0 ? String(dayDiff) + 'д' : '';

  var offsetLabel = props.isHome
    ? 'ДОМ'
    : weather
      ? formatHourOffset(weather.utcOffsetSeconds, props.homeOffsetSeconds)
      : '';

  var aqiVal = weather && typeof weather.usAqi === 'number' ? weather.usAqi : null;
  var aqiDesc = aqiVal !== null ? describeAQI(aqiVal) : null;

  var hazards = getHazards(weather);
  var official = useOfficialAlerts(city.id);
  // Cities in Bulgaria share the home clock, so the space goes to warnings or hours
  var isLocal = city.timezone === 'Europe/Sofia';
  var nextHours = weather && weather.hourly ? weather.hourly.slice(0, 6) : [];

  var cardClass = 'city-card';
  if (props.isSelected) {
    cardClass += ' city-card-selected';
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      props.onSelect(city.id);
    }
  }

  return (
    <div
      role="button"
      tabIndex={0}
      class={cardClass}
      onClick={function () {
        props.onSelect(city.id);
      }}
      onKeyDown={handleKeyDown}
      aria-pressed={props.isSelected}
    >
      <div class="city-card-header">
        <div class="city-card-title-group">
          <div class="city-card-name-row">
            {props.isSelected ? <span class="city-active-dot" /> : null}
            <span class="city-card-name">{city.name}</span>
            {regionAbbr ? (
              <span class="city-card-region-abbr">{regionAbbr}</span>
            ) : null}
          </div>
        </div>
        <div class="city-card-badges">
          {!isLocal && hazards.length ? (
            <span class="badge badge-alert">
              {hazards[0].short}
              {hazards.length > 1 ? ' +' + (hazards.length - 1) : ''}
            </span>
          ) : null}
          {dayBadge ? <span class="badge badge-day">{dayBadge}</span> : null}
          {offsetLabel && !(isLocal && !props.isHome) ? (
            <span class={props.isHome ? 'badge badge-home' : 'badge'}>
              {offsetLabel}
            </span>
          ) : null}
        </div>
      </div>

      <div class="city-card-body">
        {isLocal ? (
          <div class="city-card-local">
            {hazards.length || official.length ? (
              <div class="city-alerts">
                {official.map(function (alert) {
                  return (
                    <span key={alert.level + alert.kind} class={'badge official-' + alert.level}>
                      {formatOfficial([alert])}
                    </span>
                  );
                })}
                {hazards.map(function (hazard) {
                  return <span key={hazard.short} class="badge badge-alert">{hazard.short}</span>;
                })}
              </div>
            ) : (
              <div class="city-hours">
                {nextHours.map(function (hour) {
                  return (
                    <div key={hour.time} class="city-hour">
                      <span class="city-hour-label">{formatHourlyLabel(hour.time, '24h')}</span>
                      <WeatherIcon kind={describeWMO(hour.weatherCode).kind} isDay={hour.isDay} size={18} />
                      <span class="city-hour-temp">{formatTemp(hour.tempC, units)}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
        <div class="city-card-time-block">
          <div class="city-card-clock">
            <span class="city-clock-digits">
              {clock.hoursDisplay}:{clock.minutesDisplay}
            </span>
            {clock.ampm ? <span class="city-clock-ampm">{clock.ampm}</span> : null}
          </div>
          <div class="city-card-date">{clock.shortDate}</div>
        </div>
        )}

        <div class="city-card-weather">
          {weather && desc ? (
            <div class="city-weather-inner">
              <div class="city-weather-top">
                <WeatherIcon
                  kind={desc.kind}
                  isDay={weather.isDay}
                  size={props.compact ? 22 : 28}
                />
                <span class="city-card-temp">{formatTemp(weather.tempC, units)}</span>
              </div>
              <div class="city-card-hl">
                Макс {formatTemp(weather.highC, units)} · Мин {formatTemp(weather.lowC, units)}
              </div>
            </div>
          ) : (
            <div class="city-card-hl">—</div>
          )}
        </div>
      </div>

      {weather ? (
        <div class="city-card-footer">
          <div class="city-stat">
            <span class="city-stat-label">Усещ.</span>
            <span class="city-stat-value">{formatTemp(weather.feelsLikeC, units)}</span>
          </div>
          <div class="city-stat">
            <span class="city-stat-label">Вятър</span>
            <span class="city-stat-value">{formatWind(weather.windKmh, units)}</span>
          </div>
          <div class="city-stat">
            <span class="city-stat-label">Влажн.</span>
            <span class="city-stat-value">{weather.humidity}%</span>
          </div>
          <div class="city-stat">
            <span class="city-stat-label">AQI</span>
            <span class="city-stat-value city-stat-aqi">
              {aqiVal !== null && aqiDesc ? (
                <span>
                  <span
                    class="city-aqi-dot"
                    style={{ backgroundColor: aqiDesc.color }}
                  />
                  {aqiVal}
                </span>
              ) : (
                '—'
              )}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
