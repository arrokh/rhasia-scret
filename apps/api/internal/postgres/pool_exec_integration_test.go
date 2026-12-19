package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/nooroctavian/rhasia-scret/apps/api/internal/testsupport"
)

func TestRepeatedParameterizedQueriesLeaveNoNamedStatements(t *testing.T) {
	pool := testsupport.NewDisposablePostgresPool(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	conn, err := pool.Acquire(ctx)
	if err != nil {
		t.Fatal("acquire disposable connection")
	}
	defer conn.Release()
	for i := 0; i < 4; i++ {
		tx, err := conn.Begin(ctx)
		if err != nil {
			t.Fatal("begin transaction")
		}
		var ok bool
		err = tx.QueryRow(ctx, `SELECT $1::integer=42 AND $2::jsonb->>'test'='ok' AND $3::text[] = ARRAY['synthetic'] AND $4::bytea=decode('01','hex')`, 42, `{"test":"ok"}`, []string{"synthetic"}, []byte{1}).Scan(&ok)
		if err != nil || !ok {
			_ = tx.Rollback(ctx)
			t.Fatal("parameter round trip failed")
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal("commit transaction")
		}
	}
	var count int
	if err := conn.QueryRow(ctx, "SELECT count(*) FROM pg_prepared_statements").Scan(&count); err != nil || count != 0 {
		t.Fatal("expected no named prepared statements")
	}
}
