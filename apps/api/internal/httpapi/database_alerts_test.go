package httpapi

import (
	"bytes"
	"encoding/json"
	"testing"
	"time"
)

func TestJSONEventsReserveSeverityAndAlertOncePerBurst(t *testing.T) {
	var out bytes.Buffer
	logger := JSONEventLogger{Info: &out, Warn: &out, Error: &out}
	for _, level := range []string{"info", "warn", "error"} {
		logger.Log(level, "api_request", map[string]any{"level": "override", "event": "override"})
		var record map[string]any
		if json.Unmarshal(out.Bytes(), &record) != nil || record["level"] != level || record["event"] != "api_request" {
			t.Fatal("incorrect event metadata")
		}
		out.Reset()
	}
	fields := map[string]any{"reason": "database_capacity", "requestId": "synthetic"}
	for i := 0; i < 4; i++ {
		logger.Log("error", "api_request", fields)
		logger.Log("error", "api_internal_error", fields)
	}
	lines := bytes.Split(bytes.TrimSpace(out.Bytes()), []byte("\n"))
	if len(lines) != 9 {
		t.Fatalf("got %d records; expected one alert", len(lines))
	}
	var alert map[string]any
	if json.Unmarshal(lines[5], &alert) != nil || len(alert) != 5 || alert["level"] != "error" || alert["event"] != "database_error_alert" || alert["reason"] != "database_capacity" || alert["threshold"] != float64(3) || alert["windowSeconds"] != float64(300) {
		t.Fatal("unexpected alert timing or unbounded metadata")
	}
}

func TestAlertWindowsAreBoundedAndIndependent(t *testing.T) {
	var alerts databaseAlerts
	start := time.Unix(100, 0)
	for i := 0; i < 4; i++ {
		if alerts.record("database_synthetic_untrusted", start) {
			t.Fatal("unknown reason triggered alert")
		}
	}
	if len(alerts.categories) != 0 {
		t.Fatal("retained unknown category")
	}
	for _, reason := range []string{"database_error", "database_capacity"} {
		for _, min := range []int{0, 4, 6, 7, 8, 12, 13, 14} {
			fired := alerts.record(reason, start.Add(time.Duration(min)*time.Minute))
			if fired != (min == 7 || min == 14) {
				t.Fatalf("wrong alert state at minute %d", min)
			}
		}
	}
}
