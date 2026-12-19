package httpapi

import (
	"context"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5/pgconn"
	"net"
	"syscall"
	"testing"
)

func TestErrorCategoryRedactsWrappedFailures(t *testing.T) {
	for _, tc := range []struct {
		cause error
		want  string
	}{
		{errors.New("synthetic private detail"), "dependency_error"},
		{context.Canceled, "canceled"},
		{context.DeadlineExceeded, "timeout"},
		{&net.DNSError{Name: "private.example.invalid"}, "dns_error"},
		{syscall.ECONNREFUSED, "connection_refused"},
		{syscall.ECONNRESET, "connection_reset"},
		{&pgconn.PgError{Code: "53300"}, "database_capacity"},
		{&pgconn.PgError{Code: "28P01"}, "database_authentication"},
		{&pgconn.PgError{Code: "42P01"}, "database_schema"},
		{&pgconn.PgError{Code: "57P01"}, "database_unavailable"},
		{&pgconn.PgError{Code: "synthetic", Detail: "synthetic private detail"}, "database_error"},
	} {
		err := fmt.Errorf("synthetic private detail: %w", tc.cause)
		safe := RedactError("startup failed", err)
		if safe.Error() != "startup failed" || ErrorCategory(err) != tc.want || ErrorCategory(safe) != tc.want {
			t.Errorf("unexpected redaction for %s", tc.want)
		}
	}
}
