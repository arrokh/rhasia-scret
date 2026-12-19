package servercomposition

import (
	"maps"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/nooroctavian/rhasia-scret/apps/api/internal/httpapi"
)

type poolEventLogger struct {
	httpapi.APIEventLogger
	pool *pgxpool.Pool
}

// Counts describe this API instance, not the upstream pooler or database.
func (logger poolEventLogger) Log(level, event string, fields map[string]any) {
	if level != "error" {
		logger.APIEventLogger.Log(level, event, fields)
		return
	}
	stats := logger.pool.Stat()
	enriched := make(map[string]any, len(fields)+4)
	maps.Copy(enriched, fields)
	enriched["poolMaxConns"] = stats.MaxConns()
	enriched["poolAcquiredConns"] = stats.AcquiredConns()
	enriched["poolIdleConns"] = stats.IdleConns()
	enriched["poolConstructingConns"] = stats.ConstructingConns()
	logger.APIEventLogger.Log(level, event, enriched)
}
