package httpapi

import (
	"context"
	"errors"
	"io"
	"net"
	"syscall"

	"github.com/jackc/pgx/v5/pgconn"
)

var databaseCategories = map[string]string{
	"23505": "database_unique_violation",
	"26000": "database_invalid_prepared_statement",
	"42P05": "database_duplicate_prepared_statement",
	"25P02": "database_transaction_aborted",
	"08006": "database_connection_failure",
	"53300": "database_capacity",
	"28000": "database_authentication",
	"28P01": "database_authentication",
	"42501": "database_permission",
	"42P01": "database_schema",
	"42703": "database_schema",
	"42883": "database_schema",
	"40001": "database_contention",
	"40P01": "database_contention",
	"57014": "database_query_canceled",
	"08000": "database_unavailable",
	"08001": "database_unavailable",
	"08003": "database_unavailable",
	"08004": "database_unavailable",
	"57P01": "database_unavailable",
	"57P02": "database_unavailable",
	"57P03": "database_unavailable",
}

type classifiedError struct {
	message  string
	category string
}

func (e classifiedError) Error() string { return e.message }

// RedactError retains only a static public message and a bounded category.
func RedactError(message string, cause error) error {
	return classifiedError{message: message, category: ErrorCategory(cause)}
}

// RedactDatabaseError is only for failures at a known database boundary.
func RedactDatabaseError(message string, cause error) error {
	return classifiedError{message: message, category: databaseCategory(ErrorCategory(cause))}
}

var databaseTransport = map[string]string{
	"connection_refused": "database_connection_refused",
	"connection_reset":   "database_connection_reset",
	"dns_error":          "database_dns_error",
	"network_error":      "database_network_error",
	"timeout":            "database_timeout",
	"dependency_error":   "database_error",
}

func databaseCategory(reason string) string {
	if category, ok := databaseTransport[reason]; ok {
		return category
	}
	return reason
}

// QueryTransportCategory accepts only errors observed by pgx during a query.
// SQLSTATE failures and connection attempts already have their own event path.
func QueryTransportCategory(err error) (string, bool) {
	if err == nil {
		return "", false
	}
	category := ErrorCategory(err)
	if category == "dependency_error" {
		// pgx also uses EOF to signal a backend that closed during a read.
		if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
			return "database_connection_failure", true
		}
		return "", false
	}
	label, ok := databaseTransport[category]
	return label, ok
}

// ErrorCategory emits only fixed labels, never driver text, SQLSTATE or addresses.
func ErrorCategory(err error) string {
	category := classifyError(err)
	var connection *pgconn.ConnectError
	if errors.As(err, &connection) {
		return databaseCategory(category)
	}
	return category
}

func classifyError(err error) string {
	var safe classifiedError
	var state interface{ SQLState() string }
	var dns *net.DNSError
	var network net.Error
	switch {
	case err == nil:
		return "dependency_unavailable"
	case errors.As(err, &safe):
		return safe.category
	case errors.Is(err, context.Canceled):
		return "canceled"
	case errors.Is(err, context.DeadlineExceeded):
		return "timeout"
	case errors.As(err, &state):
		if category, ok := databaseCategories[state.SQLState()]; ok {
			return category
		}
		return "database_error"
	case errors.Is(err, syscall.ECONNREFUSED):
		return "connection_refused"
	case errors.Is(err, syscall.ECONNRESET):
		return "connection_reset"
	case errors.As(err, &dns):
		return "dns_error"
	case errors.As(err, &network):
		if network.Timeout() {
			return "timeout"
		}
		return "network_error"
	}
	return "dependency_error"
}
