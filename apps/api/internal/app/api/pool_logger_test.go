package servercomposition

import (
	"bytes"
	"context"
	"encoding/json"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/nooroctavian/rhasia-scret/apps/api/internal/httpapi"
	"testing"
)

func TestPoolLoggerOnlyAddsBoundedCountsOnError(t *testing.T) {
	pool, err := pgxpool.New(context.Background(), "postgresql://127.0.0.1:5432/synthetic?pool_max_conns=5&pool_min_conns=0")
	if err != nil {
		t.Fatal("create lazy synthetic pool")
	}
	defer pool.Close()
	var output bytes.Buffer
	logger := poolEventLogger{APIEventLogger: &httpapi.JSONEventLogger{Info: &output, Error: &output}, pool: pool}
	fields := map[string]any{"reason": "database_error"}
	logger.Log("error", "api_internal_error", fields)
	var record map[string]any
	if json.Unmarshal(output.Bytes(), &record) != nil || len(record) != 7 || record["level"] != "error" || record["poolMaxConns"] != float64(5) || record["poolAcquiredConns"] != float64(0) || record["poolConstructingConns"] != float64(0) || record["poolIdleConns"] != float64(0) || record["reason"] != "database_error" {
		t.Fatal("unexpected error log fields")
	}
	output.Reset()
	logger.Log("info", "api_request", fields)
	if len(fields) != 1 || bytes.Contains(output.Bytes(), []byte("pool")) {
		t.Fatal("pool metadata leaked onto unrelated event")
	}
}
