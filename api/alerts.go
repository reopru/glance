package handler

import (
	"encoding/json"
	"encoding/xml"
	"fmt"
	"io"
	"log"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"glance/auth"
)

// /api/alerts returns the official NIMH warnings published through MeteoAlarm
// for the configured Bulgarian cities.

const alertsFeedURL = "https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-bulgaria"

// MeteoAlarm asks redistributors to lag by no more than ten minutes
const (
	alertsCacheTTL = 5 * time.Minute
	alertsMaxAge   = 10 * time.Minute
)

// City id from the config -> exact MeteoAlarm area names, lower case with spaces.
// Sofia city and Sofia region (the province around it) are separate areas.
var alertAreas = map[string][]string{
	"sofia":        {"sofia city", "sofia grad", "grad sofia", "sofia", "софия град"},
	"stara-zagora": {"stara zagora", "стара загора"},
	"silistra":     {"silistra", "силистра"},
}

type OfficialAlert struct {
	CityID    string `json:"cityId"`
	Area      string `json:"area"`
	Level     string `json:"level"` // yellow, orange or red
	Kind      string `json:"kind"`
	OnsetMs   int64  `json:"onsetMs"`
	ExpiresMs int64  `json:"expiresMs"`
}

type AlertsResponse struct {
	OK      bool            `json:"ok"`
	Entries int             `json:"entries"` // entries in the feed, to check the parser
	Error   string          `json:"error,omitempty"`
	Areas   []string        `json:"areas,omitempty"` // area names in the feed
	Alerts  []OfficialAlert `json:"alerts"`
}

type alertFeed struct {
	Entries []alertEntry `xml:"entry"`
}

type alertEntry struct {
	Title       string `xml:"title"`
	AreaDesc    string `xml:"areaDesc"`
	Event       string `xml:"event"`
	Severity    string `xml:"severity"`
	Status      string `xml:"status"`
	MessageType string `xml:"message_type"`
	Effective   string `xml:"effective"`
	Onset       string `xml:"onset"`
	Expires     string `xml:"expires"`
}

var (
	alertsMu      sync.Mutex
	alertsEntries []alertEntry
	alertsFetched time.Time
)

var alertKinds = []struct {
	kind  string
	words []string
}{
	{"поледица", []string{"ice", "icy", "freez", "полед", "лед", "заледяв"}},
	{"гръмотевични бури", []string{"thunder", "гръм"}},
	{"сняг", []string{"snow", "сняг", "снег"}},
	{"вятър", []string{"wind", "вятър", "ветр"}},
	{"наводнения", []string{"flood", "наводн"}},
	{"дъжд", []string{"rain", "дъжд", "валеж"}},
	{"мъгла", []string{"fog", "мъгл"}},
	{"горски пожари", []string{"fire", "пожар"}},
	{"жега", []string{"high-temp", "high temp", "heat", "жег", "високи темп"}},
	{"студ", []string{"low-temp", "low temp", "cold", "студ", "ниски темп"}},
	{"лавини", []string{"avalanche", "лавин"}},
}

func alertKind(text string) string {
	lower := strings.ToLower(text)
	// Words are matched at the start, so "ice" does not match inside "office"
	words := strings.FieldsFunc(lower, func(r rune) bool { return r == ' ' || r == '/' || r == ',' })
	for _, k := range alertKinds {
		for _, w := range k.words {
			if strings.Contains(w, " ") && strings.Contains(lower, w) {
				return k.kind
			}
			for _, word := range words {
				if strings.HasPrefix(word, w) {
					return k.kind
				}
			}
		}
	}
	return "опасно време"
}

func alertLevel(severity string) string {
	switch strings.ToLower(strings.TrimSpace(severity)) {
	case "moderate":
		return "yellow"
	case "severe":
		return "orange"
	case "extreme":
		return "red"
	}
	return ""
}

func alertTimeMs(value string) int64 {
	t, err := time.Parse(time.RFC3339, strings.TrimSpace(value))
	if err != nil {
		return 0
	}
	return t.UnixMilli()
}

func parseAlertFeed(body []byte) ([]alertEntry, error) {
	var feed alertFeed
	if err := xml.Unmarshal(body, &feed); err != nil {
		return nil, err
	}
	return feed.Entries, nil
}

// selectAlerts keeps active warnings, and those starting within 24 hours
func selectAlerts(entries []alertEntry, now time.Time) []OfficialAlert {
	out := []OfficialAlert{}
	seen := map[string]bool{}
	nowMs := now.UnixMilli()
	for _, e := range entries {
		level := alertLevel(e.Severity)
		if level == "" || strings.EqualFold(e.MessageType, "Cancel") {
			continue
		}
		if e.Status != "" && !strings.EqualFold(e.Status, "Actual") {
			continue
		}
		expires := alertTimeMs(e.Expires)
		if expires <= nowMs {
			continue
		}
		onset := alertTimeMs(e.Onset)
		if onset == 0 {
			onset = alertTimeMs(e.Effective)
		}
		if onset > nowMs+24*3600*1000 {
			continue
		}
		area := strings.ToLower(strings.ReplaceAll(strings.TrimSpace(e.AreaDesc), "-", " "))
		for cityID, names := range alertAreas {
			if !slices.Contains(names, area) {
				continue
			}
			kind := alertKind(e.Event + " " + e.Title)
			key := cityID + level + kind
			if seen[key] {
				continue
			}
			seen[key] = true
			out = append(out, OfficialAlert{
				CityID: cityID, Area: e.AreaDesc, Level: level, Kind: kind,
				OnsetMs: onset, ExpiresMs: expires,
			})
		}
	}
	return out
}

func fetchAlertEntries() ([]alertEntry, error) {
	alertsMu.Lock()
	defer alertsMu.Unlock()
	if time.Since(alertsFetched) < alertsCacheTTL {
		return alertsEntries, nil
	}

	entries, err := func() ([]alertEntry, error) {
		req, err := http.NewRequest(http.MethodGet, alertsFeedURL, nil)
		if err != nil {
			return nil, err
		}
		// No Accept header: the service is reported to reject specific XML types
		req.Header.Set("User-Agent", "glance-dashboard/1.0 (personal wall dashboard)")
		client := &http.Client{Timeout: 8 * time.Second}
		res, err := client.Do(req)
		if err != nil {
			return nil, err
		}
		defer res.Body.Close()
		if res.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("HTTP %d", res.StatusCode)
		}
		body, err := io.ReadAll(io.LimitReader(res.Body, 4<<20))
		if err != nil {
			return nil, err
		}
		return parseAlertFeed(body)
	}()
	if err != nil {
		if time.Since(alertsFetched) < alertsMaxAge {
			return alertsEntries, nil
		}
		return nil, err
	}

	alertsEntries, alertsFetched = entries, time.Now()
	return entries, nil
}

// AlertsHandler serves GET /api/alerts on Vercel (and locally via cmd/devserver).
func AlertsHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		auth.WriteJSONError(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	if !auth.RequireAuth(w, r) {
		return
	}

	resp := AlertsResponse{Alerts: []OfficialAlert{}}
	entries, err := fetchAlertEntries()
	if err != nil {
		log.Printf("[alerts] feed failed: %v", err)
		resp.Error = err.Error()
	} else {
		resp.OK = true
		resp.Entries = len(entries)
		for _, e := range entries {
			if !slices.Contains(resp.Areas, e.AreaDesc) {
				resp.Areas = append(resp.Areas, e.AreaDesc)
			}
		}
		resp.Alerts = selectAlerts(entries, time.Now())
	}

	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "private, no-store")
	_ = json.NewEncoder(w).Encode(resp)
}
