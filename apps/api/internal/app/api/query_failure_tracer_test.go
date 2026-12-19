package servercomposition

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"syscall"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/nooroctavian/rhasia-scret/apps/api/internal/httpapi"
)

func TestQueryTransportAlertsExcludeSensitiveDetailsAndDuplicateSQLFailures(t *testing.T) {
	var output strings.Builder
	logger := &httpapi.JSONEventLogger{Error: &output}
	tracer := queryFailureTracer{logger: logger}
	ctx := tracer.TraceQueryStart(context.Background(), nil, pgx.TraceQueryStartData{SQL: "synthetic statement", Args: []any{"synthetic argument"}})
	for _, err := range []error{nil, context.Canceled, errors.New("synthetic detail"), &pgconn.PgError{Code: "42P05"}} {
		tracer.TraceQueryEnd(ctx, nil, pgx.TraceQueryEndData{Err: err})
	}
	if output.Len() != 0 {
		t.Fatal("traced non-transport failure")
	}
	for i := 0; i < 3; i++ {
		logger.Log("error", "api_request", map[string]any{"reason": "timeout"})
		tracer.TraceQueryEnd(ctx, nil, pgx.TraceQueryEndData{Err: fmt.Errorf("synthetic: %w", context.DeadlineExceeded)})
	}
	tracer.TraceQueryEnd(ctx, nil, pgx.TraceQueryEndData{Err: syscall.ECONNRESET})
	tracer.TraceQueryEnd(ctx, nil, pgx.TraceQueryEndData{Err: io.ErrUnexpectedEOF})
	logs := output.String()
	if strings.Contains(logs, "synthetic") || strings.Count(logs, "database_error_alert") != 1 || strings.Count(logs, "database_timeout") != 4 || strings.Count(logs, "database_connection_reset") != 1 || strings.Count(logs, "database_connection_failure") != 1 {
		t.Fatal("expected one sanitized timeout alert and one database reset")
	}
}
