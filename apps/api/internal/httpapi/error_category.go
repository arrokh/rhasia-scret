package httpapi

import (
	"context"
	"errors"
	"net"
	"syscall"
)

type classifiedError struct {
	message  string
	category string
}

func (e classifiedError) Error() string { return e.message }

// RedactError retains only a static public message and a bounded category.
func RedactError(message string, cause error) error {
	return classifiedError{message: message, category: ErrorCategory(cause)}
}

// ErrorCategory emits only fixed labels, never driver text, SQLSTATE or addresses.
func ErrorCategory(err error) string {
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
		switch state.SQLState() {
		case "23505":
			return "database_unique_violation"
		case "26000":
			return "database_invalid_prepared_statement"
		case "42P05":
			return "database_duplicate_prepared_statement"
		case "25P02":
			return "database_transaction_aborted"
		case "08006":
			return "database_connection_failure"
		case "53300":
			return "database_capacity"
		case "28000", "28P01":
			return "database_authentication"
		case "42501":
			return "database_permission"
		case "42P01", "42703", "42883":
			return "database_schema"
		case "40001", "40P01":
			return "database_contention"
		case "57014":
			return "database_query_canceled"
		case "08000", "08001", "08003", "08004", "57P01", "57P02", "57P03":
			return "database_unavailable"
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
