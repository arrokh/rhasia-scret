package servercomposition

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/nooroctavian/rhasia-scret/apps/api/internal/httpapi"
)

type queryFailureTracer struct {
	logger httpapi.APIEventLogger
}

// Never inspect or retain SQL, arguments, connection details or request metadata.
func (queryFailureTracer) TraceQueryStart(ctx context.Context, _ *pgx.Conn, _ pgx.TraceQueryStartData) context.Context {
	return ctx
}

func (t queryFailureTracer) TraceQueryEnd(_ context.Context, _ *pgx.Conn, data pgx.TraceQueryEndData) {
	reason, ok := httpapi.QueryTransportCategory(data.Err)
	if !ok {
		return
	}
	t.logger.Log("error", "database_query_transport_failed", map[string]any{"reason": reason})
}
