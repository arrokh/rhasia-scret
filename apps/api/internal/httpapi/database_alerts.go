package httpapi

import "time"

const (
	alertWindow    = 5 * time.Minute
	alertThreshold = 3
)

type databaseAlerts struct {
	categories map[string]failureWindow
}

type failureWindow struct {
	recent     [alertThreshold]time.Time
	mutedUntil time.Time
}

// Caller holds the logger lock. Retain only timestamps for known categories.
// State is instance-local and never includes request identifiers or payloads.
func (alerts *databaseAlerts) record(reason string, now time.Time) bool {
	if !isDatabaseCategory(reason) {
		return false
	}
	if alerts.categories == nil {
		alerts.categories = make(map[string]failureWindow)
	}
	window := alerts.categories[reason]
	if now.Before(window.mutedUntil) {
		return false
	}
	copy(window.recent[:], window.recent[1:])
	window.recent[alertThreshold-1] = now
	fire := !window.recent[0].IsZero() && now.Sub(window.recent[0]) <= alertWindow
	if fire {
		window = failureWindow{mutedUntil: now.Add(alertWindow)}
	}
	alerts.categories[reason] = window
	return fire
}

func isDatabaseCategory(reason string) bool {
	for _, label := range databaseTransport {
		if reason == label {
			return true
		}
	}
	for _, label := range databaseCategories {
		if reason == label {
			return true
		}
	}
	return false
}
