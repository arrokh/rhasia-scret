package postgres_test

import (
	"context"
	"net"
	"net/url"
	"os"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/nooroctavian/rhasia-scret/apps/api/internal/postgres"
)

// The loopback test listener must use PgBouncer transaction mode, one backend, and max_prepared_statements=0.
func TestPgBouncerTransactionPoolConcurrentRuntimeRequests(t *testing.T) {
	portValue, present := os.LookupEnv("RHSIA_PGBOUNCER_TEST_PORT")
	if !present {
		t.Skip("RHSIA_PGBOUNCER_TEST_PORT is not set")
	}
	if portValue == "" {
		t.Fatal("RHSIA_PGBOUNCER_TEST_PORT must be a numeric loopback port in range 1..65535")
	}
	for _, digit := range portValue {
		if digit < '0' || digit > '9' {
			t.Fatal("RHSIA_PGBOUNCER_TEST_PORT must be a numeric loopback port in range 1..65535")
		}
	}
	port, err := strconv.ParseUint(portValue, 10, 16)
	if err != nil || port == 0 {
		t.Fatal("RHSIA_PGBOUNCER_TEST_PORT must be a numeric loopback port in range 1..65535")
	}

	databaseURL := (&url.URL{
		Scheme:   "postgres",
		User:     url.UserPassword("rhasia_test", "rhasia_test_password"),
		Host:     net.JoinHostPort("127.0.0.1", strconv.FormatUint(port, 10)),
		Path:     "/rhasia_scret_test",
		RawQuery: url.Values{"sslmode": {"disable"}}.Encode(),
	}).String()
	pool, err := postgres.OpenPool(databaseURL, nil)
	if err != nil {
		t.Fatalf("open PgBouncer-backed runtime pool: %T", err)
	}
	defer pool.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	pingContext, cancelPing := context.WithTimeout(ctx, 5*time.Second)
	defer cancelPing()
	if err := pool.Ping(pingContext); err != nil {
		t.Fatalf("ping PgBouncer-backed runtime pool: %T", err)
	}

	clientCount := int(postgres.APIConnectionLimit)
	const transactionsPerClient = 4
	clients := make([]*pgxpool.Conn, clientCount)
	defer func() {
		for _, client := range clients {
			if client != nil {
				client.Release()
			}
		}
	}()
	for clientIndex := range clients {
		client, err := pool.Acquire(ctx)
		if err != nil {
			t.Fatalf("acquire PgBouncer client %d: %T", clientIndex, err)
		}
		for previousIndex := 0; previousIndex < clientIndex; previousIndex++ {
			if clients[previousIndex] == client {
				t.Fatalf("PgBouncer client %d reused client %d while it was still acquired", clientIndex, previousIndex)
			}
		}
		clients[clientIndex] = client
	}
	if acquired := pool.Stat().AcquiredConns(); acquired != int32(clientCount) {
		t.Fatalf("acquired runtime pool clients = %d; want %d distinct clients", acquired, clientCount)
	}

	type transactionResult struct {
		backendPID             int32
		value                  int32
		label                  string
		jsonValue              string
		arrayMatches           bool
		byteaMatches           bool
		preparedStatementCount int64
	}
	results := make([][]transactionResult, clientCount)
	workerErrors := make([]error, clientCount)
	start := make(chan struct{})
	var workers sync.WaitGroup
	for clientIndex, client := range clients {
		workers.Add(1)
		go func(clientIndex int, client *pgxpool.Conn) {
			defer workers.Done()
			<-start
			results[clientIndex] = make([]transactionResult, transactionsPerClient)
			for transactionIndex := 0; transactionIndex < transactionsPerClient; transactionIndex++ {
				transactionContext, cancelTransaction := context.WithTimeout(ctx, 5*time.Second)
				tx, err := client.Begin(transactionContext)
				if err != nil {
					cancelTransaction()
					workerErrors[clientIndex] = err
					return
				}

				result := transactionResult{}
				value := int32(clientIndex*transactionsPerClient + transactionIndex + 1)
				label := "synthetic-client-" + strconv.Itoa(clientIndex) + "-transaction-" + strconv.Itoa(transactionIndex)
				err = tx.QueryRow(transactionContext, `
					SELECT pg_backend_pid(), $1::integer, $2::text, $3::jsonb ->> 'test',
					       $4::text[] = ARRAY['synthetic'], $5::bytea = decode('01', 'hex'),
					       (SELECT count(*)::bigint FROM pg_prepared_statements)
					FROM pg_sleep(0.02)
				`, value, label, `{"test":"ok"}`, []string{"synthetic"}, []byte{1}).Scan(
					&result.backendPID,
					&result.value,
					&result.label,
					&result.jsonValue,
					&result.arrayMatches,
					&result.byteaMatches,
					&result.preparedStatementCount,
				)
				if err != nil {
					_ = tx.Rollback(transactionContext)
					cancelTransaction()
					workerErrors[clientIndex] = err
					return
				}
				if err := tx.Commit(transactionContext); err != nil {
					cancelTransaction()
					workerErrors[clientIndex] = err
					return
				}
				cancelTransaction()
				results[clientIndex][transactionIndex] = result
			}
		}(clientIndex, client)
	}
	close(start)
	workers.Wait()

	for clientIndex, err := range workerErrors {
		if err != nil {
			t.Fatalf("PgBouncer client %d transaction failed: %T", clientIndex, err)
		}
	}
	sharedBackendPID := results[0][0].backendPID
	if sharedBackendPID <= 0 {
		t.Fatalf("PgBouncer returned invalid backend PID %d", sharedBackendPID)
	}
	for clientIndex, clientResults := range results {
		for transactionIndex, result := range clientResults {
			if result.backendPID != sharedBackendPID {
				t.Errorf("client %d transaction %d used backend PID %d; want shared backend PID %d", clientIndex, transactionIndex, result.backendPID, sharedBackendPID)
			}
			wantValue := int32(clientIndex*transactionsPerClient + transactionIndex + 1)
			wantLabel := "synthetic-client-" + strconv.Itoa(clientIndex) + "-transaction-" + strconv.Itoa(transactionIndex)
			if result.value != wantValue || result.label != wantLabel || result.jsonValue != "ok" || !result.arrayMatches || !result.byteaMatches {
				t.Errorf("client %d transaction %d returned unexpected parameterized synthetic values", clientIndex, transactionIndex)
			}
			if result.preparedStatementCount != 0 {
				t.Errorf("client %d transaction %d found %d named prepared statements; want none", clientIndex, transactionIndex, result.preparedStatementCount)
			}
		}
	}
}
